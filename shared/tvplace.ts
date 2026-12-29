import { keyOf, parseInterval } from './bars.ts';
import { tvCalendar } from './calendar.ts';
import { calOf } from './symbols.ts';
import { TimeAxis } from './timeaxis.ts';

/**
 * TradingView 점의 자리 찾기.
 *
 * 점은 {time_t, offset, interval}로 온다. offset은 time_t의 봉에서 그 점의 interval 단위로 몇 봉 떨어졌는지다(음수는 과거).
 * 원칙은 실제 봉을 세는 것이다. 다만 TradingView가 가진 봉과 우리가 가진 봉이 다를 수 있으므로(거래소 점검으로 빠진 봉),
 * 원본에 함께 들어 있는 복사 당시의 화면 위치(geometry)로 결과를 검산한다. 셀 수도 검산할 수도 없으면 그리지 않고 기다린다.
 */

/** 해석 규칙의 번호. 규칙을 바꾸면 올린다. 저장된 그림은 보관한 원본에서 다시 계산된다. */
export const RULE = 2;
/** 이보다 먼 offset은 자료가 아니라 오류로 본다 (1분봉으로 약 38년) */
export const MAX_OFFSET = 2e7;

export interface TvPoint {
  t: number;
  /** offset */
  n: number;
  iv: string;
}
/** 자리가 확실한 점(offset 0)의 시각과 복사 당시 화면의 가로 위치 */
export interface Seen {
  t: number;
  x: number;
}
export interface PlaceItem {
  id: string;
  points: TvPoint[];
  /** 점마다의 화면 가로 위치. 원본에 없으면 비운다 */
  x?: number[];
}
/** 무엇이 모자라 아직 그리지 못하는지 */
export interface Wait {
  /** check: 아직 서버가 세지 않음, short: 과거 봉이 모자람, source: 시세 공급원이 없음, interval: 봉 간격을 모름 */
  k: 'check' | 'short' | 'source' | 'interval';
  iv: string;
  /** 모자란 봉 수 */
  need?: number;
  /** 가진 봉의 첫 시각 */
  since?: number;
}
export interface Placed {
  id: string;
  /** 점의 시각. 기다리는 그림이면 달력으로 어림한 값이다 */
  t: number[];
  /** bars: 실제 봉을 셈, calendar: 거래 달력으로 셈(화면 위치로 확인), view: 화면 위치에 맞춤 */
  how: 'bars' | 'calendar' | 'view';
  /** 다른 방법으로 셌을 때의 시각. 어긋나는 점이 있을 때만 있다 */
  bars?: number[];
  cal?: number[];
  /** 복사할 때 TradingView 화면의 봉 간격 */
  view?: string;
  ext?: boolean;
  /** 아직 그리지 않는다 */
  wait?: Wait;
  /** 실제 봉은 모자랐지만 거래 달력으로 센 자리가 화면 위치와 맞아 그린 그림 */
  lack?: Wait;
  /** 달력을 믿은 근거: 가진 실제 봉 이만큼이 거래 달력과 같았다 */
  sure?: number;
}
/** 실제 봉으로 만든 시간축. 봉이 하나도 없으면 null */
export type Axes = (iv: string, ext: boolean) => TimeAxis | null;
/** 이 간격의 봉이 거래 달력과 같다고 확인됐으면 견주어 본 봉 수, 아니면 0 */
export type Sure = (iv: string, ext: boolean) => number;
/** 공급원의 봉이 TradingView와 다르게 잘려 있어, 실제 봉이 있어도 달력으로 세야 하는 시장 (한국·일본의 분봉) */
const byRule = (symbol: string) => ['kr', 'jp'].includes(calOf(symbol));

const VIEWS = ['1', '3', '5', '10', '15', '30', '45', '60', '120', '180', '240', '1D', '1W', '1M', '3M', '12M'];
interface View {
  iv: string;
  ax: TimeAxis;
  /** 화면 위치 → 봉 번호 */
  at(x: number): number;
}
const count = (pts: Seen[]) => new Set(pts.map((p) => p.x.toFixed(9))).size;

