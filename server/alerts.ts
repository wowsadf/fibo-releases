import { longer } from '../shared/higher.ts';
import { condText, indicatorHits, type IndCond } from '../shared/indcond.ts';
import { INDICATORS, tfOf } from '../shared/indicators.ts';
import { ahead, type Ahead } from './ahead.ts';
import { spawn } from 'node:child_process';
import { aggregate, keyOf, parseInterval, type Bars, type Interval } from '../shared/bars.ts';
import { DAY, calendars, dateOf, sessionState, ymd, type Calendar } from '../shared/calendar.ts';
import { levelsAt, splitFactor, splitNow, type Drawing, type Scale, type World } from '../shared/drawing.ts';
import { conditionSeries } from '../shared/script.ts';
import { calOf, canonical, codeOf, digitsOf, formatPrice, isCrypto, marketOf } from '../shared/symbols.ts';
import { TimeAxis, barEnd } from '../shared/timeaxis.ts';
import { config, log, redact } from './config.ts';
import type { Quote } from './live.ts';
import type { Market } from './market.ts';
import { BASE_SEC, baseFor, type Base } from './providers.ts';
import type { Store } from './store.ts';

export interface Alert {
  id: string;
  symbol: string;
  /** 관심목록 전체를 보는 조건 알림이면 그 목록의 id. symbol 대신 목록의 종목을 하나씩 본다 */
  list?: string;
  name: string;
  kind: 'price' | 'drawing' | 'condition';
  op: 'cross' | 'up' | 'down';
  price?: number;
  /** price가 언제의 분할까지 반영한 값인지 (초). 없으면 저장한 때 */
  splitAt?: number;
  drawing?: string;
  level?: number | null;
  interval: string;
  scale: Scale;
  expr?: string;
  /** 조건식 대신 지표로 만든 조건. op가 방향이다 */
  ind?: IndCond;
  repeat: 'once' | 'bar';
  active: boolean;
  ext?: boolean;
  note?: string;
  expires?: number;
  push?: boolean;
  createdAt: number;
}
export interface Fired {
  id: number;
  alert: string;
  at: number;
  title: string;
  detail: string;
  symbol: string;
  seen: boolean;
}
/** 목록 알림에서 종목마다 기억하는 것: 마지막으로 본 봉, 이미 알렸는지 */
interface Seen {
  bar?: number;
  done?: boolean;
}
/** 스크립트와 주고받는 상태: c 본 데까지(초), s 선마다 가격이 있는 쪽, k 마지막으로 울린 봉 */
export interface Mark {
  c: number;
  s: Record<string, number>;
  k?: number;
}
export interface Away {
  id: number;
  a: string;
  t: number;
  w: string;
  x: string;
}
interface State {
  each?: Record<string, Seen>;
  side: Record<string, number>;
  /** 여기까지는 가격을 빠짐없이 보았다 (ms) */
  checked: number;
  /** 지금의 1분(t, 초) 동안 본 가격의 범위. full은 그 1분을 처음부터 보았다는 뜻이다 */
  min?: { t: number; h: number; l: number; full: boolean };
  bar?: number;
  problem?: string;
  /** checked부터 지금까지를 봉으로 되짚어야 한다 */
  gap?: boolean;
  /** 되짚는 까닭이 잠든 것이 아니라 시세 연결이 끊긴 것이다 */
  cut?: boolean;
  tries?: number;
  tried?: number;
  /** 끝내 되짚지 못한 때 */
  missed?: { at: number; text: string };
}
/** 이보다 오래 멈춰 있었으면 꺼졌거나 잠들었던 것으로 본다 */
const PAUSE = 60e3;
/** 되짚는 동안에도 가격은 움직인다. 되짚기를 시작하기 이만큼 전보다 먼저 받은 봉은 쓰지 않는다 */
const SLACK = 5e3;
const ASLEEP = '컴퓨터가 꺼지거나 잠들어 있던 동안의 일입니다',
  CUT = '시세 연결이 끊겨 있던 동안의 일입니다';
/** 되짚을 때 쓰는 봉. 가는 것부터 쓰고, 그때까지 거슬러 가지 못하면 다음 것을 쓴다 */
const FINE: [Base, number][] = [
  ['1m', 2 * DAY],
  ['5m', 50 * DAY],
  ['60m', 700 * DAY],
  ['1d', Infinity],
];
const when = (sec: number) =>
  new Date(sec * 1000).toLocaleString('ko-KR', {
    month: 'long',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  });
/** 가격이 선의 어느 쪽에서 어느 쪽으로 넘어갔는지. 정확히 닿으면 넘은 것으로 본다. */
export const crossed = (before: number, now: number, op: Alert['op']) =>
  before !== 0 && now !== before && (op === 'cross' || (op === 'up' ? before < 0 : before > 0));

/**
 * 시각 t가 든 봉의 번호. "봉마다 한 번" 울리는 알림이 같은 봉에서 두 번 울리지 않게 한다.
 * 봉은 정각이 아니라 장이 열린 때부터 센다(미국 1시간봉은 9:30, 10:30, …).
 * 구글 스크립트는 달력을 모르므로 floor((t + offset) / per)가 같은 번호가 되도록 per와 offset도 함께 준다.
 */
