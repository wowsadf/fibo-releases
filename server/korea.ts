import { aggregate, emptyBars, mergeBars, parseInterval, sanitize, type Bars } from '../shared/bars.ts';
import { calendars, ymd } from '../shared/calendar.ts';
import { BASE_SEC, type Base } from './base.ts';
import { src } from './net.ts';

const cal = calendars.kr,
  N = 'https://api.stock.naver.com/chart/domestic/';
/** 한국거래소의 시간외 거래(20시까지)가 시작된 날. 이날부터 네이버 일봉의 고가·저가·종가에는 시간외 가격이 섞인다 */
const LATE = ymd(2026, 9, 14);
const dayNo = (s: string) => ymd(+s.slice(0, 4), +s.slice(4, 6), +s.slice(6, 8));
const stamp = (t: number) => new Date((t + 32400) * 1000).toISOString().replace(/\D/g, '').slice(0, 12);
const num = (x: unknown) => +String(x).replace(/,/g, '');
type Day = { day: number; o: number; h: number; l: number; c: number; v: number };

/** 네이버 일봉. 거래정지로 시가가 없는 날은 뺀다 */
async function naverDays(path: string, from: number, hot: boolean): Promise<Day[]> {
  const j = await src.naver.json(
    `${N.replace('domestic/', '')}${path}/day?startDateTime=${from ? stamp(from).slice(0, 8) : '19900101'}0000&endDateTime=${stamp(Date.now() / 1000 + 86400)}`,
    { hot, timeout: 20000 },
  );
  const index = path.includes('index/');
  return (Array.isArray(j) ? j : [])
    .map((r: any) => ({
      day: dayNo(String(r.localDate)),
      o: r.openPrice,
      h: r.highPrice,
      l: r.lowPrice,
      c: r.closePrice,
      v: r.accumulatedTradingVolume ?? 0,
    }))
    .filter((d) => d.o > 0 && d.c > 0 && (index || d.v > 0)); // 거래정지 중에는 전 값이 거래량 0으로 들어 있다
}
const toBars = (L: Day[], c = cal): Bars =>
  sanitize({
    t: L.map((d) => c.segments(d.day, false)[0].start),
    o: L.map((d) => d.o),
    h: L.map((d) => d.h),
    l: L.map((d) => d.l),
    c: L.map((d) => d.c),
    v: L.map((d) => d.v),
  }).bars;

/** 시간외 거래가 섞이지 않은 공식 종가. 다음 날의 "전일 대비"로 되짚는다 */
async function officialCloses(code: string, hot: boolean): Promise<Map<number, number>> {
  const j = await src.naver.json(`https://m.stock.naver.com/api/stock/${code}/price?pageSize=60&page=1`, { hot }),
    out = new Map<number, number>();
  const L = Array.isArray(j) ? j : [];
  for (let i = 0; i + 1 < L.length; i++) {
    const down = ['4', '5'].includes(L[i].compareToPreviousPrice?.code),
      ch = Math.abs(num(L[i].compareToPreviousClosePrice));
    out.set(dayNo(L[i + 1].localTradedAt.replace(/-/g, '')), num(L[i].closePrice) - (down ? -ch : ch));
  }
  return out;
}

/** 다섯 값 가운데 하나라도 다르면 틀린 봉으로 본다. 호가 단위의 반올림은 봐준다 */
const differs = (a: number, b: number, index: boolean) => Math.abs(a - b) > (index ? a * 5e-4 : a * 4e-3 + 1);
const median = (a: number[]) => [...a].sort((x, y) => x - y)[a.length >> 1];
const pick = (b: Bars, keep: (i: number) => boolean): Bars => {
  const out = emptyBars();
  for (const k of ['k', 't', 'o', 'h', 'l', 'c', 'v'] as const) out[k] = b[k].filter((_, i) => keep(i));
  return out;
};
/**
 * 전날 종가를 시고저종에 그대로 복사한 봉. 쉬는 날이거나, 공급원이 그날 자료를 놓친 것이다.
 * 거래가 한 번도 없던 날이라도 거래소는 봉을 만들지 않으므로 빼는 것이 맞다.
 */
