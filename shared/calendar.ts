// 거래 달력. 그림의 선은 "봉 번호" 기준 직선이므로, 데이터가 없는 과거와 미래의 봉 수를
// 정확히 세는 일이 그림 정확도의 뿌리다. 날짜는 모두 "거래일 번호"(1970-01-01 = 0)로 다룬다.

import { CLOSURES } from './closures.ts';
import { dow, easter, isHoliday, lastDow, lunar, nth, weekday, ymd } from './holidays.ts';
export { dow, ymd };

export const DAY = 86400;
/**
 * us·kr·코인(247) 말고도 환율(fx), 선물(fut와 품목별), 나라별 거래소가 있다.
 * 환율과 선물의 하루는 뉴욕 전날 저녁에 시작한다.
 */
export type CalId = keyof typeof SESSIONS | 'us' | 'kr' | '247' | 'kst';

export const monday = (day: number) => day - ((dow(day) + 6) % 7);
export const dateOf = (day: number) => {
  const d = new Date(day * 864e5);
  return { y: d.getUTCFullYear(), m: d.getUTCMonth() + 1, d: d.getUTCDate() };
};

// ── 시간대 ─────────────────────────────────────────────────────────────
const nyDst = new Map<number, [number, number]>();
function nyRange(y: number): [number, number] {
  let r = nyDst.get(y);
  if (!r) {
    const s = y >= 2007 ? nth(y, 3, 0, 2) : y >= 1987 ? nth(y, 4, 0, 1) : lastDow(y, 4, 0);
    const e = y >= 2007 ? nth(y, 11, 0, 1) : lastDow(y, 10, 0);
    r = [s * DAY + 7 * 3600, e * DAY + 6 * 3600];
    nyDst.set(y, r);
  }
  return r;
}
const fmtCache = new Map<string, Intl.DateTimeFormat>();
const offCache = new Map<string, Map<number, number>>();
/** UTC 초 시점의 시간대 오프셋(초) */
export function offsetAt(tz: string, t: number): number {
  if (tz === 'UTC') return 0;
  if (tz === 'Asia/Seoul') return 32400;
  if (tz === 'America/New_York') {
    const [s, e] = nyRange(new Date(t * 1000).getUTCFullYear());
    return t >= s && t < e ? -14400 : -18000;
  }
  // Intl은 한 번에 몇 마이크로초가 걸려 봉마다 부르기에 느리다. 서머타임은 정시에만 바뀌므로 한 시간 단위로 기억한다
  let m = offCache.get(tz);
  if (!m) offCache.set(tz, (m = new Map()));
  const day = Math.floor(t / DAY),
    d = m.get(-day - 1);
  if (d !== undefined) return d;
  const hour = Math.floor(t / 3600),
    h = m.get(hour);
  if (h !== undefined) return h;
  const a = readOffset(tz, day * DAY),
    z = readOffset(tz, (day + 1) * DAY - 1);
  if (a === z) {
    m.set(-day - 1, a);
    return a;
  }
  const r = readOffset(tz, hour * 3600);
  m.set(hour, r);
  return r;
}
function readOffset(tz: string, t: number): number {
  let f = fmtCache.get(tz);
  if (!f) {
    f = new Intl.DateTimeFormat('en-US', {
      timeZone: tz,
      hourCycle: 'h23',
      year: 'numeric',
      month: 'numeric',
      day: 'numeric',
      hour: 'numeric',
      minute: 'numeric',
    });
    fmtCache.set(tz, f);
  }
  const p: Record<string, number> = {};
  for (const x of f.formatToParts(t * 1000)) p[x.type] = +x.value;
  return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute) / 1000 - Math.floor(t / 60) * 60;
}
/** 거래소 현지 날짜+시각(초) → UTC 초 */
export function localToUtc(tz: string, day: number, sec: number): number {
  const g = day * DAY + sec;
  const o = offsetAt(tz, g - offsetAt(tz, g));
  return g - o;
}

