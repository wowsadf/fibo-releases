import type { Bars } from './bars.ts';

/**
 * 백테스트 체결기. 규칙은 TradingView 문서에 공개된 방식과 같다.
 *  - 신호는 봉 마감에 나고, 시장가는 다음 봉 시가에 체결한다.
 *  - 봉 안의 움직임은 시가 → 가까운 극값 → 먼 극값 → 종가로 가정한다.
 *  - 지정가·역지정가가 갭으로 건너뛰어지면 시가에 체결한다.
 */
export interface Settings {
  capital: number;
  qtyType: 'fixed' | 'percent' | 'cash';
  qty: number;
  commission: number;
  commissionType: 'percent' | 'order' | 'contract';
  slippage: number;
  tick: number;
  pyramiding: number;
  onClose: boolean;
  lot: number;
}
export const DEFAULTS: Settings = {
  capital: 1e6,
  qtyType: 'fixed',
  qty: 1,
  commission: 0,
  commissionType: 'percent',
  slippage: 0,
  tick: 0.01,
  pyramiding: 0,
  onClose: false,
  lot: 1,
};
export interface Order {
  id: string;
  kind: 'entry' | 'order' | 'close' | 'exit';
  dir: 1 | -1;
  qty: number | null;
  limit?: number;
  stop?: number;
  from?: string;
  profit?: number;
  loss?: number;
  trailPrice?: number;
  trailPoints?: number;
  trailOffset?: number;
  pct?: number;
  placed: number;
  armed?: boolean;
  best?: number;
  note?: string;
}
export interface Trade {
  id: string;
  dir: 1 | -1;
  qty: number;
  inBar: number;
  inTime: number;
  inPrice: number;
  outBar?: number;
  outTime?: number;
  outPrice?: number;
  exit?: string;
  pnl: number;
  pct: number;
  fee: number;
  mfe: number;
  mae: number;
}

export class Broker {
  readonly s: Settings;
  readonly b: Bars;
  cash: number;
  open: Trade[] = [];
  closed: Trade[] = [];
  orders: Order[] = [];
  equity: number[] = [];
  fills: { bar: number; price: number; dir: 1 | -1; id: string }[] = [];
  bar = 0;
  maxLeverage = 0;
  constructor(b: Bars, s: Partial<Settings>) {
    this.b = b;
    this.s = { ...DEFAULTS, ...s };
    this.cash = this.s.capital;
  }

  get size() {
    let q = 0;
    for (const t of this.open) q += t.dir * t.qty;
    return q;
  }
  get avg() {
    let q = 0,
      v = 0;
    for (const t of this.open) {
      q += t.qty;
      v += t.qty * t.inPrice;
    }
    return q ? v / q : NaN;
  }
  openPnl(p: number) {
    let v = 0;
    for (const t of this.open) v += t.dir * (p - t.inPrice) * t.qty - t.fee;
    return v;
  }
  equityAt(p: number) {
    return this.cash + this.openPnl(p);
  }
  private fee(q: number, p: number) {
    const s = this.s;
    return s.commissionType === 'percent'
      ? (q * p * s.commission) / 100
      : s.commissionType === 'order'
        ? s.commission
        : q * s.commission;
  }
  private lots(q: number) {
    return Math.floor(q / this.s.lot + 1e-9) * this.s.lot;
  }
  size0(price: number) {
    const s = this.s;
    return this.lots(
      s.qtyType === 'fixed'
        ? s.qty
        : s.qtyType === 'cash'
          ? s.qty / price
          : (this.equityAt(price) * s.qty) /
            100 /
            price /
            (1 + (s.commissionType === 'percent' ? s.commission / 100 : 0)),
    );
  }

  submit(o: Order) {
    const i = this.orders.findIndex((x) => x.id === o.id && x.kind === o.kind && x.from === o.from);
    if (i >= 0) {
      if (o.kind === 'exit') {
        o.armed = this.orders[i].armed;
        o.best = this.orders[i].best;
      }
      this.orders[i] = o;
    } else this.orders.push(o);
  }
  cancel(id?: string) {
    this.orders = id === undefined ? [] : this.orders.filter((o) => o.id !== id);
  }