/** 한 번에 복사한 그림들의 자리를 찾는다 (한 종목씩). days는 실제 거래일 목록 */
export class Placer {
  private symbol: string;
  private axes: Axes;
  private days?: number[];
  private sure: Sure;
  private known: Seen[];
  private views: View[] = [];
  private cals = new Map<string, TimeAxis>();
  constructor(symbol: string, known: Seen[], axes: Axes, days?: number[], sure: Sure = () => 0) {
    this.sure = sure;
    this.symbol = symbol;
    this.axes = axes;
    this.days = days;
    this.known = [...new Map(known.map((k) => [k.x.toFixed(9), k])).values()];
    if (this.known.length > 1) this.views = this.fit(this.known);
  }
  /** 거래 달력으로만 만든 시간축 */
  private calendar(id: string, ext: boolean, t: number): TimeAxis {
    const k = `${id}|${ext}`;
    let ax = this.cals.get(k);
    if (!ax) {
      const iv = parseInterval(id),
        cal = tvCalendar(calOf(this.symbol));
      ax = new TimeAxis([keyOf(t, iv, cal, ext)], [t], iv, cal, ext, this.days);
      this.cals.set(k, ax);
    }
    return ax;
  }
  /** 거래 달력대로 봉을 세어 옮긴 시각 */
  byCalendar(p: TvPoint, ext: boolean): number {
    if (!p.n) return p.t;
    const ax = this.calendar(p.iv, ext, p.t);
    return ax.timeAt(ax.indexOf(p.t) + p.n);
  }
  /** 봉 번호와 가로 위치가 직선으로 맞는 봉 간격을 모두 찾는다 */
  private fit(pts: Seen[]): View[] {
    const lo = pts.reduce((a, b) => (b.x < a.x ? b : a)),
      hi = pts.reduce((a, b) => (b.x > a.x ? b : a)),
      out: View[] = [];
    for (const iv of VIEWS) {
      const ax = this.calendar(iv, false, hi.t),
        a = ax.indexOf(lo.t),
        n = ax.indexOf(hi.t) - a;
      if (n <= 0) continue;
      const at = (x: number) => a + ((x - lo.x) / (hi.x - lo.x)) * n;
      if (pts.every((p) => Math.abs(at(p.x) - ax.indexOf(p.t)) < 0.05)) out.push({ iv, ax, at });
    }
    return out;
  }
  /** 이 시각들이 복사 당시 화면과 맞는가. 맞으면 그 화면의 봉 간격, 아니면 null */
  private seen(t: number[], x: number[] | null): string | null {
    if (!x) return null;
    const mine = t.map((v, i) => ({ t: v, x: x[i] }));
    if (count([...this.known, ...mine]) < 3) return null; // 두 점은 어떤 눈금에도 맞는다. 셋부터가 증거다
    const ok =
      this.known.length > 1
        ? this.views.filter((v) => mine.every((p) => Math.abs(v.at(p.x) - v.ax.indexOf(p.t)) < 0.05))
        : this.fit([...this.known, ...mine]);
    return ok.at(-1)?.iv ?? null;
  }