// ── 미국(NYSE/Nasdaq) 휴장 규칙 ────────────────────────────────────────
// 규칙으로 계산할 수 없는 휴장 (테러, 허리케인, 국장 등)
const US_SPECIAL = new Set(
  [
    '1985-09-27',
    '1994-04-27',
    '2001-09-11',
    '2001-09-12',
    '2001-09-13',
    '2001-09-14',
    '2004-06-11',
    '2007-01-02',
    '2012-10-29',
    '2012-10-30',
    '2018-12-05',
    '2025-01-09',
  ].map((s) => Date.parse(s) / 864e5),
);
const usHol = new Map<number, { off: Set<number>; half: Set<number> }>();
function usYear(y: number) {
  let r = usHol.get(y);
  if (r) return r;
  const off = new Set<number>(),
    half = new Set<number>();
  const obs = (d: number) => (dow(d) === 6 ? d - 1 : dow(d) === 0 ? d + 1 : d);
  const ny = ymd(y, 1, 1);
  off.add(dow(ny) === 0 ? ny + 1 : ny); // 토요일 신정은 대체 휴장이 없다
  if (y >= 1998) off.add(nth(y, 1, 1, 3));
  off.add(nth(y, 2, 1, 3));
  off.add(easter(y) - 2);
  off.add(lastDow(y, 5, 1));
  if (y >= 2022) off.add(obs(ymd(y, 6, 19)));
  const j4 = ymd(y, 7, 4),
    x = ymd(y, 12, 25),
    tg = nth(y, 11, 4, 4);
  off.add(obs(j4));
  off.add(nth(y, 9, 1, 1));
  off.add(tg);
  off.add(obs(x));
  half.add(tg + 1);
  for (const d of [j4 - 1, x - 1]) if (dow(d) >= 1 && dow(d) <= 4 && !off.has(d)) half.add(d);
  r = { off, half };
  usHol.set(y, r);
  return r;
}

// ── 한국(KRX) 휴장 규칙: 음력 명절은 Intl의 단기력으로 계산한다 ─────────
const krHol = new Map<number, Set<number>>();
function krYear(y: number) {
  let s = krHol.get(y);
  if (s) return s;
  s = new Set<number>();
  const base: number[] = [];
  const subs: [number, string][] = [];
  const add = (d: number, sub: 'none' | 'sun' | 'both') => {
    base.push(d);
    subs.push([d, sub]);
  };
  const late = y >= 2023 ? 'both' : 'none'; // 성탄절·부처님오신날 대체공휴일은 2023년부터
  add(ymd(y, 1, 1), 'none');
  add(ymd(y, 3, 1), 'both');
  add(ymd(y, 5, 1), 'none');
  add(ymd(y, 5, 5), 'both');
  add(ymd(y, 6, 6), 'none');
  add(ymd(y, 8, 15), 'both');
  add(ymd(y, 10, 3), 'both');
  if (y < 1991 || y >= 2013) add(ymd(y, 10, 9), 'both'); // 한글날은 그 사이 공휴일이 아니었다
  add(ymd(y, 12, 25), late);
  if (y <= 2007 || y >= 2026) add(ymd(y, 7, 17), y >= 2026 ? 'both' : 'none'); // 제헌절
  if (y <= 2005) add(ymd(y, 4, 5), 'none'); // 식목일
  for (let d = ymd(y, 1, 15); d < ymd(y, 10, 20); d++) {
    const { m } = dateOf(d);
    if (m === 3 || m === 7 || m === 8) continue;
    const [lm, ld] = lunar(d, 'dangi');
    if (lm === 1 && ld === 1 && m <= 2) {
      add(d - 1, 'sun');
      add(d, 'sun');
      add(d + 1, 'sun');
    }
    if (lm === 4 && ld === 8 && m >= 4 && m <= 6) add(d, late);
    if (lm === 8 && ld === 15 && m >= 9) {
      add(d - 1, 'sun');
      add(d, 'sun');
      add(d + 1, 'sun');
    }
  }
  for (const d of base) s.add(d);
  const seen = new Set<number>();
  if (y >= 2021)
    for (const [d, k] of subs) {
      const w = dow(d),
        dup = seen.has(d); // 겹친 공휴일은 하루만 대체한다
      seen.add(d);
      if ((k !== 'none' && w === 0) || (k === 'both' && w === 6) || dup) {
        let n = d + 1;
        while (s.has(n) || dow(n) === 0 || dow(n) === 6) n++;
        s.add(n);
      }
    }
  let e = ymd(y, 12, 31); // 연말 폐장일
  while (dow(e) === 0 || dow(e) === 6) e--;
  s.add(e);
  krHol.set(y, s);
  return s;
}

