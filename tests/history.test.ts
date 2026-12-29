import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import path from 'node:path';
import { aggregate, emptyBars, keyOf, parseInterval, intervalLabel, sanitize } from '../shared/bars.ts';
import { calendars, ymd } from '../shared/calendar.ts';
import { TimeAxis } from '../shared/timeaxis.ts';
import { parseSplits } from '../shared/yahoo.ts';
import { compute } from '../shared/indicators.ts';
import { adjustHours } from '../server/archive.ts';
import { Market } from '../server/market.ts';
import { venues } from '../server/crypto.ts';
import { tmp } from './tmp.ts';
import { yahooSymbol } from '../server/providers.ts';
import { canonical, calOf } from '../shared/symbols.ts';

const us = calendars.us,
  open = (d: number) => us.segments(d, false)[0].start;
function make(t: number[], c = t.map(() => 10)) {
  return { ...emptyBars(), k: [...t], t, c, o: [...c], l: [...c], h: [...c], v: c.map(() => 1) };
}
test('시간봉을 붙여도 단축장, 일광 절약 시간, 2월 경계에서 정규장 봉이 정확하다', () => {
  const t: number[] = [];
  let days = 0,
    half = 0;
  for (let d = ymd(2023, 10, 30); d <= ymd(2024, 3, 15); d++)
    if (us.isOpen(d)) {
      const reg = us.segments(d, false)[0];
      if (reg.end - reg.start < 6 * 3600) half++;
      days++;
      for (const s of us.segments(d, true)) for (let p = s.start; p < s.end; p += 3600) t.push(p);
    }
  assert.equal(half, 1);
  for (let n = 1; n <= 24; n++) {
    const iv = parseInterval(n + 'H'),
      b = aggregate(make(t), iv, us, false);
    assert.equal(b.t.length, (days - half) * Math.ceil(6.5 / n) + half * Math.ceil(3.5 / n));
    const ax = new TimeAxis(b.k, b.t, iv, us, false);
    b.t.forEach((x, i) => {
      assert.equal(keyOf(x, iv, us, false), x);
      assert.equal(ax.indexOf(x), i);
    });
    assert.equal(
      b.v.reduce((a, x) => a + x, 0),
      7 * days - 3 * half,
    );
  }
  assert.throws(() => parseInterval('25H'));
});
test('과거 분할 보정은 이미 조정된 종목, 미조정 종목을 구별하고 종가를 합성하지 않는다', () => {
  const d = ymd(2024, 1, 29),
    t = [open(d), open(d + 1), open(d + 2)];
  const b = adjustHours(make(t, [400, 100, 800]), make(t, [101, 101, 101]), [{ t: open(d + 3), ratio: 4 }]);
  assert.deepEqual(b.c, [100, 100]);
  assert.deepEqual(b.v, [4, 1]);
  assert.deepEqual(
    parseSplits({
      meta: { symbol: 'X' },
      indicators: { quote: [] },
      events: { splits: { x: { date: t[1], numerator: 1, denominator: 0 } } },
    }),
    [],
  );
});
test('가상자산 페이지의 경계 중복과 동시 요청, 재시작 캐시', async () => {
  const dir = tmp(),
    sym = 'BINANCE:BTCUSDT',
    v = venues.BINANCE,
    orig = v.page;
  const start = Date.parse('2024-02-01') / 1000;
  let m = new Market(dir),
    calls = 0;
  try {
    for (const [id, base, t] of [
      [1, '1d', start - 2000 * 3600],
      [2, '60m', start],
    ] as const) {
      m.db
        .prepare('insert into series values(?,?,?,?)')
        .run(id, sym, base, JSON.stringify({ symbol: sym, base, splits: [], dividends: [], source: 'Binance' }));
      m.db.prepare('insert into bars values(?,?,?,?,?,?,?,?)').run(id, t, 20, 20, 20, 20, 1, t);
    }
    v.page = async (_s, _p, _b, from, to) => {
      calls++;
      return Array.from({ length: (to - from) / 3600 + 1 }, (_, i) => [to - 3600 * i, 10, 11, 9, 10, 2]);
    };
    await Promise.all([m.extend(sym), m.extend(sym)]);
    assert.equal(calls, 2);
    m.close();
    m = new Market(dir);
    const b = m.peek(sym, '60m')!.bars;
    assert.equal(b.t.length, 2001);
    assert.equal(b.c.at(-1), 20);
    assert.equal(b.t[0], start - 2000 * 3600);
    assert.ok(b.t.every((t, i) => !i || t - b.t[i - 1] === 3600));
  } finally {
    v.page = orig;
    m.close();
  }
});
test('새로운 버전의 창고는 초기화하지 않는다', () => {
  const dir = tmp(),
    m = new Market(dir);
  m.setBlob('keep', 3);
  m.db.exec('PRAGMA user_version=999');
  m.close();
  assert.throws(() => new Market(dir), /최신/);
  const db = new DatabaseSync(path.join(dir, 'cache.db'));
  assert.equal(db.prepare('SELECT v FROM blobs').get()?.v, '3');
  db.close();
});
test('복수 주봉의 연도 경계와 범위 밖 시간 변환', () => {
  const t = Array.from({ length: 126 }, (_, i) => ymd(2023, 11, 20) + i)
    .filter(us.isOpen)
    .map(open);
  for (const n of [1, 2, 4]) {
    const iv = parseInterval(n + 'w'),
      b = aggregate(make(t), iv, us, false);
    assert.equal(intervalLabel(iv.id), n + '주');
    const a = new TimeAxis(b.k, b.t, iv, us, false);
    for (let i = -5; i < b.t.length + 5; i++) {
      assert.equal(a.keyAt(i + 1) - a.keyAt(i), 7 * n);
      assert.equal(a.indexOf(a.timeAt(i)), i);
    }
  }
});
test('고점 하락률, 효율 비율, 표준점수의 단조·횡보 입력', () => {
  const calc = (id: string, c: number[]) =>
    compute(
      { uid: '1', id, inputs: { n: 3 } },
      make(
        c.map((_, i) => i),
        c,
      ),
      us,
    );
  assert.equal(calc('dd', [2, 4, 3]).d[2], -25);
  assert.equal(calc('er', [1, 2, 3, 4]).e[3], 1);
  assert.equal(calc('er', [2, 2, 2, 2]).e[3], 0);
  assert.equal(calc('zscore', [3, 3, 3]).z[2], 0);
  assert.ok(Math.abs(calc('zscore', [1, 2, 3]).z[2] - Math.sqrt(1.5)) < 1e-8);
});
test('신규 시장 코드와 시세 접미사', () => {
  for (const [id, ticker, cal] of [
    ['BYMA:YPFD', 'YPFD.BA', 'ar'],
    ['NEO:MSFT', 'MSFT.NE', 'ca'],
    ['PRA:CEZ', 'CEZ.PR', 'cz'],
    ['BET:OTP', 'OTP.BD', 'hu'],
  ]) {
    const s = canonical(id)!;
    assert.equal(calOf(s), cal);
    assert.equal(yahooSymbol(s), ticker);
  }
});
test('중복·결측·잘못된 고저가와 이상 체결의 정제', () => {
  const x = make([1, 2, 3, 4, 5, 6, 6], [1, 1, 100, 1, 1, 1, 2]);
  x.h[0] = NaN;
  x.l[0] = 3;
  const { bars, report } = sanitize(x);
  assert.deepEqual(bars.c, [1, 1, 1, 1, 1, 2]);
  assert.deepEqual(report.spikes, [3]);
  assert.equal(bars.h[0], 3);
  assert.equal(bars.l[0], 1);
});