  private closeQty(q: number, price: number, i: number, exit: string, from?: string) {
    const total = q; // 주문당 수수료는 한 주문에 한 번만 나눠 매긴다
    for (const t of [...this.open]) {
      if (q <= 1e-12) break;
      if (from !== undefined && t.id !== from) continue;
      const x = Math.min(q, t.qty),
        part = x / t.qty,
        f = this.s.commissionType === 'order' ? (this.s.commission * x) / total : this.fee(x, price),
        inFee = t.fee * part;
      const pnl = t.dir * (price - t.inPrice) * x - f - inFee,
        d: Trade = {
          ...t,
          qty: x,
          outBar: i,
          outTime: this.b.t[i],
          outPrice: price,
          exit,
          fee: f + inFee,
          pnl,
          pct: (pnl / (t.inPrice * x)) * 100,
          mfe: t.mfe * part,
          mae: t.mae * part,
        };
      this.closed.push(d);
      this.cash += pnl;
      q -= x;
      if (part >= 1 - 1e-12) this.open.splice(this.open.indexOf(t), 1);
      else {
        t.qty -= x;
        t.fee -= inFee;
        t.mfe *= 1 - part;
        t.mae *= 1 - part;
      }
    }
  }
  private openQty(o: Order, q: number, price: number, i: number) {
    if (q <= 0) return;
    this.open.push({
      id: o.id,
      dir: o.dir,
      qty: q,
      inBar: i,
      inTime: this.b.t[i],
      inPrice: price,
      pnl: 0,
      pct: 0,
      fee: this.fee(q, price),
      mfe: 0,
      mae: 0,
    });
    const eq = this.equityAt(price);
    if (eq > 0) this.maxLeverage = Math.max(this.maxLeverage, (Math.abs(this.size) * price) / eq);
  }
  private fill(o: Order, raw: number, i: number, market: boolean) {
    this.orders.splice(this.orders.indexOf(o), 1);
    const pos = this.size,
      slip = market || (o.stop !== undefined && o.limit === undefined) ? this.s.slippage * this.s.tick : 0;
    if (o.kind === 'close' || o.kind === 'exit') {
      const side = Math.sign(pos);
      if (!side) return;
      const avail = this.open.filter((t) => o.from === undefined || t.id === o.from).reduce((a, t) => a + t.qty, 0);
      const q = Math.min(
          avail,
          o.qty ?? (o.pct !== undefined && o.pct < 100 ? this.lots((avail * o.pct) / 100) : avail),
        ),
        p = raw - side * slip;
      if (q > 0) {
        this.closeQty(q, p, i, o.note ?? o.id, o.from);
        this.fills.push({ bar: i, price: p, dir: -side as 1 | -1, id: o.note ?? o.id });
      }
      return;
    }
    const p = raw + o.dir * slip;
    let q = o.qty ?? this.size0(this.b.c[o.placed]);
    if (o.kind === 'entry') {
      if (pos * o.dir > 0 && this.open.length > this.s.pyramiding) return;
      if (pos * o.dir < 0) this.closeQty(Math.abs(pos), p, i, o.id);
      this.openQty(o, q, p, i);
    } else {
      // order: 순수 가감
      if (pos * o.dir < 0) {
        const c = Math.min(q, Math.abs(pos));
        this.closeQty(c, p, i, o.id);
        q -= c;
      }
      this.openQty(o, q, p, i);
    }
    this.fills.push({ bar: i, price: p, dir: o.dir, id: o.id });
  }

