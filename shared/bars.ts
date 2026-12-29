import { DAY, dateOf, monday, ymd, type Calendar } from './calendar.ts';

/** 봉 묶음. k는 봉의 고유 열쇠(일중=시작 UTC초, 일·주·월=기간 첫날 번호), t는 실제 시작 시각. */
export interface Bars {
  k: number[];
  t: number[];
  o: number[];
  h: number[];
  l: number[];
  c: number[];
  v: number[];
}
export const emptyBars = (): Bars => ({ k: [], t: [], o: [], h: [], l: [], c: [], v: [] });

export interface Interval {
  id: string;
  kind: 'min' | 'day' | 'week' | 'month';
  n: number;
}
const cache = new Map<string, Interval>();
/** TradingView와 같은 표기: "5", "240", "1D", "1W", "1M", "3M" */
export function parseInterval(id: string): Interval {
  if (/^\d{1,2}h$/i.test(id)) return parseInterval(String(Number(id.slice(0, -1)) * 60));
  const hit = cache.get(id);
  if (hit) return hit;
  const m = /^(\d*)([DWM]?)$/.exec(id.toUpperCase());
  const n = m ? (m[1] ? +m[1] : 1) : 0;
  const kind = m?.[2] === 'D' ? 'day' : m?.[2] === 'W' ? 'week' : m?.[2] === 'M' ? 'month' : 'min';
  const ok =
    m &&
    (m[1] || m[2]) &&
    n > 0 &&
    (kind === 'min' ? n <= 1440 : kind === 'month' ? 12 % n === 0 : kind === 'week' ? n <= 52 : n === 1);
  if (!ok) throw new Error(`지원하지 않는 봉 간격입니다: ${id}`);
  const r: Interval = { id: kind === 'min' ? String(n) : n + m![2], kind, n };
  cache.set(id, r);
  return r;
}
export function intervalLabel(id: string): string {
  const i = parseInterval(id);
  if (i.kind === 'min') return i.n % 60 === 0 ? `${i.n / 60}시간` : `${i.n}분`;
  if (i.kind === 'month') return i.n === 12 ? '1년' : `${i.n}개월`;
  return i.kind === 'day' ? '1일' : i.n + '주';
}
export const intervalSeconds = (i: Interval) => i.n * { min: 60, day: DAY, week: 7 * DAY, month: 30.44 * DAY }[i.kind];

/** 시각 t가 속한 봉의 열쇠 */
export function keyOf(t: number, iv: Interval, cal: Calendar, ext: boolean): number {
  const day = cal.dayOf(t);
  if (iv.kind === 'day') return day;
  if (iv.kind === 'week') return monday(0) + Math.floor((day - monday(0)) / (7 * iv.n)) * 7 * iv.n;
  if (iv.kind === 'month') {
    const { y, m } = dateOf(day);
    return ymd(y, Math.floor((m - 1) / iv.n) * iv.n + 1, 1);
  }
  let last = -1;
  for (const s of cal.segments(day, ext)) {
    if (t < s.start) break;
    const x = Math.min(t, s.end - 1);
    last = s.start + Math.floor((x - s.start) / (iv.n * 60)) * iv.n * 60;
  }
  return last < 0 ? t : last;
}

/** 작은 봉을 큰 봉으로 합친다. 주봉·월봉은 공급원 값을 쓰지 않고 항상 일봉에서 만든다. */
export function aggregate(b: Bars, iv: Interval, cal: Calendar, ext: boolean): Bars {
  const r = emptyBars();
  const step = iv.n * 60;
  let seg: { start: number; end: number } | undefined;
  let j = -1;
  for (let i = 0; i < b.t.length; i++) {
    const t = b.t[i];
    let k: number;
    if (iv.kind === 'min') {
      if (!seg || t < seg.start || t >= seg.end) {
        seg = cal.segments(cal.dayOf(t), ext).find((s) => s.start <= t && t < s.end);
        if (!seg) continue;
      }
      k = seg.start + Math.floor((t - seg.start) / step) * step;
    } else k = keyOf(t, iv, cal, ext);
    if (j < 0 || r.k[j] !== k) {
      j++;
      r.k.push(k);
      r.t.push(iv.kind === 'min' ? k : b.t[i]);
      r.o.push(b.o[i]);
      r.h.push(b.h[i]);
      r.l.push(b.l[i]);
      r.c.push(b.c[i]);
      r.v.push(b.v[i]);
    } else {
      if (b.h[i] > r.h[j]) r.h[j] = b.h[i];
      if (b.l[i] < r.l[j]) r.l[j] = b.l[i];
      r.c[j] = b.c[i];
      r.v[j] += b.v[i];
    }
  }
  return r;
}