export const copied = (b: Bars, i: number) =>
  i > 0 && !(b.v[i] > 0) && b.o[i] === b.h[i] && b.h[i] === b.l[i] && b.l[i] === b.c[i] && b.c[i] === b.c[i - 1];

/**
 * 네이버의 일봉으로 Yahoo 일봉을 바로잡는다. 두 곳은 수정주가를 만드는 방식이 달라,
 * 앞뒤 21일의 비율 가운데 값에 맞춘 뒤 견준다. 하루 이틀 틀린 값은 비율에 영향을 주지 못한다.
 * - 복사한 봉과 가짜 휴장일 봉은 빼고, 빠진 날은 채운다.
 * - trust면 두 값이 다른 날도 네이버 값으로 바꾼다 (한국 시장은 네이버가 거래소 값을 그대로 준다).
 */
export function mend(
  y: Bars,
  L: Day[],
  o: {
    cal: typeof cal;
    since: number;
    index?: boolean;
    trust?: boolean;
    /** 이날부터는 네이버의 고가·저가·종가에 시간외 가격이 섞여 있다 */
    late?: number;
    official?: Map<number, number>;
    /** 이날부터(오늘)는 아직 끝나지 않았으므로 건드리지 않는다 */
    live: number;
  },
): { bars: Bars; fixed: number[] } {
  const { cal: C, index = false, late = Infinity, official } = o,
    // 놓친 날이 이어지면 둘째 날부터는 "복사의 복사"다. 원본에서 앞 봉과 견주므로 모두 걸린다
    b = pick(y, (i) => C.dayOf(y.t[i]) >= o.live || !copied(y, i)),
    day = b.t.map((t) => C.dayOf(t)),
    have = new Map(day.map((d, i) => [d, i])),
    by = new Map(L.map((d) => [d.day, d])),
    first = L[0]?.day ?? Infinity,
    last = Math.min(L.at(-1)?.day ?? 0, o.live - 1),
    from = o.since ? C.dayOf(o.since) : 0;
  if (!L.length) return { bars: b, fixed: [] };
  // 비율은 시간외 거래의 영향을 받지 않는 시가로 잰다
  const both = L.filter((d) => have.has(d.day) && d.day < o.live).map((d) => ({
      day: d.day,
      r: b.o[have.get(d.day)!] / d.o,
    })),
    at = (j: number) => {
      const r = median(both.slice(Math.max(0, j - 10), j + 11).map((x) => x.r));
      return Math.abs(r - 1) > 0.002 ? r : 1;
    },
    put: Day[] = [],
    bad = new Set<number>(),
    fixed: number[] = [];
  let j = 0;
  for (const d of L) {
    if (d.day >= o.live || d.day < from) continue;
    while (j + 1 < both.length && Math.abs(both[j + 1].day - d.day) <= Math.abs(both[j].day - d.day)) j++;
    const i = have.get(d.day),
      isLate = d.day >= late,
      close = isLate ? official?.get(d.day) : d.c;
    if (i !== undefined && !o.trust) continue;
    const r = both.length ? at(j) : 1;
    if (i !== undefined) {
      const same = isLate
        ? !differs(b.o[i], d.o * r, index) && (close === undefined || !differs(b.c[i], close * r, index))
        : (['o', 'h', 'l', 'c'] as const).every((k) => !differs(b[k][i], d[k] * r, index));
      if (same) {
        // 가격은 맞고 거래량만 터무니없이 적은 날이 있다 (2026-06-10 삼성전자: 1,191주, 거래소 값은 2,705만 주)
        if (!index && b.v[i] < (d.v / r) * 0.5) b.v[i] = d.v / r;
        continue;
      }
      bad.add(i);
      fixed.push(b.t[i]);
    }
    const c = close ?? d.c;
    put.push({ ...d, o: d.o * r, h: Math.max(d.h, c) * r, l: Math.min(d.l, c) * r, c: c * r, v: d.v / r });
  }
  const known = pick(b, (i) => {
    const d = day[i];
    // 네이버에 없는 날은 휴장일이다. 거래량이 있고 달력으로도 여는 날이면 남긴다
    return !bad.has(i) && !(o.trust && d >= first && d <= last && !by.has(d) && !(b.v[i] > 0 && C.isOpen(d)));
  });
  return { bars: put.length ? mergeBars(known, toBars(put, C)) : known, fixed };
}