  /** 봉 i의 가격 움직임으로 대기 주문을 처리한다 */
  step(i: number) {
    this.bar = i;
    const { o, h, l, c } = this.b,
      O = o[i],
      upFirst = Math.abs(h[i] - O) < Math.abs(O - l[i]);
    for (const x of [...this.orders]) if (this.isMarket(x)) this.fill(x, O, i, true);
    const path = upFirst ? [O, h[i], l[i], c[i]] : [O, l[i], h[i], c[i]];
    this.walk(O, O, i, true);
    for (let k = 1; k < 4; k++) this.walk(path[k - 1], path[k], i, false);
    for (const t of this.open) {
      t.mfe = Math.max(t.mfe, (t.dir > 0 ? h[i] - t.inPrice : t.inPrice - l[i]) * t.qty);
      t.mae = Math.min(t.mae, (t.dir > 0 ? l[i] - t.inPrice : t.inPrice - h[i]) * t.qty);
    }
    const live = new Set(this.open.map((t) => t.id)); // 대상 포지션도 대기 진입도 없는 청산 주문은 사라진다
    if (!this.size)
      this.orders = this.orders.filter(
        (x) =>
          (x.kind !== 'exit' && x.kind !== 'close') ||
          this.orders.some(
            (y) => (y.kind === 'entry' || y.kind === 'order') && (x.from === undefined || y.id === x.from),
          ),
      );
    else
      this.orders = this.orders.filter(
        (x) =>
          x.kind !== 'exit' ||
          x.from === undefined ||
          live.has(x.from) ||
          this.orders.some((y) => y.kind === 'entry' && y.id === x.from),
      );
  }
  settle(i: number) {
    if (this.s.onClose) for (const x of [...this.orders]) if (this.isMarket(x)) this.fill(x, this.b.c[i], i, true);
    this.equity[i] = this.equityAt(this.b.c[i]);
  }
  private isMarket(o: Order) {
    return o.limit === undefined && o.stop === undefined && o.kind !== 'exit';
  }

  /** 가격이 a에서 b로 움직이는 동안 먼저 닿는 주문부터 체결한다. gap=true면 a=b=시가에서 이미 지나친 주문을 시가에 체결한다. */
  private walk(a: number, b: number, i: number, gap: boolean) {
    for (let guard = 0; guard < 500; guard++) {
      let best: { o: Order; p: number; kind: 'limit' | 'stop' } | null = null;
      for (const o of this.orders) {
        if (this.isMarket(o)) continue;
        for (const [kind, p] of this.triggers(o, a, b)) {
          const above = kind === 'above';
          const hit = above ? Math.max(a, b) >= p : Math.min(a, b) <= p;
          if (!hit) continue;
          const at = above ? Math.max(a, p) : Math.min(a, p); // 이미 지나쳤으면 현재 가격
          if (!best || Math.abs(at - a) < Math.abs(best.p - a) - 1e-12)
            best = { o, p: at, kind: p === o.limit ? 'limit' : 'stop' };
        }
      }
      if (!best) break;
      const { o, p } = best;
      if (o.kind !== 'exit' && o.stop !== undefined && o.limit !== undefined && !o.armed) {
        o.armed = true;
        o.stop = undefined;
        a = p;
        continue;
      } // 역지정가 도달 → 지정가로 전환
      this.fill(o, p, i, false);
      a = p;
      if (gap) b = p;
    }
    for (const o of this.orders) if (o.kind === 'exit') this.trail(o, b); // 갭으로 뛴 시가도 추적 손절의 고점이 된다
  }
  private entryOf(o: Order) {
    const t = this.open.filter((x) => o.from === undefined || x.id === o.from);
    if (!t.length) return null;
    const q = t.reduce((s, x) => s + x.qty, 0);
    return { dir: t[0].dir, price: t.reduce((s, x) => s + x.qty * x.inPrice, 0) / q };
  }
  private trail(o: Order, p: number) {
    if (o.trailPrice === undefined && o.trailPoints === undefined) return;
    const e = this.entryOf(o);
    if (!e) return;
    const act = o.trailPrice ?? e.price + e.dir * o.trailPoints! * this.s.tick;
    if ((p - act) * e.dir >= 0) o.armed = true;
    if (o.armed) o.best = o.best === undefined ? p : e.dir > 0 ? Math.max(o.best, p) : Math.min(o.best, p);
  }
  private *triggers(o: Order, a: number, b: number): Generator<['above' | 'below', number]> {
    if (o.kind !== 'exit') {
      if (o.stop !== undefined) yield [o.dir > 0 ? 'above' : 'below', o.stop];
      else if (o.limit !== undefined) yield [o.dir > 0 ? 'below' : 'above', o.limit];
      return;
    }
    const e = this.entryOf(o);
    if (!e) return;
    const tp = o.limit ?? (o.profit !== undefined ? e.price + e.dir * o.profit * this.s.tick : undefined),
      sl = o.stop ?? (o.loss !== undefined ? e.price - e.dir * o.loss * this.s.tick : undefined);
    if (tp !== undefined) yield [e.dir > 0 ? 'above' : 'below', tp];
    if (sl !== undefined) yield [e.dir > 0 ? 'below' : 'above', sl];
    if (o.armed && o.best !== undefined && (b - a) * e.dir < 0)
      yield [e.dir > 0 ? 'below' : 'above', o.best - e.dir * (o.trailOffset ?? 0) * this.s.tick];
  }
}

