import { test } from 'node:test';
import assert from 'node:assert/strict';
import { emptyBars, sanitize, type Bars } from '../shared/bars.ts';
import { calendars, ymd } from '../shared/calendar.ts';
import { BUNDLES } from '../shared/instruments.ts';
import { SPECIAL, calOf, canonical, hasExt, hasQuotes, insteadOf, isCrypto, legsOf } from '../shared/symbols.ts';
import { parseYahoo } from '../shared/yahoo.ts';
import { splitPair } from '../server/crypto.ts';
import { closingBars, copied, mend } from '../server/korea.ts';

const kr = calendars.kr,
  at = (d: number, c = kr) => c.segments(d, false)[0].start,
  utc = (t: number) => new Date(t * 1000).toISOString().slice(0, 16);
type Row = [day: number, o: number, h: number, l: number, c: number, v: number];
const bars = (R: Row[], c = kr): Bars =>
  sanitize({
    t: R.map((r) => at(r[0], c)),
    o: R.map((r) => r[1]),
    h: R.map((r) => r[2]),
    l: R.map((r) => r[3]),
    c: R.map((r) => r[4]),
    v: R.map((r) => r[5]),
  }).bars;
const days = (R: Row[]) => R.map(([day, o, h, l, c, v]) => ({ day, o, h, l, c, v }));
const open = (from: number, n: number) => {
  const out: number[] = [];
  for (let d = from; out.length < n; d++) if (kr.isOpen(d)) out.push(d);
  return out;
};
const D = open(ymd(2020, 2, 24), 25),
  truth: Row[] = D.map((d, i) => [d, 1000 + i * 10, 1030 + i * 10, 980 + i * 10, 1015 + i * 10, 5000 + i]),
  opt = { cal: kr, since: 0, live: Infinity };

test('하루가 전날 종가로 복사된 봉은 진짜 값으로 바뀌고, 이어진 복사도 모두 걸린다', () => {
  const y = truth.map((r) => [...r] as Row);
  for (const i of [10, 11]) y[i] = [D[i], y[9][4], y[9][4], y[9][4], y[9][4], 0];
  assert.ok(copied(bars(y), 10) && copied(bars(y), 11) && !copied(bars(y), 12));
  const r = mend(bars(y), days(truth), { ...opt, trust: true });
  assert.deepEqual(r.bars, bars(truth));
});
test('종가만 틀린 날도 거래소 값으로 바꾸고, 바꾼 날을 남긴다', () => {
  const y = truth.map((r) => [...r] as Row);
  y[7][4] = 990;
  const r = mend(bars(y), days(truth), { ...opt, trust: true });
  assert.deepEqual(r.bars.c, bars(truth).c);
  assert.deepEqual(r.fixed, [at(D[7])]);
});
test('수정주가 기준이 다르면 비율에 맞춰 채운다', () => {
  // 권리락으로 13번째 날 앞은 네이버 값이 0.8배
  const n = truth.map(([d, o, h, l, c, v], i) => {
    const r = i < 13 ? 0.8 : 1;
    return [d, o * r, h * r, l * r, c * r, v] as Row;
  });
  const y = truth.filter((_, i) => i !== 5 && i !== 20),
    r = mend(bars(y), days(n), { ...opt, trust: true }).bars;
  assert.equal(r.t.length, 25);
  for (const i of [5, 12, 13, 20]) assert.ok(Math.abs(r.c[i] - truth[i][4]) < 1e-6, `${i}: ${r.c[i]}`);
});
test('휴장일의 가짜 봉은 빼고, 끝나지 않은 오늘은 건드리지 않는다', () => {
  const hol = ymd(2020, 3, 1); // 삼일절(일요일)
  const y = bars(truth);
  const fake = bars(
    [...truth.slice(0, 5), [hol, 7, 7, 7, 7, 0], ...truth.slice(5)].sort((a, b) => a[0] - b[0]) as Row[],
  );
  assert.deepEqual(mend(fake, days(truth), { ...opt, trust: true }).bars, y);
  const live = truth.map((r) => [...r] as Row);
  live[24][4] = 1111;
  live[24][2] = 1300;
  assert.equal(mend(bars(live), days(truth), { ...opt, trust: true, live: D[24] }).bars.c[24], 1111);
});
test('시간외 거래가 섞인 날의 네이버 종가는 쓰지 않는다', () => {
  const n = truth.map((r) => [...r] as Row);
  n[24][4] = 1300; // 시간외 가격
  const late = D[24],
    r = mend(bars(truth), days(n), { ...opt, trust: true, late, official: new Map() });
  assert.equal(r.bars.c[24], truth[24][4]);
  const wrong = truth.map((x) => [...x] as Row);
  wrong[24][4] = 1100;
  const s = mend(bars(wrong), days(n), { ...opt, trust: true, late, official: new Map([[D[24], truth[24][4]]]) });
  assert.equal(s.bars.c[24], truth[24][4]);
});
test('믿을 근거가 약한 해외 자료로는 빠진 날만 채운다', () => {
  const y = truth.map((r) => [...r] as Row);
  y[3][4] = 990;
  y[9] = [D[9], y[8][4], y[8][4], y[8][4], y[8][4], 0];
  const r = mend(bars(y), days(truth), opt).bars;
  assert.equal(r.c[3], 990);
  assert.equal(r.c[9], truth[9][4]);
});

