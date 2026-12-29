import { keyOf, parseInterval } from '../shared/bars.ts';
import { TV_SINCE, calendars, tvCalendar } from '../shared/calendar.ts';
import { calOf, hasQuotes } from '../shared/symbols.ts';
import type { Bars } from '../shared/bars.ts';
import { TimeAxis } from '../shared/timeaxis.ts';
import { MAX_OFFSET, Placer, isExt, type Placed, type PlaceItem, type Seen, type TvPoint } from '../shared/tvplace.ts';
import type { Market } from './market.ts';
import { BASE_SEC, baseFor } from './providers.ts';

const num = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x);
/** 화면에서 온 요청을 검사한다. 바깥 자료(붙여넣기)에서 나온 값이므로 하나씩 본다. */
export function readRequest(b: any): { known: Seen[]; items: PlaceItem[] } {
  const bad = () => new Error('자리를 찾을 그림 정보가 올바르지 않습니다');
  if (!Array.isArray(b?.items) || b.items.length > 5000 || !Array.isArray(b.known) || b.known.length > 20000)
    throw bad();
  const time = (t: unknown): t is number => num(t) && t > -2e9 && t < 1e10;
  let total = 0;
  return {
    known: b.known.map((k: any) => {
      if (!time(k?.t) || !num(k.x)) throw bad();
      return { t: k.t, x: k.x };
    }),
    items: b.items.map((i: any) => {
      if (typeof i?.id !== 'string' || i.id.length > 200 || !Array.isArray(i.points) || !i.points.length) throw bad();
      if ((total += i.points.length) > 50000) throw bad();
      const points: TvPoint[] = i.points.map((p: any) => {
        if (!time(p?.t) || !Number.isInteger(p.n) || Math.abs(p.n) > MAX_OFFSET || typeof p.iv !== 'string')
          throw bad();
        return { t: p.t, n: p.n, iv: p.iv.slice(0, 10) };
      });
      const x = Array.isArray(i.x) && i.x.length === points.length && i.x.every(num) ? (i.x as number[]) : undefined;
      return { id: i.id, points, ...(x ? { x } : {}) };
    }),
  };
}

/** 한 종목의 그림들이 놓일 자리를 실제 봉으로 찾는다. 모자란 과거 봉은 공급원이 주는 만큼 더 받아 온다. */
export async function place(market: Market, symbol: string, known: Seen[], items: PlaceItem[]): Promise<Placed[]> {
  const cal = calendars[calOf(symbol)],
    has = hasQuotes(symbol);
  const daily = has ? await market.fresh(symbol, '1d', true) : null,
    days = daily ? [...new Set(daily.bars.t.map((t) => cal.dayOf(t)))] : undefined;
  const rough = new Placer(symbol, [], () => null, days),
    axes = new Map<string, TimeAxis>(),
    sure = new Map<string, number>(),
    oldest = new Map<string, number>();
  if (daily)
    for (const i of items)
      for (const p of i.points) {
        if (!p.n) continue;
        try {
          parseInterval(p.iv);
        } catch {
          continue;
        }
        const ext = i.points.some((q) => q.n && q.iv === p.iv && isExt(symbol, q)),
          k = `${p.iv}|${ext}`;
        oldest.set(k, Math.min(oldest.get(k) ?? Infinity, p.t, rough.byCalendar(p, ext)));
      }
  for (const [k, target] of oldest) {
    const [id, x] = k.split('|'),
      ext = x === 'true',
      iv = parseInterval(id),
      base = baseFor(iv.kind, iv.n);
    let T = daily!.bars.t;
    if (iv.kind === 'min') {
      const s = await market.fresh(symbol, base, true);
      T = s.bars.t;
      // 빠진 봉이 있으면 달력으로 센 것보다 더 과거까지 가야 하므로 넉넉히 받고, 그래도 모자라면 한 번 더 간다
      for (const spare of [40, 400]) {
        const until = target - spare * 86400 - iv.n * 60;
        if (T[0] <= until) break;
        const old = await market.past(symbol, base, until);
        if (!old) break;
        T = [...old, ...s.bars.t];
        if (enough(items, id, axis(T))) break;
      }
    }
    axes.set(k, axis(T));
    if (iv.kind === 'min' && !ext) sure.set(k, steady(T, BASE_SEC[base], symbol, daily!.bars, target));
    function axis(given: number[]) {
      const times = iv.kind === 'min' && !ext ? fillSupplierGaps(given, BASE_SEC[base], symbol, days!) : given;
      const K: number[] = [],
        S: number[] = [];
      for (const t of times) {
        if (iv.kind === 'min' && !ext && cal.id !== '247') {
          const [g] = cal.segments(cal.dayOf(t), false);
          if (t < g.start || t >= g.end) continue;
        }
        const key = keyOf(t, iv, cal, ext);
        if (K.at(-1) === key) continue;
        K.push(key);
        S.push(iv.kind === 'min' ? key : t);
      }
      return new TimeAxis(K, S, iv, cal, ext, days);
    }
  }
  const P = new Placer(
    symbol,
    known,
    (iv, ext) => axes.get(`${iv}|${ext}`) ?? null,
    days,
    (iv, ext) => {
      return sure.get(`${iv}|${ext}`) ?? 0;
    },
  );
  return items.map((i) => P.place(i));
}
/**
 * 거래소에는 있었지만 공급원이 빠뜨린 봉을 채워 센다. 예: Yahoo의 한국 1시간봉에는 15시 봉(종가 단일가)이 거의 매일 없다.
 * 그 날 일봉이 실제로 있을 때만 채운다. 거래가 뜸해 원래 빈 봉이 많은 종목은 채우지 않는다.
 */
