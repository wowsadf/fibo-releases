/**
 * 우리가 보여 주는 값을 다른 기관의 값과 견준다: node tests/live/compare.mjs
 * 결과는 docs/evidence-prices.json. 바깥 서비스에 실제로 묻기 때문에 단위 시험과 따로 돌린다.
 */
import fs from 'node:fs';
import path from 'node:path';
import { calendars } from '../../shared/calendar.ts';
import { calOf } from '../../shared/symbols.ts';
import { fetchBars } from '../../server/providers.ts';
const root = path.resolve(import.meta.dirname, '../..'),
  H = { headers: { 'user-agent': 'Mozilla/5.0' }, signal: AbortSignal.timeout(40000) };
const ymd = (d) => new Date(d * 864e5).toISOString().slice(0, 10);
const ours = async (id) => {
  const { bars: b, source } = await fetchBars(id, '1d', 0),
    c = calendars[calOf(id)];
  return { source, m: new Map(b.t.map((t, i) => [ymd(c.dayOf(t)), { o: b.o[i], h: b.h[i], l: b.l[i], c: b.c[i] }])) };
};
const fred = async (code) =>
  new Map(
    (await (await fetch(`https://fred.stlouisfed.org/graph/fredgraph.csv?id=${code}`, H)).text())
      .trim()
      .split('\n')
      .slice(1)
      .map((l) => l.trim().split(','))
      .filter((c) => c[1] && c[1] !== '.')
      .map((c) => [c[0], { c: +c[1] }]),
  );
const naver = async (code) =>
  new Map(
    (
      await (
        await fetch(
          `https://api.stock.naver.com/chart/domestic/${code}/day?startDateTime=201901010000&endDateTime=202609110000`,
          H,
        )
      ).json()
    ).map((r) => [
      `${r.localDate.slice(0, 4)}-${r.localDate.slice(4, 6)}-${r.localDate.slice(6)}`,
      { o: r.openPrice, h: r.highPrice, l: r.lowPrice, c: r.closePrice },
    ]),
  );
const ecb = async (from, to) =>
  new Map(
    Object.entries(
      (await (await fetch(`https://api.frankfurter.dev/v1/2015-01-01..?base=${from}&symbols=${to}`, H)).json()).rates,
    )
      .filter(([, r]) => r[to])
      .map(([d, r]) => [d, { c: r[to] }]),
  );