test('한국 1시간봉의 15시 봉은 그날의 공식 종가로 끝나고, 진짜 봉이 있으면 만들지 않는다', () => {
  const d = D[3],
    t0 = at(d),
    b: Bars = { ...emptyBars() };
  for (let i = 0; i < 6; i++) {
    b.k.push(t0 + i * 3600);
    b.t.push(t0 + i * 3600);
    b.o.push(100 + i);
    b.h.push(102 + i);
    b.l.push(99 + i);
    b.c.push(101 + i);
    b.v.push(10);
  }
  const daily = bars([[d, 100, 120, 99, 110, 100]]),
    r = closingBars(b, '60m', daily);
  assert.equal(utc(r.t[0]).slice(11), '06:00'); // 15시(한국)
  assert.deepEqual([r.o[0], r.h[0], r.l[0], r.c[0], r.v[0]], [106, 120, 106, 110, 40]);
  for (const k of ['k', 't', 'o', 'h', 'l', 'c', 'v'] as const) b[k].push(k === 'k' || k === 't' ? t0 + 6 * 3600 : 110);
  assert.equal(closingBars(b, '60m', daily).t.length, 0);
});

test('임시 휴장일: 선거일, 임시 공휴일, 홍콩 태풍, 그리고 공휴일이 아니던 한글날', () => {
  for (const [y, m, d] of [
    [2024, 10, 1],
    [2025, 1, 27],
    [2025, 6, 3],
    [2020, 8, 17],
    [2005, 4, 5],
  ])
    // prettier-ignore
    assert.ok(!kr.isOpen(ymd(y, m, d)), `${y}-${m}-${d}`);
  assert.ok(kr.isOpen(ymd(2008, 10, 9)) && !kr.isOpen(ymd(2013, 10, 9)));
  assert.ok(!calendars.hk.isOpen(ymd(2023, 9, 1)) && calendars.hk.isOpen(ymd(2023, 9, 4)));
  assert.ok(calendars.in.isOpen(ymd(2025, 2, 1)), '인도는 예산안 발표일 토요일에 열었다');
});
test('환율의 하루는 뉴욕 17시, 선물의 하루는 뉴욕 18시에 바뀐다', () => {
  const fx = calendars.fx,
    fut = calendars.fut,
    mon = ymd(2026, 12, 21);
  assert.equal(utc(at(mon, fx)), '2026-12-20T22:00');
  assert.equal(utc(at(mon, fut)), '2026-12-20T23:00');
  assert.equal(fx.dayOf(Date.UTC(2026, 11, 21, 21, 59) / 1000), mon);
  assert.equal(fx.dayOf(Date.UTC(2026, 11, 21, 22, 0) / 1000), mon + 1);
  assert.equal(utc(at(ymd(2026, 7, 6), fx)), '2026-07-05T21:00', '여름 시간');
});
test('Yahoo 환율 일봉은 런던 날짜로 끊는다: 하루가 밀리지 않는다', () => {
  // 여름에는 전날 23시, 겨울에는 0시(UTC)로 온다
  const t = [Date.UTC(2026, 6, 6, 23), Date.UTC(2026, 11, 21, 0)].map((x) => x / 1000),
    r = parseYahoo(
      { meta: {}, timestamp: t, indicators: { quote: [{ open: [1, 1], high: [1, 1], low: [1, 1], close: [1, 1], volume: [0, 0] }] } } as never, // prettier-ignore
      86400,
      calendars.fx,
      false,
    );
  assert.deepEqual(r.bars.t.map((x) => calendars.fx.dayOf(x)), [ymd(2026, 7, 7), ymd(2026, 12, 21)]); // prettier-ignore
});
test('0이나 음수가 되는 자료(금리차)도 그대로 둔다', () => {
  const v = [0.2, 0, -0.5],
    raw = { t: [1, 2, 3], o: v, h: v, l: v, c: v, v: [0, 0, 0] };
  assert.deepEqual(sanitize(raw, true).bars.c, v);
  assert.equal(sanitize(raw).bars.t.length, 1);
});

