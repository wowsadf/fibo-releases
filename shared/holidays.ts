// 나라별 증권시장 휴장일. 규칙으로 계산할 수 있는 것만 다루고, 정부가 해마다 정하는 날은
// 확인한 해만 적는다. 봉이 있는 기간에는 실제 거래일이 우선이고, 이 규칙은 미래와 빈 과거에 쓴다.
// (tests/holidays.test.ts가 실제 거래일 15년치와 견준다)

export const ymd = (y: number, m: number, d: number) => Date.UTC(y, m - 1, d) / 864e5;
export const dow = (day: number) => (((day + 4) % 7) + 7) % 7; // 0=일
export const nth = (y: number, m: number, w: number, n: number) => {
  const f = ymd(y, m, 1);
  return f + ((w - dow(f) + 7) % 7) + (n - 1) * 7;
};
export const lastDow = (y: number, m: number, w: number) => {
  const l = ymd(y, m + 1, 1) - 1;
  return l - ((dow(l) - w + 7) % 7);
};
export const weekday = (d: number) => dow(d) !== 0 && dow(d) !== 6;

/** 부활절(서방 교회) */
export function easter(y: number): number {
  const a = y % 19,
    b = (y / 100) | 0,
    c = y % 100,
    d = b >> 2,
    e = b % 4,
    f = ((b + 8) / 25) | 0;
  const g = ((b - f + 1) / 3) | 0,
    h = (19 * a + b - d - g + 15) % 30,
    i = c >> 2,
    k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7,
    m = ((a + 11 * h + 22 * l) / 451) | 0;
  const n = h + l - 7 * m + 114;
  return ymd(y, (n / 31) | 0, (n % 31) + 1);
}

const lunarFmt = new Map<string, Intl.DateTimeFormat>();
/** 음력 [달, 날]. 윤달이면 달이 0. 한국은 dangi, 중국·홍콩·대만은 chinese */
export function lunar(day: number, cal: 'dangi' | 'chinese'): [number, number] {
  let f = lunarFmt.get(cal);
  if (!f) {
    f = new Intl.DateTimeFormat('en-u-ca-' + cal, { timeZone: 'UTC', month: 'numeric', day: 'numeric' });
    lunarFmt.set(cal, f);
  }
  let m = 0,
    d = 0;
  for (const p of f.formatToParts(day * 864e5)) {
    if (p.type === 'month') m = /bis/.test(p.value) ? 0 : parseInt(p.value);
    if (p.type === 'day') d = +p.value;
  }
  return [m, d];
}
const lunarCache = new Map<string, number>();
/** 그해의 음력 날짜 → 날짜 번호 */
export function lunarDay(y: number, lm: number, ld: number): number {
  const k = `${y}/${lm}/${ld}`;
  let r = lunarCache.get(k);
  if (r === undefined) {
    const from = ymd(y, 1, 20) + Math.floor((lm - 1) * 29.5) - 2;
    r = from;
    for (let d = from; d < from + 65; d++) {
      const [m, q] = lunar(d, 'chinese');
      if (m === lm && q === ld) {
        r = d;
        break;
      }
    }
    lunarCache.set(k, r);
  }
  return r;
}
/** 24절기 가운데 청명과 춘분·추분 (1980~2099 근사식) */
const term = (y: number, c: number) => Math.floor(c + 0.242194 * (y - 1980) - Math.floor((y - 1980) / 4));
const qingming = (y: number) => ymd(y, 4, Math.floor(((y % 100) * 0.2422 + 4.81) % 100) - Math.floor((y % 100) / 4));

type Rule = (y: number) => number[];
const days = (s: string) => s.split(' ').map((x) => Date.parse(x) / 864e5);
/** 주말이면 다음 평일로 미룬다. 성탄절처럼 이틀 연속이면 겹치지 않게 차례로 미룬다 */
const roll = (...ds: number[]) => {
  const out: number[] = [];
  for (let d of ds) {
    while (!weekday(d) || out.includes(d)) d++;
    out.push(d);
  }
  return out;
};
const xmas = (y: number) => [ymd(y, 12, 25), ymd(y, 12, 26)];
const eastern = (y: number) => [easter(y) - 2, easter(y) + 1];