export interface Report {
  net: number;
  netPct: number;
  gross: number;
  loss: number;
  pf: number;
  trades: number;
  wins: number;
  winRate: number;
  avg: number;
  avgWin: number;
  avgLoss: number;
  fees: number;
  maxDd: number;
  maxDdPct: number;
  cagr: number;
  sharpe: number;
  exposure: number;
  hold: number;
  holdPct: number;
  openPnl: number;
  best: number;
  worst: number;
  maxLeverage: number;
  avgBars: number;
  years: number;
}
export function report(k: Broker): Report {
  const { b, s, closed: T, equity: E } = k,
    n = b.c.length,
    g = T.filter((t) => t.pnl > 0),
    z = T.filter((t) => t.pnl <= 0),
    sum = (a: Trade[]) => a.reduce((q, t) => q + t.pnl, 0);
  const gross = sum(g),
    loss = -sum(z),
    net = gross - loss;
  let peak = s.capital,
    dd = 0,
    ddp = 0;
  for (const e of E) {
    peak = Math.max(peak, e);
    dd = Math.max(dd, peak - e);
    ddp = Math.max(ddp, (peak - e) / peak);
  }
  const years = n > 1 ? (b.t[n - 1] - b.t[0]) / 31556952 : 0,
    end = E[n - 1] ?? s.capital,
    first = T[0] ?? k.open[0];
  // 샤프: 달마다의 수익률 평균 ÷ 표준편차 × √12 (무위험 수익률 0)
  const R: number[] = [];
  let last = s.capital,
    m = -1;
  for (let i = 0; i < n; i++) {
    const d = new Date(b.t[i] * 1000),
      q = d.getUTCFullYear() * 12 + d.getUTCMonth();
    if (m >= 0 && q !== m) {
      R.push(E[i - 1] / last - 1);
      last = E[i - 1];
    }
    m = q;
  }
  const mu = R.reduce((a, x) => a + x, 0) / (R.length || 1),
    sd = Math.sqrt(R.reduce((a, x) => a + (x - mu) ** 2, 0) / Math.max(1, R.length - 1));
  let inPos = 0;
  const mark = new Uint8Array(n);
  for (const t of [...T, ...k.open]) for (let i = t.inBar; i <= (t.outBar ?? n - 1); i++) mark[i] = 1;
  for (const x of mark) inPos += x;
  const hp = first ? b.c[n - 1] / first.inPrice - 1 : 0;
  return {
    net,
    netPct: (net / s.capital) * 100,
    gross,
    loss,
    pf: loss ? gross / loss : gross ? Infinity : NaN,
    trades: T.length,
    wins: g.length,
    winRate: T.length ? (g.length / T.length) * 100 : NaN,
    avg: T.length ? net / T.length : NaN,
    avgWin: g.length ? gross / g.length : NaN,
    avgLoss: z.length ? -loss / z.length : NaN,
    fees: T.reduce((a, t) => a + t.fee, 0),
    maxDd: dd,
    maxDdPct: ddp * 100,
    cagr: years > 0 && end > 0 ? ((end / s.capital) ** (1 / years) - 1) * 100 : NaN,
    sharpe: R.length > 2 && sd > 0 ? (mu / sd) * Math.sqrt(12) : NaN,
    exposure: n ? (inPos / n) * 100 : 0,
    hold: hp * s.capital,
    holdPct: hp * 100,
    openPnl: n ? k.openPnl(b.c[n - 1]) : 0,
    best: Math.max(...T.map((t) => t.pnl), -Infinity),
    worst: Math.min(...T.map((t) => t.pnl), 0),
    maxLeverage: k.maxLeverage,
    avgBars: T.length ? T.reduce((a, t) => a + t.outBar! - t.inBar, 0) / T.length : NaN,
    years,
  };
}