export interface Segment {
  start: number;
  end: number;
}
export interface Calendar {
  id: CalId;
  tz: string;
  isOpen(day: number): boolean;
  /** 하루의 거래 구간(UTC 초). ext=true면 프리·애프터마켓 포함 */
  segments(day: number, ext: boolean): Segment[];
  /** 장중이지만 거래가 없어 봉이 생기지 않는 칸인가 (종가 단일가를 모으는 동안) */
  silent?(day: number, start: number, step: number): boolean;
  dayOf(t: number): number;
}

const H = 3600;
/** 실제로 쉬거나 연 날의 목록을 규칙 위에 덮는다 */
const known = (id: string, rule: (d: number) => boolean) => {
  const [shut, open] = (CLOSURES[id] ?? ['', '']).map(
    (s) =>
      new Set(
        s
          .split(' ')
          .filter(Boolean)
          .flatMap((y) =>
            y
              .slice(5)
              .split('.')
              .map((m) => ymd(+y.slice(0, 4), +m.slice(0, 2), +m.slice(2))),
          ),
      ),
  );
  return shut.size || open.size ? (d: number) => open.has(d) || (!shut.has(d) && rule(d)) : rule;
};
function make(
  id: CalId,
  tz: string,
  isOpen: (d: number) => boolean,
  segs: (d: number, ext: boolean) => [number, number][],
  /** 하루가 전날 저녁에 시작하면 그만큼(초) */
  early = 0,
): Calendar {
  const cache = new Map<number, Segment[]>();
  return {
    id,
    tz,
    isOpen,
    dayOf: (t) => Math.floor((t + offsetAt(tz, t) + early) / DAY),
    segments(day, ext) {
      const k = day * 2 + (ext ? 1 : 0);
      let r = cache.get(k);
      if (!r) {
        r = segs(day, ext).map(([a, b]) => ({ start: localToUtc(tz, day, a), end: localToUtc(tz, day, b) }));
        if (cache.size > 20000) cache.clear();
        cache.set(k, r);
      }
      return r;
    },
  };
}
/** 정규장을 30분 늘린 날. 그 전에는 15시에 닫았다 */
const KR_LONG = ymd(2016, 8, 1),
  JP_LONG = ymd(2024, 11, 5);