/**
 * 한국 주식·지수의 일봉. Yahoo에는 휴장일의 가짜 봉, 빠진 거래일, 하루가 통째로 전날 종가인 날(종목마다 20~30일),
 * 종가가 단일가 체결 전 가격인 날이 섞여 있다. 네이버의 거래소 값으로 바로잡고 Yahoo보다 오래된 과거도 채운다.
 */
export async function koreanDays(
  path: string,
  y: Bars,
  since: number,
  hot: boolean,
): Promise<{ bars: Bars; fixed: number[] }> {
  const index = path.startsWith('index/'),
    N = await naverDays(`domestic/${path}`, since ? since - 45 * 86400 : 0, hot);
  if (!N.length) return { bars: y, fixed: [] };
  // 1990년 초에는 액면가가 다른 값이 그대로 남아 있다. 하한가로 설명할 수 없는 틈 앞은 버린다
  let first = 0;
  for (let i = 1; i < N.length; i++) if (N[i].c / N[i - 1].c < 0.2 || N[i].c / N[i - 1].c > 5) first = i;
  const L = first < N.length / 4 ? N.slice(first) : N,
    now = Date.now() / 1000,
    d = cal.dayOf(now),
    live = cal.isOpen(d) && now < cal.segments(d, false)[0].end + 3600 ? d : d + 1,
    late = index ? Infinity : LATE;
  return mend(y, L, {
    cal,
    since,
    index,
    trust: true,
    late,
    live,
    official: index ? undefined : await officialCloses(path.slice(5), hot).catch(() => new Map()),
  });
}

/** 네이버가 일봉을 주는 해외 주식: 도쿄·홍콩·상하이·선전. Yahoo가 놓친 날만 채운다 */
export async function worldDays(sym: string, id: keyof typeof calendars, y: Bars, since: number, hot: boolean) {
  const c = calendars[id],
    d = c.dayOf(Date.now() / 1000),
    o = { cal: c, since, live: d },
    lost = y.t.some((t, i) => c.dayOf(t) < d && c.isOpen(c.dayOf(t)) && copied(y, i));
  if (!lost || !/\.(T|HK|SS|SZ)$/.test(sym)) return mend(y, [], o);
  const L = await naverDays(`foreign/item/${sym}`, since ? since - 45 * 86400 : 0, hot).catch(() => []);
  return mend(
    y,
    L.filter((x) => x.l > 0 && x.h >= Math.max(x.o, x.c) && x.l <= Math.min(x.o, x.c) && x.v > 0),
    o,
  );
}

/** 네이버가 일봉을 주는 지수 (코스피 200, 토픽스, CSI 300 …) */
export async function naverIndex(code: string, calId: keyof typeof calendars, since: number, hot: boolean) {
  const path = code.startsWith('.') ? `foreign/index/${code}` : `domestic/index/${code}`;
  return toBars(await naverDays(path, since, hot), calendars[calId]);
}