const RULES: Record<string, Rule> = {
  gb: (y) => [
    ...roll(ymd(y, 1, 1)),
    ...eastern(y),
    y === 2020 ? ymd(y, 5, 8) : nth(y, 5, 1, 1),
    y === 2022 ? ymd(y, 6, 2) : y === 2012 ? ymd(y, 6, 4) : lastDow(y, 5, 1),
    lastDow(y, 8, 1),
    ...roll(...xmas(y)),
  ],
  eu: (y) => [ymd(y, 1, 1), ...eastern(y), ymd(y, 5, 1), ...xmas(y)],
  de: (y) => [
    ymd(y, 1, 1),
    ...eastern(y),
    ymd(y, 5, 1),
    ymd(y, 12, 24),
    ...xmas(y),
    ymd(y, 12, 31),
    ...(y <= 2021 && y >= 2015 ? [easter(y) + 50] : []),
    ...(y <= 2021 && y >= 2014 ? [ymd(y, 10, 3)] : []),
  ],
  it: (y) => [ymd(y, 1, 1), ...eastern(y), ymd(y, 5, 1), ymd(y, 8, 15), ymd(y, 12, 24), ...xmas(y), ymd(y, 12, 31)],
  ch: (y) => [
    ymd(y, 1, 1),
    ymd(y, 1, 2),
    ...eastern(y),
    ymd(y, 5, 1),
    easter(y) + 39,
    easter(y) + 50,
    ymd(y, 8, 1),
    ymd(y, 12, 24),
    ...xmas(y),
    ymd(y, 12, 31),
  ],
  se: (y) => [
    ymd(y, 1, 1),
    ymd(y, 1, 6),
    ...eastern(y),
    ymd(y, 5, 1),
    easter(y) + 39,
    ymd(y, 6, 6),
    midsummer(y),
    ymd(y, 12, 24),
    ...xmas(y),
    ymd(y, 12, 31),
  ],
  dk: (y) => [
    ymd(y, 1, 1),
    easter(y) - 3,
    ...eastern(y),
    ...(y <= 2023 ? [easter(y) + 26] : []),
    easter(y) + 39,
    easter(y) + 40,
    easter(y) + 50,
    ymd(y, 6, 5),
    ymd(y, 12, 24),
    ...xmas(y),
    ymd(y, 12, 31),
  ],
  fi: (y) => [
    ymd(y, 1, 1),
    ymd(y, 1, 6),
    ...eastern(y),
    ymd(y, 5, 1),
    easter(y) + 39,
    midsummer(y),
    ymd(y, 12, 6),
    ymd(y, 12, 24),
    ...xmas(y),
    ymd(y, 12, 31),
  ],
  no: (y) => [
    ymd(y, 1, 1),
    easter(y) - 3,
    ...eastern(y),
    ymd(y, 5, 1),
    ymd(y, 5, 17),
    easter(y) + 39,
    easter(y) + 50,
    ymd(y, 12, 24),
    ...xmas(y),
    ymd(y, 12, 31),
  ],
  ca: (y) => [
    ...roll(ymd(y, 1, 1)),
    nth(y, 2, 1, 3),
    easter(y) - 2,
    ymd(y, 5, 24) - ((dow(ymd(y, 5, 24)) + 6) % 7),
    ...roll(ymd(y, 7, 1)),
    nth(y, 8, 1, 1),
    nth(y, 9, 1, 1),
    nth(y, 10, 1, 2),
    ...roll(...xmas(y)),
  ],
  au: (y) => [
    ...roll(ymd(y, 1, 1)),
    ...roll(ymd(y, 1, 26)),
    ...eastern(y),
    ymd(y, 4, 25),
    nth(y, 6, 1, 2),
    ...roll(...xmas(y)),
  ],
  jp: japan,
  hk: (y) => {
    const ny = lunarDay(y, 1, 1),
      sun = (d: number) => (dow(d) === 0 ? d + 1 : d),
      e = easter(y),
      ching = qingming(y),
      base = new Set([
        sun(ymd(y, 1, 1)),
        ny,
        ny + 1,
        ny + 2,
        e - 2,
        e + 1,
        sun(ymd(y, 5, 1)),
        sun(lunarDay(y, 4, 8)),
        sun(lunarDay(y, 5, 5)),
        sun(ymd(y, 7, 1)),
        sun(lunarDay(y, 8, 16)),
        sun(ymd(y, 10, 1)),
        sun(lunarDay(y, 9, 9)),
        sun(ymd(y, 12, 25)),
      ]);
    if ([ny, ny + 1, ny + 2].some((d) => dow(d) === 0)) base.add(ny + 3);
    // 겹친 공휴일은 다음 평일로
    let c = sun(ching);
    while (base.has(c)) c++;
    base.add(c);
    let b = ymd(y, 12, 26);
    while (dow(b) === 0 || base.has(b)) b++;
    base.add(b);
    return [...base];
  },
  tw: (y) => {
    const ny = lunarDay(y, 1, 1),
      // 2025년까지 토요일은 앞 금요일, 일요일은 다음 월요일에 쉰다
      near = (d: number) => (dow(d) === 6 ? d - 1 : dow(d) === 0 ? d + 1 : d),
      out = [
        ymd(y, 1, 1),
        ny - 2,
        ny - 1,
        ny,
        ny + 1,
        ny + 2,
        near(ymd(y, 2, 28)),
        near(ymd(y, 4, 4)),
        near(qingming(y)),
        ymd(y, 5, 1),
        near(lunarDay(y, 5, 5)),
        near(lunarDay(y, 8, 15)),
        near(ymd(y, 10, 10)),
      ];
    if (y >= 2025) out.push(near(ymd(y, 10, 25)), near(ymd(y, 12, 25)));
    if (y >= 2026) out.push(near(ymd(y, 9, 28)));
    return out;
  },
  cn: (y) => {
    const ny = lunarDay(y, 1, 1),
      q = qingming(y),
      near = (d: number) => (dow(d) === 6 ? d + 2 : dow(d) === 0 ? d + 1 : d),
      out = [near(ymd(y, 1, 1)), near(q), near(lunarDay(y, 5, 5)), near(lunarDay(y, 8, 15))];
    for (let d = ny; d < ny + 7; d++) out.push(d);
    if (y >= 2024) out.push(ny - 1);
    for (let d = 1; d <= (y >= 2020 ? 5 : 1); d++) out.push(ymd(y, 5, d));
    for (let d = 1; d <= 7; d++) out.push(ymd(y, 10, d));
    return out;
  },
  sg: (y) => {
    const ny = lunarDay(y, 1, 1),
      sun = (d: number) => (dow(d) === 0 ? d + 1 : d);
    return [
      sun(ymd(y, 1, 1)),
      ny,
      ny + 1,
      ...(dow(ny) === 0 || dow(ny + 1) === 0 ? [ny + 2] : []),
      easter(y) - 2,
      sun(ymd(y, 5, 1)),
      sun(ymd(y, 8, 9)),
      sun(ymd(y, 12, 25)),
    ];
  },
  in: (y) => [ymd(y, 1, 26), easter(y) - 2, ymd(y, 4, 14), ymd(y, 5, 1), ymd(y, 8, 15), ymd(y, 10, 2), ymd(y, 12, 25)],
  br: (y) => [
    ymd(y, 1, 1),
    easter(y) - 48,
    easter(y) - 47,
    easter(y) - 2,
    ymd(y, 4, 21),
    ymd(y, 5, 1),
    easter(y) + 60,
    ymd(y, 9, 7),
    ymd(y, 10, 12),
    ymd(y, 11, 2),
    ymd(y, 11, 15),
    ...(y >= 2024 ? [ymd(y, 11, 20)] : []),
    ymd(y, 12, 24),
    ymd(y, 12, 25),
    ymd(y, 12, 31),
  ],
  // 규칙을 만들지 않은 나라: 새해 첫날만
  etc: (y) => [ymd(y, 1, 1)],
};
/** 규칙 밖의 휴장(국장·대관식·태풍 등)과, 규칙과 달리 연 날(!) */
const EXTRA: Record<string, number[]> = {
  gb: days('2011-04-29 2012-06-05 2022-06-03 2022-09-19 2023-05-08'),
  au: days('2022-09-22'),
  de: days('2017-10-31'),
  jp: days('2019-04-30 2019-05-01 2019-05-02 2019-10-22 2020-10-01'),
};
function midsummer(y: number) {
  let d = ymd(y, 6, 19);
  while (dow(d) !== 5) d++;
  return d;
}
function japan(y: number): number[] {
  const h = new Set<number>([
    ymd(y, 1, 1),
    nth(y, 1, 1, 2),
    ymd(y, 2, 11),
    ...(y >= 2020 ? [ymd(y, 2, 23)] : y <= 2018 ? [ymd(y, 12, 23)] : []),
    ymd(y, 3, term(y, 20.8431)),
    ymd(y, 4, 29),
    ymd(y, 5, 3),
    ymd(y, 5, 4),
    ymd(y, 5, 5),
    y === 2020 ? ymd(y, 7, 23) : y === 2021 ? ymd(y, 7, 22) : nth(y, 7, 1, 3),
    ...(y === 2020 ? [ymd(y, 8, 10)] : y === 2021 ? [ymd(y, 8, 8)] : y >= 2016 ? [ymd(y, 8, 11)] : []),
    nth(y, 9, 1, 3),
    ymd(y, 9, term(y, 23.2488)),
    y === 2020 ? ymd(y, 7, 24) : y === 2021 ? ymd(y, 7, 23) : nth(y, 10, 1, 2),
    ymd(y, 11, 3),
    ymd(y, 11, 23),
  ]);
  for (const d of [...h])
    if (dow(d) === 0) {
      let n = d + 1;
      while (h.has(n)) n++;
      h.add(n);
    }
  for (const d of [...h]) if (h.has(d + 2) && !h.has(d + 1) && dow(d + 1) !== 0) h.add(d + 1); // 공휴일 사이에 낀 날
  return [...h, ymd(y, 1, 2), ymd(y, 1, 3), ymd(y, 12, 31)];
}
const cache = new Map<string, Set<number>>();
/** 그 나라 증권시장이 쉬는 날인가 (주말 포함) */
export function isHoliday(rule: string, day: number): boolean {
  if (!weekday(day)) return true;
  const y = new Date(day * 864e5).getUTCFullYear(),
    k = rule + y;
  let s = cache.get(k);
  if (!s) {
    s = new Set([...(RULES[rule] ?? RULES.etc)(y), ...(EXTRA[rule] ?? [])]);
    cache.set(k, s);
  }
  return s.has(day);
}