  place(item: PlaceItem): Placed {
    const P = item.points,
      raw = P.map((p) => p.t),
      out = (t: number[], how: Placed['how'], o: Partial<Placed> = {}): Placed => ({ id: item.id, t, how, ...o });
    if (P.every((p) => !p.n)) return out(raw, 'bars');
    const odd = P.find((p) => p.n && !known(p.iv));
    if (odd) return out(raw, 'bars', { wait: { k: 'interval', iv: odd.iv } });

    const ext = P.some((p) => p.n && isExt(this.symbol, p)),
      cal = P.map((p) => this.byCalendar(p, ext)),
      lack: Wait[] = [];
    if (byRule(this.symbol) && !ext) {
      const moved = P.filter((p) => p.n && parseInterval(p.iv).kind === 'min'),
        // 복사한 점이 이 규칙의 봉 위에 있지 않으면 규칙이 다른 것이다
        fits = P.every((p) => !known(p.iv) || parseInterval(p.iv).kind !== 'min' || onGrid(this.symbol, p)),
        n = moved.length && fits ? Math.min(...moved.map((p) => this.sure(p.iv, ext))) : 0;
      if (n > 0) {
        const X = item.x?.length === P.length ? item.x : null,
          view = this.seen(cal, X);
        // 견줄 화면이 있는데 맞지 않으면 아래의 일반 규칙으로 넘긴다
        if (view || !X || count([...this.known, ...X.map((x) => ({ t: 0, x }))]) < 3)
          return out(cal, 'calendar', { sure: n, ...(view ? { view } : {}) });
      }
    }
    const bars = P.map((p, i) => {
      if (!p.n) return p.t;
      const ax = this.axes(p.iv, ext),
        r = ax ? byBars(p, ax) : { short: Math.abs(p.n) };
      if ('t' in r) return r.t;
      lack.push(
        ax ? { k: 'short', iv: p.iv, need: r.short, since: ax.t[0] } : { k: 'source', iv: p.iv, need: r.short },
      );
      return cal[i];
    });
    const wait = lack.sort((a, b) => b.need! - a.need!)[0] as Wait | undefined,
      e = ext ? { ext } : {},
      both = bars.some((t, i) => t !== cal[i]) ? { bars, cal } : {},
      X = item.x?.length === P.length ? item.x : null;

    // 1) 실제 봉을 센 값이 복사 당시 화면과 맞으면 그대로 쓴다
    const a = wait ? null : this.seen(bars, X);
    if (a) return out(bars, 'bars', { ...e, ...both, view: a });
    // 2) 실제 봉이 모자라거나 화면과 어긋나면, 거래 달력으로 센 값이 화면과 맞는지 본다
    const b = this.seen(cal, X);
    if (b) return out(cal, 'calendar', { ...e, ...(wait ? { lack: wait } : both), view: b });
    // 3) 둘 다 어긋나면 화면이 가리키는 봉 안에서 가장 가까운 자리로 옮긴다
    const s = this.known.length > 2 ? this.views.at(-1) : undefined;
    if (X && s) {
      const base = wait ? cal : bars,
        t = P.map((p, i) => {
          if (!p.n) return p.t;
          const k = Math.round(s.at(X[i])),
            from = s.ax.timeAt(k),
            to = s.ax.timeAt(k + 1);
          if (base[i] >= from && base[i] < to) return base[i];
          const ax = (wait ? null : this.axes(p.iv, ext)) ?? this.calendar(p.iv, ext, p.t);
          if (base[i] >= to) return ax.timeAt(ax.indexOf(to) - 1);
          const j = ax.indexOf(from);
          return ax.timeAt(j) < from ? ax.timeAt(j + 1) : ax.timeAt(j);
        });
      return out(t, 'view', { ...e, bars, cal, ...(wait ? { lack: wait } : {}), view: s.iv });
    }
    if (wait) {
      // 4) 가진 봉이 모두 달력과 같은 종목이면 그 앞도 달력으로 센다
      // 한국·일본은 위에서 이미 보았다
      const n = byRule(this.symbol) ? 0 : Math.min(...P.filter((p) => p.n).map((p) => this.sure(p.iv, ext)));
      return out(cal, 'calendar', { ...e, ...(n > 0 ? { lack: wait, sure: n } : { wait }) });
    }
    return out(bars, 'bars', { ...e, ...both });
  }
}
const known = (iv: string) => {
  try {
    return !!parseInterval(iv);
  } catch {
    return false;
  }
};
/** TradingView의 봉이 열리는 시각인가 */
function onGrid(symbol: string, p: TvPoint): boolean {
  const cal = tvCalendar(calOf(symbol)),
    iv = parseInterval(p.iv),
    day = cal.dayOf(p.t);
  return cal.segments(day, false).some((s) => p.t >= s.start && p.t < s.end) && keyOf(p.t, iv, cal, false) === p.t;
}
/** 정규장 봉이 아니라 프리·애프터마켓까지 켠 화면에서 찍은 점인가 */
export function isExt(symbol: string, p: TvPoint): boolean {
  const cal = tvCalendar(calOf(symbol)),
    iv = parseInterval(p.iv);
  return iv.kind === 'min' && keyOf(p.t, iv, cal, false) !== p.t && keyOf(p.t, iv, cal, true) === p.t;
}
/** 실제로 있는 봉을 세어 옮긴 시각. 봉이 모자라면 몇 개가 모자라는지 */
export function byBars(p: TvPoint, ax: TimeAxis): { t: number } | { short: number } {
  if (!p.n) return { t: p.t };
  if (ax.last < 0) return { short: Math.abs(p.n) };
  const from = ax.indexOf(p.t);
  if (from < 0) return { short: Math.max(-from, -(from + p.n)) };
  // 마지막 봉보다 앞날은 아직 없는 봉이므로 거래 달력이 유일한 답이다
  return from + p.n < 0 ? { short: -(from + p.n) } : { t: ax.timeAt(from + p.n) };
}

/** 복사할 때의 세로 눈금. 가격과 세로 위치가 직선으로 맞는 쪽을 고른다. 알 수 없으면 null */
export function scaleOf(pts: { p: number; y: number }[]): 'lin' | 'log' | null {
  if (new Set(pts.map((q) => q.p)).size < 3) return null;
  const err = (f: (p: number) => number) => {
    const lo = pts.reduce((a, b) => (b.p < a.p ? b : a)),
      hi = pts.reduce((a, b) => (b.p > a.p ? b : a)),
      k = (hi.y - lo.y) / (f(hi.p) - f(lo.p));
    return k ? Math.max(...pts.map((q) => Math.abs(lo.y + k * (f(q.p) - f(lo.p)) - q.y))) : Infinity;
  };
  const lin = err((p) => p),
    log = pts.every((q) => q.p > 0) ? err(Math.log) : Infinity,
    ok = 1e-6;
  return lin < ok && lin <= log ? 'lin' : log < ok ? 'log' : null;
}