/** 한국 주식·지수의 최근 분봉 (지연 없음, 약 6거래일). 정규장만 돌려준다 */
export async function koreanMinutes(path: string, base: Base, since: number, hot: boolean): Promise<Bars> {
  const now = Math.floor(Date.now() / 1000),
    from = Math.max(Math.floor((since + 32400) / 86400) * 86400 - 32400, now - 14 * 86400 - ((now + 32400) % 86400)); // 하루의 처음부터 받아야 봉이 잘리지 않는다. 공급원은 약 6거래일까지만 준다
  const j = await src.naver.json(`${N}${path}/minute?startDateTime=${stamp(from)}&endDateTime=${stamp(now)}`, { hot });
  const b = { t: [], o: [], h: [], l: [], c: [], v: [] } as Record<'t' | 'o' | 'h' | 'l' | 'c' | 'v', number[]>;
  for (const r of Array.isArray(j) ? j : []) {
    const s = String(r.localDateTime),
      t = Date.UTC(+s.slice(0, 4), +s.slice(4, 6) - 1, +s.slice(6, 8), +s.slice(8, 10), +s.slice(10, 12)) / 1e3 - 32400,
      [g] = cal.segments(cal.dayOf(t), false),
      v = Math.max(0, r.accumulatedTradingVolume ?? 0);
    // 15시 30분의 종가 단일가 체결은 마지막 봉에 넣는다. 그래야 마지막 봉의 종가가 그날의 종가와 같다
    if (t >= g.end && t < g.end + 600) {
      const i = b.t.length - 1,
        at = g.end - 60;
      if (i >= 0 && b.t[i] === at) {
        b.h[i] = Math.max(b.h[i], r.currentPrice);
        b.l[i] = Math.min(b.l[i], r.currentPrice);
        b.c[i] = r.currentPrice;
        b.v[i] += v;
        continue;
      }
      if (i >= 0 && b.t[i] >= g.start) {
        b.t.push(at);
        for (const k of ['o', 'h', 'l', 'c'] as const) b[k].push(r.currentPrice);
        b.v.push(v);
      }
      continue;
    }
    if (t < g.start || t >= g.end) continue;
    b.t.push(t);
    b.o.push(r.openPrice);
    b.h.push(r.highPrice);
    b.l.push(r.lowPrice);
    b.c.push(r.currentPrice);
    b.v.push(v);
  }
  return aggregate(sanitize(b).bars, parseInterval(String(BASE_SEC[base] / 60)), cal, false);
}

/**
 * Yahoo의 한국 분봉에는 장의 마지막 봉(1시간·30분봉의 15시, 종가 단일가 포함)이 거의 매일 없다.
 * 하나만 비었을 때는 그날의 공식 일봉과 나머지 봉으로 계산할 수 있다.
 * 종가는 그날 종가 그대로이고, 고가·저가는 하루의 고저가가 다른 봉에 없을 때 이 봉의 것이며,
 * 거래량은 하루에서 나머지를 뺀 값이다. 시가만 직전 봉의 종가로 어림한다.
 */
export function closingBars(b: Bars, base: Base, daily: Bars): Bars {
  const out = emptyBars(),
    step = BASE_SEC[base];
  if (step < 1800 || !b.t.length) return out;
  const D = new Map(daily.t.map((t, i) => [cal.dayOf(t), i])),
    by = new Map<number, number[]>();
  b.t.forEach((t, i) => {
    const d = cal.dayOf(t),
      x = by.get(d);
    if (x) x.push(i);
    else by.set(d, [i]);
  });
  for (const [d, I] of by) {
    const [g] = cal.segments(d, false),
      slot = g.start + Math.floor((g.end - 1 - g.start) / step) * step,
      z = I.at(-1)!,
      k = D.get(d);
    if (k === undefined || b.t[z] >= slot || b.t[z] < slot - 2 * step || Date.now() / 1000 < g.end + 3600) continue;
    const o = b.c[z],
      c = daily.c[k],
      hi = Math.max(...I.map((i) => b.h[i])),
      lo = Math.min(...I.map((i) => b.l[i]));
    // 두 자료의 수정주가 기준이 다르면 계산하지 않는다
    if (!(c / o > 0.7 && c / o < 1.43) || daily.h[k] < hi * 0.97 || daily.l[k] > lo * 1.03) continue;
    out.k.push(slot);
    out.t.push(slot);
    out.o.push(o);
    out.h.push(Math.max(o, c, daily.h[k] > hi ? daily.h[k] : 0));
    out.l.push(Math.min(o, c, daily.l[k] < lo ? daily.l[k] : Infinity));
    out.c.push(c);
    out.v.push(Math.max(0, daily.v[k] - I.reduce((s, i) => s + b.v[i], 0)));
  }
  return out;
}