test('TradingView 종목 이름을 같은 종목으로 모은다', () => {
  const T: [string, string][] = [
    ['NYSE:PLTR', 'US:PLTR'],
    ['KRX:005930', 'KR:005930'],
    ['HKEX:0700', 'HKEX:700'],
    ['BITSTAMP:BTCUSD', 'BITSTAMP:BTCUSD'],
    ['COMEX:GC1!', 'FUT:GC'],
    ['TVC:DXY', 'IDX:DXY'],
  ];
  for (const [a, b] of T) assert.equal(canonical(a), b, a);
});
test('무료 시세가 없는 종목은 비슷한 것으로 몰래 바꾸지 않고, 이유와 대신 볼 종목을 알려 준다', () => {
  const id = canonical('OANDA:XAUUSD')!;
  assert.notEqual(id, 'FUT:GC');
  assert.ok(!hasQuotes(id));
  const x = insteadOf(id)!;
  assert.match(x.why, /없/);
  assert.ok(x.ids.length && x.ids.every(hasQuotes));
});
test('코인 짝 나누기: 호가 통화와 무기한 선물', () => {
  assert.deepEqual(splitPair('BTCUSDT'), { base: 'BTC', quote: 'USDT', perp: false });
  assert.deepEqual(splitPair('ETHUSDT.P'), { base: 'ETH', quote: 'USDT', perp: true });
  assert.deepEqual(splitPair('TUSDUSDT'), { base: 'TUSD', quote: 'USDT', perp: false });
  assert.equal(splitPair('BTCKRW')?.quote, 'KRW');
});
test('종목 묶음의 모든 종목은 시세가 있고 겹치지 않는다', () => {
  for (const b of BUNDLES) {
    const L = b.items.filter((x) => x[0] !== '#');
    assert.equal(new Set(L).size, L.length, b.name);
    assert.equal(b.items[0][0], '#', b.name);
    for (const id of L) {
      assert.equal(canonical(id), id, id);
      assert.ok(hasQuotes(id), id);
      assert.ok(calendars[calOf(id)], id);
      for (const x of legsOf(id)?.ids ?? [id]) if (/^(IDX|FX|FUT):/.test(x)) assert.ok(SPECIAL[x], id);
    }
  }
});
test('장외 봉은 미국 주식에만 있다', () => {
  assert.ok(hasExt('US:PLTR') && !hasExt('KR:005930') && !hasExt('BINANCE:BTCUSDT') && isCrypto('OKX:BTCUSDT'));
});
test('늦게 도착한 옛 시세는 버린다: 값이 뒤로 갔다 오지 않는다', async () => {
  const { Live } = await import('../server/live.ts'),
    live = new Live() as unknown as {
      set(q: object): void;
      quotes: Map<string, { price: number }>;
      onQuote(q: { price: number }): void;
      stop(): void;
    },
    seen: number[] = [],
    now = Math.floor(Date.now() / 1000);
  live.onQuote = (q) => seen.push(q.price);
  for (const [price, time] of [
    [100, now - 9],
    [101, now - 2],
    [99, now - 300],
    [102, now],
  ])
    // prettier-ignore
    live.set({ symbol: 'US:PLTR', price, prev: 98, time, source: '시험' });
  assert.deepEqual(seen, [100, 101, 102]);
  live.stop();
});
test('가격은 맞고 거래량만 터무니없이 적은 날은 거래량만 거래소 값으로 바꾼다', () => {
  const y = truth.map((r) => [...r] as Row);
  y[9][5] = 3;
  y[12][5] = 4900; // 집계 시점이 달라 조금 다른 것은 둔다
  const r = mend(bars(y), days(truth), { ...opt, trust: true });
  assert.equal(r.bars.v[9], truth[9][5]);
  assert.equal(r.bars.v[12], 4900);
  assert.deepEqual(r.fixed, []);
});