export function ringBar(t: number, iv: Interval, cal: Calendar): { k: number; per: number; offset: number } {
  const d = cal.dayOf(t);
  if (iv.kind === 'min') {
    const per = iv.n * 60,
      open = cal.segments(d, false)[0].start;
    return { k: Math.floor(keyOf(t, iv, cal, true) / per), per, offset: Math.floor(open / per) * per - open };
  }
  const shift = d * DAY - cal.segments(d, true)[0].start; // 거래소의 하루가 시작하는 때를 0시로
  if (iv.kind === 'day') return { k: d, per: DAY, offset: shift };
  if (iv.kind === 'week') {
    const per = 7 * iv.n * DAY;
    return { k: Math.floor(((d + 3) * DAY) / per), per, offset: 3 * DAY + shift };
  }
  const { y, m } = dateOf(d),
    k = Math.floor((y * 12 + m - 1) / iv.n),
    first = (i: number) => ymd(Math.floor((i * iv.n) / 12), ((i * iv.n) % 12) + 1, 1) * DAY,
    per = first(k + 1) - first(k);
  return { k, per, offset: k * per - first(k) + shift };
}

/**
 * 봉 하나가 선을 지났는지. side는 봉이 시작될 때 가격이 선의 어느 쪽에 있었는가이다.
 * 한 봉 안에서 넘어갔다가 돌아온 것도 두 번 지난 것으로 본다.
 */
export function sweep(side: number, b: { h: number; l: number; c: number }, price: number, op: Alert['op']) {
  if (side < 0 ? b.h < price : b.l > price) return { dir: 0, side };
  const end = Math.sign(b.c - price) || side,
    fits = (dir: number) => op === 'cross' || (op === 'up') === dir > 0,
    past = side < 0 ? b.h > price : b.l < price;
  return { dir: fits(-side) ? -side : past && end === side && fits(side) ? side : 0, side: end };
}