export interface CleanReport {
  dropped: number;
  repaired: number;
  /** 이웃 봉과 동떨어져 바로잡은 값이 있는 봉의 시각 */
  spikes: number[];
}
/**
 * 공급원 자료 정제: 순서·중복·빈 값·말이 안 되는 고저가를 바로잡고 무엇을 고쳤는지 보고한다.
 * signed는 금리차처럼 0이나 음수가 될 수 있는 자료다.
 */
export function sanitize(b: Omit<Bars, 'k'>, signed = false): { bars: Bars; report: CleanReport } {
  const r = emptyBars(),
    report: CleanReport = { dropped: 0, repaired: 0, spikes: [] };
  const ok = (x: number) => typeof x === 'number' && Number.isFinite(x),
    price = (x: number) => (ok(x) && (signed || x > 0) ? x : NaN);
  const idx = b.t.map((_, i) => i).sort((x, y) => b.t[x] - b.t[y] || x - y);
  for (const i of idx) {
    let o = price(b.o[i]),
      c = price(b.c[i]),
      h = price(b.h[i]),
      l = price(b.l[i]);
    if (!ok(b.t[i]) || (Number.isNaN(o) && Number.isNaN(c))) {
      report.dropped++;
      continue;
    }
    // 값이 일부만 비었으면 봉을 버리지 않는다. 봉이 하나 빠지면 그 뒤 그림의 봉 번호가 모두 밀린다.
    if (Number.isNaN(o)) o = c;
    if (Number.isNaN(c)) c = o;
    const high = Number.isNaN(h) ? o : h,
      low = Number.isNaN(l) ? c : l,
      hi = Math.max(high, low, o, c),
      lo = Math.min(high, low, o, c);
    if (hi !== h || lo !== l) {
      h = hi;
      l = lo;
      report.repaired++;
    }
    const n = r.t.length;
    if (n && r.t[n - 1] === b.t[i]) {
      // 같은 시각이면 나중 값을 믿는다
      r.o[n - 1] = o;
      r.h[n - 1] = h;
      r.l[n - 1] = l;
      r.c[n - 1] = c;
      r.v[n - 1] = ok(b.v[i]) ? b.v[i] : 0;
      report.dropped++;
      continue;
    }
    r.k.push(b.t[i]);
    r.t.push(b.t[i]);
    r.o.push(o);
    r.h.push(h);
    r.l.push(l);
    r.c.push(c);
    r.v.push(ok(b.v[i]) ? b.v[i] : 0);
  }
  if (!signed) despike(r, report);
  return { bars: r, report };
}
/** 앞뒤 봉과 5배 넘게 동떨어진 값은 체결이 아니라 자료 오류다(취소된 0.01달러 체결 등). 이웃 값으로 바로잡고 기록한다. */
function despike(b: Bars, report: CleanReport) {
  const FAR = 5,
    n = b.t.length;
  // 바로 옆 봉도 틀렸을 수 있으므로 앞뒤 세 값의 가운데 값을 기준으로 삼는다
  const mid = (a: number, b: number, c: number) => Math.max(Math.min(a, b), Math.min(Math.max(a, b), c));
  for (let i = 2; i < n - 2; i++) {
    const p = mid(b.c[i - 1], b.o[i - 1], b.c[i - 2]),
      q = mid(b.o[i + 1], b.c[i + 1], b.c[i + 2]),
      hi = Math.max(p, q),
      lo = Math.min(p, q),
      far = (x: number) => x > hi * FAR || x < lo / FAR;
    if (hi > lo * 2 || !(far(b.o[i]) || far(b.c[i]) || far(b.h[i]) || far(b.l[i]))) continue; // 앞뒤가 서로 다르면 진짜 급등락일 수 있다
    if (far(b.o[i])) b.o[i] = p;
    if (far(b.c[i])) b.c[i] = q;
    const top = Math.max(b.o[i], b.c[i]),
      bottom = Math.min(b.o[i], b.c[i]);
    if (far(b.h[i]) || b.h[i] < top) b.h[i] = top;
    if (far(b.l[i]) || b.l[i] > bottom) b.l[i] = bottom;
    report.spikes.push(b.t[i]);
  }
}

/** b를 a 위에 덮어 합친다 (같은 시각은 b가 이긴다) */
export function mergeBars(a: Bars, b: Bars): Bars {
  const r = emptyBars(),
    K = ['k', 't', 'o', 'h', 'l', 'c', 'v'] as const;
  let i = 0,
    j = 0;
  while (i < a.t.length || j < b.t.length) {
    const useB = i >= a.t.length || (j < b.t.length && b.t[j] <= a.t[i]);
    if (useB) {
      if (i < a.t.length && a.t[i] === b.t[j]) i++;
      for (const x of K) r[x].push(b[x][j]);
      j++;
    } else {
      for (const x of K) r[x].push(a[x][i]);
      i++;
    }
  }
  return r;
}