const venue = (id) => ours(id).then((x) => x.m);
/** [우리 종목, 기준 이름, 기준 자료, 견줄 값, 견주기 시작하는 날, 허용 차이(%, 중앙값), 방법] */
const T = [
  ['IDX:SPX', 'FRED (S&P Dow Jones)', () => fred('SP500'), 'c', '2017-01-01', 0.01],
  ['IDX:IXIC', 'FRED (NASDAQ OMX)', () => fred('NASDAQCOM'), 'c', '1990-01-01', 0.01],
  ['IDX:NDX', 'FRED (NASDAQ OMX)', () => fred('NASDAQ100'), 'c', '1990-01-01', 0.01],
  ['IDX:DJI', 'FRED (S&P Dow Jones)', () => fred('DJIA'), 'c', '2017-01-01', 0.01],
  ['IDX:VIX', 'FRED (Cboe)', () => fred('VIXCLS'), 'c', '1995-01-01', 0.01, 'Cboe 공식 파일로 바로잡은 값이다'],
  ['IDX:NI225', 'FRED (닛케이)', () => fred('NIKKEI225'), 'c', '1990-01-01', 0.01],
  ['IDX:US10Y', 'FRED (재무부 고시)', () => fred('DGS10'), 'c', '2000-01-01', 0.8, '고시 시각이 달라 조금 다르다'],
  ['FUT:CL', 'FRED (WTI 현물)', () => fred('DCOILWTICO'), 'c', '2010-01-01', 0.6, '선물과 현물이라 조금 다르다'],
  [
    'FX:USDKRW',
    '유럽중앙은행',
    () => ecb('USD', 'KRW'),
    'in',
    '2015-01-01',
    0,
    '하루 중 한 시각의 값이 그날 고저가 안인가',
  ],
  [
    'FX:EURUSD',
    '유럽중앙은행',
    () => ecb('EUR', 'USD'),
    'in',
    '2015-01-01',
    0,
    '하루 중 한 시각의 값이 그날 고저가 안인가',
  ],
  [
    'FX:USDJPY',
    '유럽중앙은행',
    () => ecb('USD', 'JPY'),
    'in',
    '2015-01-01',
    0,
    '하루 중 한 시각의 값이 그날 고저가 안인가',
  ],
  [
    'FX:GBPUSD',
    '유럽중앙은행',
    () => ecb('GBP', 'USD'),
    'in',
    '2015-01-01',
    0,
    '하루 중 한 시각의 값이 그날 고저가 안인가',
  ],
  [
    'KR:005930',
    '네이버 금융',
    () => naver('item/005930'),
    'ohlc',
    '2019-01-01',
    0.01,
    '틀린 날을 이 자료로 바로잡으므로 독립 비교가 아니다',
  ],
  [
    'KR:000660',
    '네이버 금융',
    () => naver('item/000660'),
    'ohlc',
    '2019-01-01',
    0.01,
    '틀린 날을 이 자료로 바로잡으므로 독립 비교가 아니다',
  ],
  [
    'KR:035420',
    '네이버 금융',
    () => naver('item/035420'),
    'ohlc',
    '2019-01-01',
    0.01,
    '틀린 날을 이 자료로 바로잡으므로 독립 비교가 아니다',
  ],
  [
    'KR:373220',
    '네이버 금융',
    () => naver('item/373220'),
    'ohlc',
    '2022-01-28',
    0.01,
    '틀린 날을 이 자료로 바로잡으므로 독립 비교가 아니다',
  ],
  [
    'IDX:KOSPI',
    '네이버 금융',
    () => naver('index/KOSPI'),
    'ohlc',
    '2019-01-01',
    0.01,
    '틀린 날을 이 자료로 바로잡으므로 독립 비교가 아니다',
  ],
  [
    'IDX:KOSDAQ',
    '네이버 금융',
    () => naver('index/KOSDAQ'),
    'ohlc',
    '2019-01-01',
    0.01,
    '틀린 날을 이 자료로 바로잡으므로 독립 비교가 아니다',
  ],
  [
    'BINANCE:BTCUSDT',
    'Coinbase BTCUSD',
    () => venue('COINBASE:BTCUSD'),
    'c',
    '2020-01-01',
    0.15,
    '거래소가 달라 조금 다르다',
  ],
  [
    'BINANCE:BTCUSDT.P',
    'Bybit 무기한',
    () => venue('BYBIT:BTCUSDT.P'),
    'c',
    '2020-06-01',
    0.05,
    '거래소가 달라 조금 다르다',
  ],
  [
    'UPBIT:BTCKRW',
    'Bithumb (하루 경계가 9시간 다름)',
    () => venue('BITHUMB:BTCKRW'),
    'c',
    '2020-01-01',
    2.5,
    '하루의 경계가 달라 다르다',
  ],
  ['OKX:ETHUSDT', 'Kraken ETHUSD', () => venue('KRAKEN:ETHUSD'), 'c', '2025-01-10', 0.15, '거래소가 달라 조금 다르다'],
  [
    'FUT:GC',
    'Binance 금 무기한',
    () => venue('BINANCE:XAUUSDT.P'),
    'c',
    '2026-01-01',
    1.2,
    '선물과 현물 기준이라 조금 다르다',
  ],
];
const out = await Promise.all(
  T.map(async ([id, ref, get, what, from, limit, why]) => {
    try {
      const [a, b] = await Promise.all([ours(id), get()]),
        D = [],
        today = ymd(Math.floor(Date.now() / 864e5));
      let out = 0,
        miss = 0;
      // 기준 자료에만 있는 주말(24시간 거래소)과 휴장일은 빼고, 우리 시장이 여는 날만 견준다
      const cal = calendars[calOf(id)],
        days = [...b.keys()].filter((d) => d >= from && d < today && cal.isOpen(Date.parse(d) / 864e5)).sort();
      for (const d of days) {
        const x = a.m.get(d),
          y = b.get(d);
        if (!x) {
          miss++;
          continue;
        }
        if (what === 'in') {
          const e = (x.h - x.l) * 0.02;
          if (y.c > x.h + e || y.c < x.l - e) out++;
          D.push([0, d]);
        } else D.push([Math.max(...[...what].map((k) => Math.abs(x[k] / y[k] - 1) * 100)), d]);
      }
      D.sort((p, q) => p[0] - q[0]);
      const q = (r) => +D[Math.min(D.length - 1, Math.floor(D.length * r))][0].toFixed(4);
      const r = { 종목: id, 공급원: a.source, 기준: ref, 비교한_날: D.length, 우리에게_없는_날: miss };
      if (what === 'in') Object.assign(r, { 고저가_밖: out, 비율: +((out / D.length) * 100).toFixed(2) });
      else Object.assign(r, { 중앙값: q(0.5), p99: q(0.99), 최대: q(1), 최대인_날: D.at(-1)[1] });
      r.통과 = D.length > 200 && miss / days.length < 0.02 && (what === 'in' ? r.비율 < 3 : r.중앙값 <= limit);
      if (why) r.참고 = why;
      return r;
    } catch (e) {
      return { 종목: id, 기준: ref, 통과: false, 오류: e.message };
    }
  }),
);
console.table(out.map(({ 참고, ...r }) => r));
fs.writeFileSync(
  path.join(root, 'docs/evidence-prices.json'),
  JSON.stringify({ 잰_때: new Date().toISOString(), 단위: '%', 결과: out }, null, 2) + '\n',
);
const bad = out.filter((r) => !r.통과);
console.log(bad.length ? `실패 ${bad.length}: ${bad.map((r) => r.종목).join(', ')}` : `모두 통과 (${out.length})`);
process.exit(bad.length ? 1 : 0);