export class Alerts {
  private store: Store;
  private market: Market;
  private state: Record<string, State>;
  private worlds = new Map<string, { at: number; w: World }>();
  private timer: NodeJS.Timeout;
  private busy = false;
  /** 프로그램이 마지막으로 깨어난 때와, 살아 있음을 마지막으로 확인한 때 */
  private since = Date.now();
  private beat = Date.now();
  /** 시세가 끊긴 종목, 제대로 된 시세를 마지막으로 들은 때와 그 시세 */
  private down = new Set<string>();
  /** 그 가운데 실시간 연결이 끊긴 것. 다시 이어질 때까지 봉으로 대신 본다 */
  private off = new Set<string>();
  private heard = new Map<string, { at: number; q: Quote }>();
  private late = new Map<string, Promise<void>>();
  /** 분할을 마지막으로 확인한 때와 그 일 (종목 → ) */
  private checks = new Map<string, { at: number; job: Promise<void> }>();
  /** 목록 알림: 다음 봉이 마감되기 전에는 다시 묻지 않는다 (알림|종목 → 때) */
  private due = new Map<string, number>();
  /** 꺼지거나 잠들었던 동안을 되짚기 전에 할 일: 그동안 구글 스크립트가 본 것을 먼저 받는다 */
  before: (since: number) => Promise<void> = async () => {};
  onFire: (f: Fired) => void = () => {};
  onProblem: () => void = () => {};
  constructor(store: Store, market: Market) {
    this.store = store;
    this.market = market;
    this.state = store.kv('alertState') ?? {};
    this.timer = setInterval(() => void this.tick(), 15000);
    this.timer.unref();
  }
  active(): Alert[] {
    return this.store
      .list('alert')
      .map((d) => d.body as Alert)
      .filter((a) => a.active && (!a.expires || a.expires > Date.now()));
  }
  problems(): Record<string, string> {
    return Object.fromEntries(
      Object.entries(this.state)
        .map(([k, s]) => [k, s.problem ?? (s.missed && Date.now() - s.missed.at < 864e5 ? s.missed.text : undefined)])
        .filter(([, x]) => x),
    );
  }
  private st(a: Alert): State {
    return (this.state[a.id] ??= { side: {}, checked: Date.now() });
  }
  /** 알림 조건이 바뀌면 이전 위치 기억을 지운다 (고치자마자 잘못 울리지 않게) */
  reset(id: string) {
    for (const k of this.due.keys()) if (k.startsWith(id + '|')) this.due.delete(k);
    delete this.state[id];
  }
  resetDrawing(id: string) {
    for (const a of this.active()) if (a.drawing === id) this.reset(a.id);
  }
  private async world(symbol: string, interval: string, scale: Scale): Promise<World> {
    const k = `${symbol}|${interval}|${scale}`,
      hit = this.worlds.get(k);
    if (hit && Date.now() - hit.at < 20000) return hit.w;
    const iv = parseInterval(interval),
      cal = calendars[calOf(symbol)],
      [m, d] = await Promise.all([this.market.fresh(symbol, baseFor(iv.kind, iv.n)), this.market.fresh(symbol, '1d')]),
      b = aggregate(m.bars, iv, cal, false);
    const w: World = {
      axis: new TimeAxis(
        b.k,
        b.t,
        iv,
        cal,
        false,
        d.bars.t.map((t) => cal.dayOf(t)),
      ),
      bars: b,
      scale,
      splits: d.info.splits,
    };
    this.worlds.set(k, { at: Date.now(), w });
    if (this.worlds.size > 200) this.worlds.clear();
    return w;
  }
  /** 앞으로의 선 가격. 컴퓨터가 꺼진 동안 대신 볼 스크립트에 보낸다 */
  async future(a: Alert, from: number, until: number): Promise<Ahead[]> {
    if (a.kind === 'price') return [{ k: 'p', n: '', g: [[0, 9e9, 0, a.price!, 0, 0, 0]] }];
    const d = this.store.get('drawing', a.drawing!);
    if (!d || d.deleted) throw new Error('연결된 그림이 지워졌습니다');
    const w = await this.world(a.symbol, a.interval, a.scale);
    return ahead(d.body as Drawing, w, a.level ?? null, from, until);
  }
  /** 알림마다 어디까지 보았고 가격이 선의 어느 쪽인가 */
  marks(): Record<string, Mark> {
    return Object.fromEntries(
      this.active().map((a) => {
        const s = this.st(a);
        return [
          a.id,
          { c: Math.floor(s.checked / 1000), s: { ...s.side }, ...(s.bar !== undefined ? { k: s.bar } : {}) },
        ];
      }),
    );
  }
  /** 컴퓨터가 꺼진 동안 스크립트가 본 것을 받아들인다. 이미 휴대폰으로 알린 것이므로 다시 보내지 않는다 */
  absorb(events: Away[], marks: Record<string, Mark>) {
    for (const [id, m] of Object.entries(marks)) {
      const a = this.store.get('alert', id)?.body as Alert | undefined,
        s = this.state[id];
      if (!a || !s || a.kind === 'condition' || m.c * 1000 <= s.checked) continue;
      s.checked = m.c * 1000;
      s.side = { ...m.s };
      if (m.k !== undefined) s.bar = m.k;
    }
    for (const e of events) {
      const d = this.store.get('alert', e.a),
        a = d?.body as Alert | undefined;
      if (!a) continue;
      const title = `${codeOf(a.symbol)} ${a.name || e.w}`,
        detail = `${e.w}. ${e.x}. 컴퓨터가 꺼져 있어 구글 스크립트가 알렸습니다`,
        at = e.t * 1000,
        id = Number(
          this.store.db
            .prepare('INSERT INTO fired(alert,at,title,detail,symbol) VALUES(?,?,?,?,?)')
            .run(a.id, at, title, detail, a.symbol).lastInsertRowid,
        );
      if (a.repeat === 'once' && a.active)
        this.store.apply(
          [{ op: `away-${a.id}-${id}`, kind: 'alert', id: a.id, base: d!.rev, body: { ...a, active: false } }],
          '알림',
        );
      this.onFire({ id, alert: a.id, at, title, detail, symbol: a.symbol, seen: false });
    }
    this.save();
  }
  private async lines(a: Alert, t: number): Promise<{ key: string; price: number; label: string }[]> {
    if (a.kind === 'price') return [{ key: 'p', price: a.price!, label: '' }];
    const d = this.store.get('drawing', a.drawing!);
    if (!d || d.deleted) throw new Error('연결된 그림이 지워졌습니다');
    const w = await this.world(a.symbol, a.interval, a.scale),
      L = levelsAt(d.body as Drawing, w, w.axis.indexOf(t)),
      pick = a.level == null ? L : L.filter((l) => Math.abs(l.level - a.level!) < 1e-9);
    return pick.map((l) => ({ key: String(l.level), price: l.price, label: L.length > 1 ? `레벨 ${l.level} ` : '' }));
  }
  private fmt = (s: string, p: number) => formatPrice(p, digitsOf(s, p));

