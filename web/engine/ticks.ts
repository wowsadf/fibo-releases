import { offsetAt, type Calendar } from '../../shared/calendar.ts';
import type { TimeAxis } from '../../shared/timeaxis.ts';
import { fromS, toS, type Scale } from '../../shared/drawing.ts';

export const nice = (x: number) => {
  const e = 10 ** Math.floor(Math.log10(x)),
    m = x / e;
  return (m <= 1 ? 1 : m <= 2 ? 2 : m <= 2.5 ? 2.5 : m <= 5 ? 5 : 10) * e;
};
export interface PriceTick {
  s: number;
  p: number;
  big: boolean;
  mid: boolean;
}
/** 가격 눈금: 큰 눈금 사이를 다시 5 또는 10으로 나눈 잔눈금까지 만든다 (자처럼 읽는다) */
export function priceTicks(
  lo: number,
  hi: number,
  px: number,
  scale: Scale,
  tick: number,
): { ticks: PriceTick[]; step: number } {
  const out: PriceTick[] = [];
  if (!(hi > lo) || px < 20) return { ticks: out, step: 1 };
  const per = px / (hi - lo),
    BIG = 46;
  if (scale === 'lin') {
    const step = Math.max(nice(BIG / per), tick),
      m = step / 10 ** Math.floor(Math.log10(step) + 1e-9),
      div = Math.abs(m - 2) < 0.01 ? 4 : 5,
      sub = [div * 2, div].map((d) => step / d).find((s) => s * per >= 4.5 && s >= tick * 0.999) ?? step,
      n = Math.round(step / sub);
    for (let i = Math.ceil(lo / sub); i * sub <= hi && out.length < 2000; i++)
      out.push({ s: i * sub, p: i * sub, big: i % n === 0, mid: n % 2 === 0 && i % (n / 2) === 0 });
    return { ticks: out, step };
  }
  let p = fromS(lo, scale),
    last = nice(Math.max(tick, p * (Math.exp(BIG / per) - 1)));
  p = Math.ceil(p / last) * last;
  for (let g = 0; g < 400 && toS(p, scale) <= hi; g++) {
    const st = Math.max(tick, nice(p * (Math.exp(BIG / per) - 1))),
      q = Math.ceil((p + st * 0.5) / st) * st;
    out.push({ s: toS(p, scale), p, big: true, mid: false });
    const sub = (q - p) / 5;
    if ((toS(p + sub, scale) - toS(p, scale)) * per >= 4.5)
      for (let j = 1; j < 5; j++) out.push({ s: toS(p + sub * j, scale), p: p + sub * j, big: false, mid: false });
    last = st;
    p = q;
  }
  return { ticks: out, step: last };
}
export interface TimeTick {
  i: number;
  w: number;
  text: string;
}
export interface Clock {
  off(t: number): number;
}
/** tz가 비어 있으면 한국 시간, 'exchange'면 거래소가 있는 곳의 시간 */
export const clockOf = (cal: Calendar, tz: string): Clock => ({
  off: (t) => offsetAt(tz === 'exchange' ? cal.tz : tz || 'Asia/Seoul', t),
});
/** 시간 눈금의 무게: 5 해, 4 달, 3 날, 2 시, 1 분 */
function weigh(a: Date, b: Date): number {
  if (a.getUTCFullYear() !== b.getUTCFullYear()) return 5;
  if (a.getUTCMonth() !== b.getUTCMonth()) return 4;
  if (a.getUTCDate() !== b.getUTCDate()) return 3;
  if (a.getUTCHours() !== b.getUTCHours()) return 2;
  return 1;
}
const DOW = '일월화수목금토',
  p2 = (n: number) => String(n).padStart(2, '0');
export function localDate(ax: TimeAxis, i: number, c: Clock): Date {
  if (ax.iv.kind !== 'min') return new Date(ax.keyAt(i) * 864e5);
  const t = ax.keyAt(i);
  return new Date((t + c.off(t)) * 1000);
}
export function timeTicks(
  ax: TimeAxis,
  from: number,
  to: number,
  spacing: number,
  c: Clock,
  cache: Map<number, [number, string]>,
): TimeTick[] {
  const a = Math.ceil(from),
    z = Math.floor(to),
    n = z - a;
  if (n <= 0 || !ax.k.length) return [];
  const min = 74 / spacing,
    stride = Math.max(1, Math.floor(1 / spacing / 1.5)),
    all: TimeTick[] = [];
  for (let i = a - (((a % stride) + stride) % stride); i <= z; i += stride) {
    let e = cache.get(i * 4096 + stride);
    if (!e) {
      const d = localDate(ax, i, c),
        w = weigh(localDate(ax, i - stride, c), d);
      e = [
        w,
        w === 5
          ? `${d.getUTCFullYear()}`
          : w === 4
            ? `${d.getUTCMonth() + 1}월`
            : w === 3
              ? `${d.getUTCDate()}일`
              : `${p2(d.getUTCHours())}:${p2(d.getUTCMinutes())}`,
      ];
      if (cache.size > 60000) cache.clear();
      cache.set(i * 4096 + stride, e);
    }
    if (i >= a) all.push({ i, w: e[0], text: e[1] });
  }
  const out: TimeTick[] = [];
  for (let w = 5; w >= 1; w--) {
    const L = all.filter((t) => t.w === w);
    if (!L.length) continue;
    let last = -Infinity;
    const cand = L.length > 1 && w < 5 && (L.length * 74) / spacing > n * 1.6 ? thin(L, w, ax, c, min) : L;
    for (const t of cand) {
      if (t.i - last < min) continue;
      if (out.some((o) => Math.abs(o.i - t.i) < min)) continue;
      out.push(t);
      last = t.i;
    }
    if (out.length * min > n * 0.55) break;
  }
  return out;
}
/** 월은 분기, 날은 5일, 시각은 정시처럼 읽기 좋은 간격으로 솎는다 */
function thin(L: TimeTick[], w: number, ax: TimeAxis, c: Clock, min: number): TimeTick[] {
  const sets = w === 4 ? [1, 2, 3, 6] : w === 3 ? [1, 2, 5, 10] : w === 2 ? [1, 2, 3, 4, 6, 12] : [1, 5, 10, 15, 30],
    gap = (L[L.length - 1].i - L[0].i) / Math.max(1, L.length - 1);
  const k = sets.find((s) => gap * s >= min) ?? sets[sets.length - 1];
  return k === 1
    ? L
    : L.filter((t) => {
        const d = localDate(ax, t.i, c);
        return (
          (w === 4 ? d.getUTCMonth() : w === 3 ? d.getUTCDate() - 1 : w === 2 ? d.getUTCHours() : d.getUTCMinutes()) %
            k ===
          0
        );
      });
}
export function fullTime(ax: TimeAxis, i: number, c: Clock): string {
  const d = localDate(ax, i, c),
    day = `${d.getUTCFullYear()}. ${d.getUTCMonth() + 1}. ${d.getUTCDate()}.`;
  return ax.iv.kind === 'min'
    ? `${day} (${DOW[d.getUTCDay()]}) ${p2(d.getUTCHours())}:${p2(d.getUTCMinutes())}`
    : ax.iv.kind === 'day'
      ? `${day} (${DOW[d.getUTCDay()]})`
      : ax.iv.kind === 'week'
        ? `${day} 주`
        : `${d.getUTCFullYear()}. ${d.getUTCMonth() + 1}.`;
}