export function fillSupplierGaps(T: number[], step: number, symbol: string, days: number[]): number[] {
  const cal = calendars[calOf(symbol)];
  if ((cal.id !== 'us' && cal.id !== 'kr') || !T.length) return T;
  const have = new Set(T),
    a = cal.dayOf(T[0]),
    z = cal.dayOf(T.at(-1)!),
    sure: number[] = [],
    maybe: number[] = [];
  let slots = 0;
  for (const d of days) {
    if (d <= a || d >= z) continue;
    const [g] = cal.segments(d, false),
      S: number[] = [];
    for (let t = g.start; t < g.end; t += step) S.push(t);
    slots += S.length;
    const last = S.findLastIndex((t) => have.has(t)),
      first = S.findIndex((t) => have.has(t)),
      short = cal.id === 'us' && g.end - g.start < 6 * 3600;
    S.forEach((t, i) => {
      if (have.has(t)) return;
      if (last < 0 || (i > last && (cal.id === 'kr' || short))) sure.push(t);
      // 한국은 새해 첫날과 수능일에 10시에 열므로 아침의 빈 봉은 진짜로 없는 봉이다
      else if (!(cal.id === 'kr' && i < first)) maybe.push(t);
    });
  }
  const add = maybe.length < slots * 0.01 ? [...sure, ...maybe] : sure;
  return add.length ? [...T, ...add].sort((x, y) => x - y) : T;
}
/**
 * 봉이 거래 달력과 같다고 볼 수 있는 종목인가. 견주어 본 봉 수를 돌려주고, 아니면 0.
 * 미국·한국·일본 주식만 본다. 거래가 한 번도 없던 칸에는 봉이 생기지 않으므로 두 가지를 모두 요구한다:
 * 가진 봉에서 빈 곳이 0.5% 이하이고(뜸한 종목은 흩어져 비고, 공급원의 장애는 한 덩어리로 비므로 덩어리로 센다), 세어야 할 기간의 거래대금이 봉마다 10만 달러쯤(1억 4천만 원, 1500만 엔)을 넘는다.
 * 공급원이 늘 빠뜨리는 칸(일본의 개장 첫 칸, 한국의 장 끝)은 뜸해서 빈 것이 아니므로 세지 않는다.
 * 2016~2026년의 실제 1분봉으로 확인: MNST·AAPL의 1시간봉 18,949개는 모두, 5분봉 211,092개는 0.02% 안에서 달력과 같다.
 */
const MONEY: Partial<Record<string, number>> = { us: 1e5, kr: 1.4e8, jp: 1.5e7 };
export function steady(T: number[], step: number, symbol: string, daily: Bars, since: number): number {
  const cal = calendars[calOf(symbol)],
    rule = tvCalendar(cal.id),
    money = MONEY[cal.id];
  if (!money || !T.length || cal.dayOf(since) < (TV_SINCE[cal.id] ?? -Infinity)) return 0;
  const have = new Set(T),
    a = cal.dayOf(T[0]),
    z = cal.dayOf(T.at(-1)!),
    from = cal.dayOf(since);
  let slots = 0,
    empty = 0,
    holes = 0,
    first = 0;
  const past: number[] = [],
    lately: number[] = [];
  for (let i = 0; i < daily.t.length; i++) {
    const d = cal.dayOf(daily.t[i]);
    if (d < from || d >= z) continue;
    const [g] = cal.segments(d, false),
      parts = rule.segments(d, false),
      S: number[] = [];
    for (let t = g.start; t < g.end; t += step)
      if (parts.some((s) => t < s.end && t + step > s.start) && !rule.silent?.(d, t, step)) S.push(t);
    if (d <= a) {
      past.push((daily.c[i] * daily.v[i]) / S.length);
      continue;
    }
    // 한국·일본은 공급원이 장 끝의 봉을 자주 빠뜨린다. 받은 마지막 봉까지만 견준다
    const last = cal.id === 'us' ? S.length : S.findLastIndex((t) => have.has(t)) + 1;
    slots += last;
    if (last) lately.push((daily.c[i] * daily.v[i]) / S.length);
    for (const [k, t] of S.slice(0, last).entries())
      if (!k && cal.id !== 'us' && !have.has(t)) first++;
      else if (!have.has(t)) {
        empty++;
        if (!k || have.has(S[k - 1]) || (k === 1 && cal.id !== 'us')) holes++;
      }
  }
  // 한국·일본은 기준이 넉넉하다. 빈칸이 없던 최근의 거래대금 절반이면 그때도 비지 않았다고 본다
  const usual = lately.sort((x, y) => x - y)[lately.length >> 1] ?? Infinity,
    enough = cal.id === 'us' ? money : Math.max(money / 4, Math.min(money, usual / 2)),
    thin = past.filter((x) => x < enough).length,
    listed = cal.dayOf(daily.t[0]) <= from,
    n = slots - first;
  return listed &&
    n >= (cal.id === 'us' ? 500 : 60) &&
    holes <= n * 0.005 &&
    empty <= n * 0.02 &&
    thin <= Math.max(1, past.length * 0.01)
    ? n
    : 0;
}
const enough = (items: PlaceItem[], iv: string, ax: TimeAxis) =>
  items.every((i) => i.points.every((p) => !p.n || p.iv !== iv || ax.indexOf(p.t) + Math.min(0, p.n) >= 0));