  /** 잠들었다 깨어났으면 그 사이를 되짚게 표시한다 */
  private pulse() {
    const now = Date.now();
    if (now - this.beat > PAUSE) this.since = now;
    this.beat = now;
  }
  /** 실시간 연결이 끊긴 종목들. 이어질 때까지는 1분마다 봉으로 보고, 이어지면 끊긴 동안을 되짚는다 */
  lost(ids: string[]) {
    for (const id of ids) {
      this.down.add(id);
      this.off.add(id);
    }
  }
  /** 지금 저장된 알림. 지웠거나 껐으면 없다 */
  private now(id: string): Alert | undefined {
    const d = this.store.get('alert', id);
    return d && !d.deleted && d.body.active ? (d.body as Alert) : undefined;
  }
  private solve(s: State) {
    if (!s.problem) return;
    s.problem = undefined;
    this.onProblem();
  }
  /** 되짚어야 하는 알림인가 */
  private behind(a: Alert) {
    const s = this.st(a);
    if (!s.gap && s.checked < this.since - PAUSE) s.gap = true;
    return !!s.gap;
  }
  /** 분할이 났으면 그 전에 정한 알림 가격도 같은 비율로 바꾼다. 가격이 선의 어느 쪽인지는 그대로다 */
  private rebase(symbol: string) {
    const splits = this.market.peek(symbol, '1d')?.info.splits;
    if (!splits?.length) return;
    const due = splits.filter((s) => s.t < Date.now() / 1000 + DAY);
    for (const d of this.store.list('alert')) {
      const a = d.body as Alert;
      if (a.symbol !== symbol || a.kind !== 'price' || !(a.price! > 0)) continue;
      const f = splitFactor(a.splitAt ?? d.at / 1000, due);
      if (f === 1) continue;
      this.store.apply(
        [
          {
            op: `split-${a.id}-${due.at(-1)!.t}-${d.rev}`,
            kind: 'alert',
            id: a.id,
            base: d.rev,
            body: { ...a, price: +(a.price! * f).toPrecision(10), splitAt: splitNow(due) },
          },
        ],
        '알림',
      );
      const s = this.state[a.id];
      if (s) s.min = undefined;
    }
  }
  /** 어제 종가에서 크게 벗어난 가격이 오면 분할일 수 있다. 그 가격으로 알림을 울리기 전에 분할부터 새로 확인한다 */
  private unsplit(symbol: string, price: number): Promise<void> | undefined {
    if (isCrypto(symbol) || !this.active().some((a) => a.symbol === symbol && a.kind !== 'condition')) return;
    const c = this.market.peek(symbol, '1d')?.bars.c;
    this.rebase(symbol);
    if (!c || c.length < 3) return;
    const odd = (x: number) => price / x < 0.72 || price / x > 1.4;
    if (!odd(c.at(-1)!) && !odd(c.at(-2)!)) return;
    const last = this.checks.get(symbol);
    if (last && Date.now() - last.at < 10 * PAUSE) return last.job;
    const job = this.market
      .refresh(symbol, '1d')
      .then(() => {
        this.worlds.clear();
        this.rebase(symbol);
      })
      .catch((e) => log('분할 확인 실패', symbol, e as Error));
    this.checks.set(symbol, { at: Date.now(), job });
    return job;
  }
  async quote(q: Quote) {
    this.pulse();
    if (q.error) {
      // 옛 가격이 오류와 함께 온 것이다. 이때를 확인한 것으로 치면 안 된다
      this.down.add(q.symbol);
      return;
    }
    const back = this.down.delete(q.symbol),
      // 묻는 시세는 장이 닫히면 3분에 한 번 온다. 실시간 연결은 잠깐 끊긴 것도 되짚는다
      gone = this.off.delete(q.symbol) ? SLACK : q.state === 'open' ? PAUSE : 3 * PAUSE;
    this.heard.set(q.symbol, { at: Date.now(), q });
    const split = this.unsplit(q.symbol, q.ext?.price ?? q.price);
    if (split) await split;
    for (const { id, symbol, kind } of this.active()) {
      if (symbol !== q.symbol || kind === 'condition') continue;
      // 앞의 알림이 봉을 기다리는 사이에 고쳤거나 지웠을 수 있다
      const a = this.now(id);
      if (!a || a.symbol !== symbol || a.kind !== kind) continue;
      if (back && Date.now() - this.st(a).checked > gone) this.st(a).gap = this.st(a).cut = true;
      if (this.behind(a)) {
        void this.recover(a);
        continue;
      }
      if (q.state !== 'open' && !(a.ext && q.ext)) {
        if (['US', 'KR', '='].includes(marketOf(a.symbol))) {
          const s = this.st(a);
          // 장이 닫힌 때 만든 알림도 가격이 선의 어느 쪽인지 기억해 둔다. 다음 시가가 선을 뛰어넘으면 울려야 한다
          if (!Object.keys(s.side).length)
            try {
              for (const l of await this.lines(a, Date.now() / 1000)) s.side[l.key] = Math.sign(q.price - l.price);
            } catch {
              /* 이유는 장이 열린 뒤에 보인다 */
            }
          s.checked = Date.now();
          continue;
        }
      }
      const p = q.state !== 'open' && a.ext && q.ext ? q.ext.price : q.price,
        s = this.st(a);
      try {
        const now = Date.now() / 1000,
          t = Math.floor(now / 60) * 60;
        if (s.min?.t === t) {
          s.min.h = Math.max(s.min.h, p);
          s.min.l = Math.min(s.min.l, p);
        } else s.min = { t, h: p, l: p, full: !!s.min };
        const L = await this.lines(a, now);
        if (this.state[a.id] !== s) continue; // 기다리는 사이에 알림이나 그림을 고쳤다. 옛 선으로 울리면 안 된다
        for (const l of L) {
          const side = Math.sign(p - l.price),
            before = s.side[l.key];
          s.side[l.key] = side || before || 0;
          if (before !== undefined && crossed(before, side, a.op))
            this.fire(
              a,
              `${l.label}${this.fmt(a.symbol, l.price)} ${side < 0 ? '아래로' : side > 0 ? '위로' : '도달'}`,
              `현재가 ${this.fmt(a.symbol, p)}`,
              now,
              a.interval,
            );
        }
        s.checked = Date.now();
        this.solve(s);
      } catch (e) {
        const m = (e as Error).message;
        if (s.problem !== m) {
          s.problem = m;
          this.onProblem();
        }
      }
    }
  }
  private fire(a: Alert, what: string, more: string, t: number, interval: string, late = '', symbol = a.symbol) {
    const s = this.st(a);
    if (a.repeat === 'bar' && !late && a.kind !== 'condition') {
      const { k } = ringBar(t, parseInterval(interval), calendars[calOf(symbol)]);
      if (s.bar === k) return;
      s.bar = k;
    }
    if (!this.now(a.id)) return;
    const title = `${codeOf(symbol)} ${a.name || what}`,
      detail = `${what}. ${more}${late && `. ${when(t)}, ${late}`}`,
      at = Math.round(t * 1000),
      id = Number(
        this.store.db
          .prepare('INSERT INTO fired(alert,at,title,detail,symbol) VALUES(?,?,?,?,?)')
          .run(a.id, at, title, detail, symbol).lastInsertRowid,
      );
    if (a.repeat === 'once' && !a.list)
      this.store.apply(
        [
          {
            op: `fire-${a.id}-${id}`,
            kind: 'alert',
            id: a.id,
            base: this.store.get('alert', a.id)!.rev,
            body: { ...this.now(a.id), active: false },
          },
        ],
        '알림',
      );
    this.save();
    const f = { id, alert: a.id, at, title, detail, symbol, seen: false };
    this.onFire(f);
    void notify(title, detail + (a.note ? `\n${a.note}` : ''), a.push !== false, true);
  }
  private save() {
    for (const a of this.active()) this.st(a); // 시세가 오기 전에 꺼져도 언제부터 봐야 하는지 남긴다
    const ids = new Set(this.store.list('alert').map((d) => d.id));
    for (const k of Object.keys(this.state)) if (!ids.has(k)) delete this.state[k];
    this.store.setKv('alertState', this.state);
  }
  /** 조건식 알림: 확정된 봉으로만 계산한다 */
  private async tick() {
    this.pulse();
    for (const a of this.active()) {
      if (a.kind === 'condition') continue;
      const s = this.st(a);
      if (this.off.has(a.symbol) && Date.now() - s.checked > PAUSE) s.gap = s.cut = true;
      if (this.behind(a)) void this.recover(a);
    }
    if (this.busy) return;
    this.busy = true;
    try {
      const A = this.active().filter((x) => x.kind === 'condition');
      for (const { id } of [...A.filter((x) => !x.list), ...A.filter((x) => x.list)]) {
        const a = this.now(id);
        if (a?.kind !== 'condition') continue;
        const s = this.st(a);
        try {
          if (a.list) await this.sweepList(a, s);
          else {
            const { hit } = await this.look(a, a.symbol, s);
            if (this.state[a.id] !== s) continue; // 보는 사이에 알림을 고쳤다
            if (hit) this.fire(a, this.met(a), hit.text, hit.end, a.interval, hit.late);
          }
          s.checked = Date.now();
          this.solve(s);
        } catch (e) {
          const m = (e as Error).message;
          if (s.problem !== m) {
            s.problem = m;
            this.onProblem();
          }
        }
      }
      this.save();
    } finally {
      this.busy = false;
    }
  }
  private met = (a: Alert) => (a.ind ? condText(a.ind, a.op, a.interval, true) : '조건 충족');
  private async indHits(a: Alert, symbol: string, w: World) {
    const c = a.ind!,
      tf = INDICATORS[c.id]?.per ? tfOf({ uid: '', id: c.id, inputs: c.inputs }, a.interval) : undefined;
    if (tf && !longer(tf, a.interval)) throw new Error('알림의 봉이 지표의 기간보다 길어 볼 수 없습니다');
    return indicatorHits(c, a.op, w, tf ? await this.world(symbol, tf, 'lin') : undefined);
  }
  /** 한 종목의 확정된 봉에서 조건을 본다 */
  private async look(a: Alert, symbol: string, s: Seen) {
    const w = await this.world(symbol, a.interval, 'lin'),
      now = Date.now() / 1000;
    let n = w.bars.t.length;
    while (n > 1 && barEnd(w.axis, n - 1) > now) n--;
    if (!n) throw new Error('봉이 없습니다');
    const key = w.bars.k[n - 1],
      next = barEnd(w.axis, n);
    if (s.bar === key) return { next };
    // 마지막으로 본 봉 다음부터 모두 본다. 꺼져 있던 동안의 봉도 빠뜨리지 않는다
    const seen = s.bar === undefined ? n - 1 : w.bars.k.lastIndexOf(s.bar, n - 1),
      hits = a.ind
        ? await this.indHits(a, symbol, { ...w, bars: cut(w.bars, n) })
        : conditionSeries(a.expr!, cut(w.bars, n), w.axis.cal).hits,
      L: number[] = [];
    for (let i = seen < 0 ? n - 1 : seen + 1; i < n; i++)
      if (hits[i] && (a.repeat === 'bar' || !hits[i - 1])) L.push(i);
    s.bar = key;
    if (!L.length) return { next };
    const i = a.repeat === 'once' ? L[0] : L.at(-1)!,
      end = barEnd(w.axis, i);
    return {
      next,
      hit: {
        end,
        late: now - end > 5 * 60 ? ASLEEP : '',
        text: `봉 마감가 ${this.fmt(symbol, w.bars.c[i])}${L.length > 1 && a.repeat === 'bar' ? `. 그동안 ${L.length}번 맞았습니다` : ''}`,
      },
    };
  }
  /** 관심목록의 종목을 하나씩 본다. 한꺼번에 여러 종목이 맞으면 알림을 하나로 묶는다 */
  private async sweepList(a: Alert, s: State) {
    const d = this.store.get('watchlist', a.list!);
    if (!d || d.deleted) throw new Error('이 알림이 보던 관심목록이 지워졌습니다');
    const ids = [
        ...new Set(((d.body.items ?? []) as string[]).filter((x) => x[0] !== '#').map((x) => canonical(x) ?? '')),
      ].filter(Boolean),
      each = (s.each ??= {}),
      found: { symbol: string; end: number; late: string; text: string }[] = [],
      bad: string[] = [];
    for (const k of Object.keys(each)) if (!ids.includes(k)) delete each[k];
    for (const symbol of ids) {
      const e = (each[symbol] ??= {}),
        k = `${a.id}|${symbol}`;
      if (e.done || Date.now() < (this.due.get(k) ?? 0)) continue;
      try {
        const { next, hit } = await this.look(a, symbol, e);
        if (this.state[a.id] !== s) return; // 보는 사이에 알림을 고쳤다
        // 다음 봉이 마감될 때까지 쉰다. 마감됐는데 자료가 아직이면 1분 뒤에 다시 본다
        this.due.set(k, Math.max(next * 1000 + 8000, Date.now() + 60e3));
        if (hit) {
          found.push({ symbol, ...hit });
          if (a.repeat === 'once') e.done = true;
        }
      } catch (x) {
        bad.push(codeOf(symbol));
        this.due.set(k, Date.now() + 5 * 60e3);
        log('목록 알림 확인 실패', symbol, x as Error);
      }
    }
    if (found.length > 3) {
      const f = found[0];
      this.fire(
        a,
        `외 ${found.length - 1}개 ${this.met(a)}`,
        `${d.body.name}: ${found.map((x) => codeOf(x.symbol)).join(', ')}`,
        f.end,
        a.interval,
        f.late,
        f.symbol,
      );
    } else for (const f of found) this.fire(a, this.met(a), f.text, f.end, a.interval, f.late, f.symbol);
    if (bad.length)
      throw new Error(
        `${bad.slice(0, 5).join(', ')}${bad.length > 5 ? ` 외 ${bad.length - 5}개` : ''} 확인하지 못했습니다`,
      );
  }
  /** from까지 거슬러 가는 봉 가운데 가장 가는 것. need(ms)보다 먼저 받은 봉은 쓰지 않는다. at은 봉을 받은 때(ms) */
  private async barsFrom(symbol: string, from: number, need: number): Promise<{ b: Bars; step: number; at: number }> {
    let why: Error | undefined;
    for (const [base, reach] of FINE) {
      if (Date.now() / 1000 - from > reach) continue;
      try {
        let m = await this.market.fresh(symbol, base);
        // 잠들거나 꺼지기 전에 받은(받기 시작한) 봉에는 그동안의 가격이 없다. 그것으로 되짚으면 조용히 놓친다
        for (let i = 0; i < 2 && !m.info.error && m.info.fetchedAt < need; i++)
          m = await this.market.refresh(symbol, base);
        const { bars: b, info } = m;
        // 갱신에 실패해 옛 봉을 받은 것이면 그동안의 가격이 빠져 있다
        if (info.error) why ??= new Error(info.error);
        else if (info.fetchedAt < need) why ??= new Error('그동안의 봉을 아직 받지 못했습니다');
        else if (b.t.length && b.t[0] <= from) return { b, step: BASE_SEC[base], at: info.fetchedAt ?? Date.now() };
      } catch (e) {
        why ??= e as Error;
      }
    }
    throw why ?? new Error('그동안의 봉이 없습니다');
  }
  /** 보지 못한 동안 지나간 가격을 봉으로 되짚는다. 같은 알림을 두 번 되짚지 않는다 */
  private recover(a: Alert): Promise<void> {
    const run = this.late.get(a.id);
    if (run) return run;
    const s = this.st(a),
      begin = Date.now();
    if (begin - (s.tried ?? 0) < (this.off.has(a.symbol) ? PAUSE : 30e3)) return Promise.resolve();
    s.tried = begin;
    const p = this.before(this.since)
      .catch(() => {})
      .then(() => this.retrace(a, s, Math.max(this.since, begin - SLACK)))
      .then(
        (x): Pick<State, 'min'> & { checked?: number } => x,
        (e: Error): { min?: State['min']; checked?: number } | null => {
          log('지난 알림 확인 실패', a.symbol, e);
          if (this.state[a.id] !== s) return null;
          // 연결이 아예 없으면 돌아올 때까지 기다린다. 시세는 오는데 봉만 못 받으면 몇 번 뒤에 포기하고 사실대로 알린다
          if (this.down.has(a.symbol)) {
            if (!s.problem && Date.now() - s.checked > 10 * PAUSE) {
              s.problem = `${when(s.checked / 1000)}부터 시세를 받지 못하고 있습니다. 받게 되면 그동안을 되짚어 봅니다`;
              this.onProblem();
            }
            return null;
          }
          if ((this.heard.get(a.symbol)?.at ?? 0) < this.since || (s.tries = (s.tries ?? 0) + 1) < 4) return null;
          s.missed = {
            at: Date.now(),
            text: `${when(s.checked / 1000)}부터 ${when(Date.now() / 1000)}까지의 가격은 확인하지 못했습니다`,
          };
          this.onProblem();
          return {};
        },
      )
      .then((done) => {
        this.late.delete(a.id);
        if (!done || this.state[a.id] !== s) return;
        s.gap = s.cut = s.tries = s.tried = undefined;
        s.min = done.min;
        s.checked = done.checked ?? Date.now();
        this.solve(s);
        this.save();
        const q = this.heard.get(a.symbol);
        // 아직 끊겨 있으면 마지막으로 들은 가격은 끊기기 전의 것이다
        if (q && q.at >= this.since && !this.down.has(a.symbol)) return this.quote(q.q);
      });
    this.late.set(a.id, p);
    return p;
  }
  /** 되짚은 데까지의 때와, 그 1분에 이미 본 가격의 범위를 돌려준다 */
  private async retrace(a: Alert, s: State, need: number): Promise<Pick<State, 'checked' | 'min'>> {
    if (a.kind === 'price' && !isCrypto(a.symbol)) {
      await this.market.fresh(a.symbol, '1d').catch(() => {});
      this.rebase(a.symbol);
      a = (this.store.get('alert', a.id)?.body as Alert | undefined) ?? a;
    }
    const from = s.checked / 1000,
      until = Math.min(Date.now(), a.expires ?? Infinity) / 1000,
      cal = calendars[calOf(a.symbol)],
      { b, step, at } = await this.barsFrom(a.symbol, from, need),
      iv = parseInterval(a.interval),
      checked = Math.min(at, Date.now()),
      minute = Math.floor(checked / 60e3) * 60,
      e = b.t.length - 1,
      min =
        step !== 60 || e < 0 || b.t[e] > minute
          ? undefined
          : b.t[e] === minute
            ? { t: minute, h: b.h[e], l: b.l[e], full: true }
            : { t: minute, h: b.c[e], l: b.c[e], full: true }, // 아직 거래가 없던 1분
      done = { checked, min },
      counts = (i: number) => a.ext || sessionState(cal, b.t[i]) === 'open',
      side = { ...s.side },
      hits: { i: number; label: string; price: number; dir: number }[] = [];
    let i = b.t.findIndex((t) => t + step > from),
      z = i - 1;
    if (i < 0) return done;
    while (z >= 0 && !counts(z)) z--;
    let ref = z < 0 ? NaN : b.c[z];
    for (; i < b.t.length && b.t[i] < until; i++) {
      if (!counts(i)) continue;
      // 보고 있던 때와 겹치는 봉의 고가·저가는 그 전의 것일 수 있어 끝난 자리만 쓴다.
      // 다만 그 1분을 처음부터 보았다면, 본 범위를 벗어난 고가·저가는 못 보는 사이의 것이다
      const part = b.t[i] < from,
        own = part && step === 60 && s.min?.full && s.min.t === b.t[i] ? s.min : null,
        c = b.c[i],
        barFor = (price: number) =>
          part
            ? {
                h: own && price > own.h ? Math.max(b.h[i], c) : c,
                l: own && price < own.l ? Math.min(b.l[i], c) : c,
                c,
              }
            : { h: b.h[i], l: b.l[i], c };
      let hit = false;
      for (const l of await this.lines(a, b.t[i])) {
        const was = side[l.key] || (part ? 0 : Math.sign(ref - l.price) || 0);
        if (!was) {
          side[l.key] = Math.sign(c - l.price);
          continue;
        }
        const r = sweep(was, barFor(l.price), l.price, a.op);
        side[l.key] = r.side;
        // 이미 알린 봉에서 또 지난 것은 다시 알리지 않는다
        if (r.dir && !hit && !(a.repeat === 'bar' && ringBar(b.t[i], iv, cal).k === s.bar)) {
          hits.push({ i, label: l.label, price: l.price, dir: r.dir });
          hit = true;
        }
      }
      ref = b.c[i];
      if (hit && a.repeat === 'once') break;
    }
    if (this.state[a.id] !== s) return done; // 되짚는 사이에 알림을 고쳤다
    s.side = side;
    if (!hits.length) return done;
    const h = hits[0],
      n = hits.length;
    if (a.repeat === 'bar') s.bar = ringBar(b.t[hits[n - 1].i], iv, cal).k;
    this.fire(
      a,
      `${h.label}${this.fmt(a.symbol, h.price)} ${h.dir > 0 ? '위로' : '아래로'}`,
      n > 1
        ? `그동안 모두 ${n}번 지났고 마지막은 ${when(b.t[hits[n - 1].i])}`
        : `그때 고가 ${this.fmt(a.symbol, b.h[h.i])}, 저가 ${this.fmt(a.symbol, b.l[h.i])}`,
      b.t[h.i],
      a.interval,
      s.cut ? CUT : ASLEEP,
    );
    return done;
  }
  /** 켰을 때: 꺼져 있던 동안을 되짚는다. 그사이 기한이 끝난 알림도 기한까지는 본다 */
  async catchUp() {
    for (const d of this.store.list('alert')) {
      const a = d.body as Alert,
        s = this.state[a.id];
      if (!a.active || a.kind === 'condition' || !s || (a.expires && a.expires < s.checked)) continue;
      if (this.behind(a)) await this.recover(a);
    }
    this.save();
  }
  log(limit = 200): Fired[] {
    return (this.store.db.prepare('SELECT * FROM fired ORDER BY at DESC,id DESC LIMIT ?').all(limit) as any[]).map(
      (r) => ({ ...r, seen: !!r.seen }),
    );
  }
  seen() {
    this.store.db.prepare('UPDATE fired SET seen=1 WHERE seen=0').run();
  }
  stop() {
    clearInterval(this.timer);
    this.save();
  }
}
const cut = (b: Bars, n: number): Bars => ({
  k: b.k.slice(0, n),
  t: b.t.slice(0, n),
  o: b.o.slice(0, n),
  h: b.h.slice(0, n),
  l: b.l.slice(0, n),
  c: b.c.slice(0, n),
  v: b.v.slice(0, n),
});