const krOpen = known('kr', (d) => weekday(d) && !krYear(dateOf(d).y).has(d));
const krFirsts = new Map<number, number>();
function krFirst(y: number): number {
  let d = krFirsts.get(y);
  if (d === undefined) {
    d = ymd(y, 1, 1);
    while (!krOpen(d)) d++;
    krFirsts.set(y, d);
  }
  return d;
}
/** 대학수학능력시험 날. 해마다 정부가 정하므로 규칙으로 계산하지 않는다 (2024~2026은 실제 봉으로 확인) */
const KR_EXAM = new Set(
  [
    '2014-11-13',
    '2015-11-12',
    '2016-11-17',
    '2017-11-23',
    '2018-11-15',
    '2019-11-14',
    '2020-12-03',
    '2021-11-18',
    '2022-11-17',
    '2023-11-16',
    '2024-11-14',
    '2025-11-13',
    '2026-11-19',
  ].map((s) => Date.parse(s) / 864e5),
);
export const isUsHalf = (d: number) => usYear(dateOf(d).y).half.has(d);
/** 한국 주식의 시간외 거래(15:40~20:00)가 시작된 날 */
const KR_LATE = ymd(2026, 9, 14);
/** 나라별 거래소: 시간대, 휴장일 규칙, 여는 시각과 닫는 시각(시). 음수는 전날 저녁이다 */
const NY = 'America/New_York',
  SESSIONS = {
    // 하루에 값 하나만 있는 자료(금리·경제지표)
    data: ['UTC', '', 0, 24],
    // 환율: 뉴욕 17시에 하루가 바뀐다
    fx: [NY, '', -7, 17],
    // 선물: 뉴욕 18시부터 다음 날 17시. 쉬는 날은 미국 증시와 같다 (실제 일봉으로 확인)
    fut: [NY, 'us', -6, 17],
    grain: [NY, 'us', -4, 14.5],
    meat: [NY, 'us', 9, 14.5],
    coffee: [NY, 'us', 4, 13.5],
    sugar: [NY, 'us', 3, 13],
    cotton: [NY, 'us', -3, 14.5],
    juice: [NY, 'us', 8, 14],
    lumber: [NY, 'us', 10, 16.5],
    vix: ['America/Chicago', 'us', 2, 15.25],
    yield: ['America/Chicago', 'us', 7 + 1 / 3, 14],
    jp: ['Asia/Tokyo', 'jp', 9, 15.5],
    hk: ['Asia/Hong_Kong', 'hk', 9.5, 16],
    cn: ['Asia/Shanghai', 'cn', 9.5, 15],
    tw: ['Asia/Taipei', 'tw', 9, 13.5],
    in: ['Asia/Kolkata', 'in', 9.25, 15.5],
    sg: ['Asia/Singapore', 'sg', 9, 17],
    au: ['Australia/Sydney', 'au', 10, 16.25],
    ca: ['America/Toronto', 'ca', 9.5, 16],
    br: ['America/Sao_Paulo', 'br', 10, 17],
    gb: ['Europe/London', 'gb', 8, 16.5],
    ie: ['Europe/Dublin', 'eu', 8, 16.5],
    pt: ['Europe/Lisbon', 'eu', 8, 16.5],
    eu: ['Europe/Paris', 'eu', 9, 17.5],
    de: ['Europe/Berlin', 'de', 9, 17.5],
    it: ['Europe/Rome', 'it', 9, 17.5],
    ch: ['Europe/Zurich', 'ch', 9, 17.5],
    se: ['Europe/Stockholm', 'se', 9, 17.5],
    dk: ['Europe/Copenhagen', 'dk', 9, 17],
    fi: ['Europe/Helsinki', 'fi', 10, 18.5],
    no: ['Europe/Oslo', 'no', 9, 16.5],
    at: ['Europe/Vienna', 'eu', 9, 17.5],
    // 아래 나라는 휴장일 규칙이 없어, 미래의 휴장일을 세지 못한다
    pl: ['Europe/Warsaw', 'etc', 9, 17],
    gr: ['Europe/Athens', 'etc', 10.25, 17.25],
    tr: ['Europe/Istanbul', 'etc', 9.5, 18.5],
    il: ['Asia/Jerusalem', 'etc', 9 + 5 / 6, 17.5],
    za: ['Africa/Johannesburg', 'etc', 9, 17],
    ar: ['America/Argentina/Buenos_Aires', 'etc', 11, 17],
    cz: ['Europe/Prague', 'etc', 9, 16.5],
    hu: ['Europe/Budapest', 'etc', 9, 17],
    mx: ['America/Mexico_City', 'etc', 8.5, 15],
    id: ['Asia/Jakarta', 'etc', 9, 16.25],
    my: ['Asia/Kuala_Lumpur', 'etc', 9, 17],
    th: ['Asia/Bangkok', 'etc', 10, 16.5],
    vn: ['Asia/Ho_Chi_Minh', 'etc', 9, 15],
    nz: ['Pacific/Auckland', 'etc', 10, 17],
  } satisfies Record<string, [tz: string, rule: string, open: number, close: number]>;