const PS = `$ErrorActionPreference='Stop';[void][Windows.UI.Notifications.ToastNotificationManager,Windows.UI.Notifications,ContentType=WindowsRuntime];[void][Windows.Data.Xml.Dom.XmlDocument,Windows.Data.Xml.Dom.XmlDocument,ContentType=WindowsRuntime];$t=[Security.SecurityElement]::Escape($env:FIBO_T);$b=[Security.SecurityElement]::Escape($env:FIBO_B);$x=New-Object Windows.Data.Xml.Dom.XmlDocument;$x.LoadXml("<toast duration='long'><visual><binding template='ToastGeneric'><text>$t</text><text>$b</text></binding></visual><audio src='ms-winsoundevent:Notification.Looping.Alarm2' loop='false'/></toast>");[Windows.UI.Notifications.ToastNotificationManager]::CreateToastNotifier('{1AC14E77-02E7-4E5D-B744-2EB1AE5198B7}\\WindowsPowerShell\\v1.0\\powershell.exe').Show((New-Object Windows.UI.Notifications.ToastNotification $x))`;
const MAC = process.platform === 'darwin',
  OSA = ['on run a', 'display notification (item 2 of a) with title (item 1 of a) sound name "Glass"', 'end run'];
/** 윈도·맥 알림, ntfy, 텔레그램. 실패하면 이유를 돌려준다. 내용은 환경변수나 인수로 넘겨 명령에 섞이지 않게 한다. */
export async function notify(
  title: string,
  body: string,
  push: boolean,
  /** 연결이 안 되면 잠시 뒤 다시 보낸다. 잠에서 막 깨어난 컴퓨터는 아직 인터넷에 이어지지 않았을 수 있다 */
  retry = false,
): Promise<{ channel: string; ok: boolean; error?: string }[]> {
  const jobs: [string, Promise<unknown>][] = [],
    { ntfy, telegramToken, telegramChat } = config.secrets;
  if (config.toast)
    jobs.push([
      MAC ? '맥 알림' : '윈도 알림',
      new Promise((ok, no) => {
        const c = spawn(
          MAC ? 'osascript' : 'powershell.exe',
          MAC
            ? [...OSA.flatMap((x) => ['-e', x]), title, body]
            : ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', PS],
          { env: { ...process.env, FIBO_T: title, FIBO_B: body }, windowsHide: true, timeout: 15000 },
        );
        let e = '';
        c.stderr.on('data', (d) => (e += d));
        c.on('error', no);
        c.on('exit', (x) => (x === 0 ? ok(0) : no(new Error(e.slice(0, 200) || '실행 실패'))));
      }),
    ]);
  const send = (u: string, b: unknown) =>
    fetch(u, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(b),
      signal: AbortSignal.timeout(10000),
    }).then((r) => {
      if (!r.ok) throw Object.assign(new Error(`응답 ${r.status}`), { again: r.status === 429 || r.status >= 500 });
    });
  const post = async (u: string, b: unknown) => {
    for (const wait of retry ? [5e3, 30e3, 120e3] : [])
      try {
        return await send(u, b);
      } catch (e) {
        const x = e as Error & { again?: boolean };
        if (x.again === false) throw e; // 주소나 열쇠가 틀린 것은 다시 해도 같다
        await new Promise((r) => setTimeout(r, wait));
      }
    return send(u, b);
  };
  if (push && ntfy) jobs.push(['ntfy', post('https://ntfy.sh/', { topic: ntfy, title, message: body, priority: 4 })]);
  if (push && telegramToken && telegramChat)
    jobs.push([
      '텔레그램',
      post(`https://api.telegram.org/bot${telegramToken}/sendMessage`, {
        chat_id: telegramChat,
        text: `${title}\n${body}`,
      }),
    ]);
  return Promise.all(
    jobs.map(([channel, p]) =>
      p.then(
        () => ({ channel, ok: true }),
        (e: Error) => {
          log(channel, '전송 실패', e);
          return { channel, ok: false, error: e.name === 'TypeError' ? '연결할 수 없습니다' : redact(e.message) };
        },
      ),
    ),
  );
}