const usOff = (d: number) => usYear(dateOf(d).y).off.has(d);
export const calendars = {
  us: make(
    'us',
    NY,
    (d) => weekday(d) && !usOff(d) && !US_SPECIAL.has(d),
    (d, ext) => {
      const c = isUsHalf(d) ? 13 * H : 16 * H;
      const reg: [number, number] = [9.5 * H, c];
      return ext ? [[4 * H, 9.5 * H], reg, [c, isUsHalf(d) ? 17 * H : 20 * H]] : [reg];
    },
  ),
  kr: make('kr', 'Asia/Seoul', krOpen, (d, ext) => {
    // 새해 첫 거래일은 10시에 열고, 수능일은 한 시간씩 늦춰 10시부터 16시 30분까지 연다
    const reg: [number, number] = KR_EXAM.has(d)
      ? [10 * H, 16.5 * H]
      : d === krFirst(dateOf(d).y)
        ? [10 * H, (d < KR_LONG ? 15 : 15.5) * H]
        : [9 * H, (d < KR_LONG ? 15 : 15.5) * H];
    return ext && d >= KR_LATE ? [reg, [reg[1], 20 * H]] : [reg];
  }),
  '247': make(
    '247',
    'UTC',
    () => true,
    () => [[0, DAY]],
  ),
  // 빗썸의 하루는 한국 시각 0시에 시작한다
  kst: make(
    'kst',
    'Asia/Seoul',
    () => true,
    () => [[0, DAY]],
  ),
  ...Object.fromEntries(
    Object.entries(SESSIONS).map(([id, [tz, rule, a, z]]) => [
      id,
      make(
        id as CalId,
        tz as string,
        rule === 'us'
          ? (d) => weekday(d) && !usOff(d)
          : known(id, rule ? (d) => !isHoliday(rule as string, d) : weekday),
        id === 'jp'
          ? (d) => [[9 * H, (d < JP_LONG ? 15 : 15.5) * H]]
          : () => [[Math.round(+a * 3600), Math.round(+z * 3600)]],
        Math.max(0, -a * H),
      ),
    ]),
  ),
} as Record<CalId, Calendar>;

/** 시장 상태. 화면에 "장중/프리마켓/애프터마켓/휴장"을 정직하게 보여 주는 데 쓴다. */
export function sessionState(cal: Calendar, t: number): 'open' | 'pre' | 'post' | 'closed' {
  const d = cal.dayOf(t);
  if (!cal.isOpen(d)) return 'closed';
  const [reg] = cal.segments(d, false);
  if (t >= reg.start && t < reg.end) return 'open';
  for (const s of cal.segments(d, true)) if (t >= s.start && t < s.end) return t < reg.start ? 'pre' : 'post';
  return 'closed';
}

/**
 * TradingView가 봉을 자르는 달력. 한국·일본 주식의 분봉을 셀 때만 쓴다.
 *
 * - 일본의 세션은 0900-1130,1230-1530이고, 쉼표로 나뉜 세션은 봉을 새로 센다. 1시간봉이 12:30, 13:30, 14:30에 열린다.
 *   (우리 차트의 일본 1시간봉은 공급원을 따라 정각에 연다)
 * - 마감 뒤의 종가 체결은 마지막 봉에 들어간다. 단일가를 모으는 동안(한국 10분, 일본은 2024-11-05부터 5분)에는 봉이 없다.
 * 이렇게 센 하루의 1분봉은 한국 381개, 일본 326개로 실제로 받은 봉 수와 같다.
 */
const tvKr: Calendar = {
    ...calendars.kr,
    silent: (day, start, step) => auction(calendars.kr.segments(day, false).at(-1)!.end, 600, start, step),
  },
  tvJp: Calendar = {
    ...make(
      'jp' as CalId,
      'Asia/Tokyo',
      (d) => calendars.jp.isOpen(d),
      (d) => [
        [9 * H, 11.5 * H],
        [12.5 * H, (d < JP_LONG ? 15 : 15.5) * H],
      ],
    ),
    silent: (day, start, step) => day >= JP_LONG && auction(calendars.jp.segments(day, false)[0].end, 300, start, step),
  };
/** 마지막 칸에는 종가가 찍히므로 비지 않는다 */
const auction = (end: number, len: number, start: number, step: number) => start >= end - len && start + step < end;
export const tvCalendar = (id: CalId): Calendar => (id === 'kr' ? tvKr : id === 'jp' ? tvJp : calendars[id]);
/** 지금과 같은 시간표로 거래하기 시작한 날. 한국은 그 전에 점심시간이, 일본은 반나절만 여는 날이 있었다 */
export const TV_SINCE: Partial<Record<CalId, number>> = { kr: ymd(2000, 5, 22), jp: ymd(2011, 11, 21) };
