/** 지표로 만든 알림: 조건식으로 따로 쓴 것과 같은 봉에서 울리는가, 문장이 바른가 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { aggregate, parseInterval } from '../shared/bars.ts';
import { calendars } from '../shared/calendar.ts';
import { josa } from '../shared/hangul.ts';
import { canWatch, condText, firstCond, indicatorHits, linesOf, type CrossOp } from '../shared/indcond.ts';
import { INDICATORS, inputsOf } from '../shared/indicators.ts';
import { conditionSeries } from '../shared/script.ts';
import { TimeAxis } from '../shared/timeaxis.ts';
import { parseYahoo } from '../shared/yahoo.ts';

const J = (f: string) => JSON.parse(fs.readFileSync(new URL(`./fixtures/${f}`, import.meta.url), 'utf8')),
  us = calendars.us,
  day = aggregate(parseYahoo(J('sample-1d.json'), 86400, us, false).bars, parseInterval('1D'), us, false),
  hour = aggregate(parseYahoo(J('sample-60m.json'), 3600, us, false).bars, parseInterval('60'), us, false),
  w = (b: typeof day, iv: string) => ({ bars: b, axis: new TimeAxis(b.k, b.t, parseInterval(iv), us, false) }),
  D = w(day, '1D'),
  H = w(hour, '60');
const at = (h: boolean[]) => h.flatMap((x, i) => (x ? [i] : []));

for (const [name, c, op, expr] of [
  ['RSI가 70 위로', { id: 'rsi', inputs: {}, plot: 'r', to: 70 }, 'up', 'ta.crossover(ta.rsi(close, 14), 70)'],
  ['RSI가 30 아래로', { id: 'rsi', inputs: {}, plot: 'r', to: 30 }, 'down', 'ta.crossunder(ta.rsi(close, 14), 30)'],
  [
    '종가가 20일선 위로',
    { id: 'sma', inputs: { n: 20 }, plot: 'ma', to: 'close' },
    'up',
    'ta.crossover(close, ta.sma(close, 20))',
  ],
  [
    '종가가 볼린저 하단 아래로',
    { id: 'bb', inputs: {}, plot: 'lo', to: 'close' },
    'down',
    'ta.crossunder(close, ta.sma(close, 20) - 2 * ta.stdev(close, 20))',
  ],
  [
    'MACD가 신호선을 지남',
    { id: 'macd', inputs: {}, plot: 'm', to: 's' },
    'cross',
    'm = ta.ema(close, 12) - ta.ema(close, 26)\nta.cross(m, ta.ema(m, 9))',
  ],
] as [string, Parameters<typeof indicatorHits>[0], CrossOp, string][])
  test(`${name}: 조건식으로 쓴 것과 같은 봉에서 일어난다`, () => {
    const a = at(indicatorHits(c, op, D)),
      b = at(conditionSeries(expr, day, us).hits);
    assert.ok(a.length > 5, `${a.length}번`);
    assert.deepEqual(a, b);
  });
test('전일 고가 돌파: 전 거래일의 고가를 손으로 찾아 견준 것과 같다', () => {
  const c = { id: 'prev', inputs: { per: '1D' }, plot: 'h', to: 'close' },
    got = at(indicatorHits(c, 'up', H, D)),
    days = day.t.map((t) => us.dayOf(t)),
    want: number[] = [];
  for (let i = 1; i < hour.t.length; i++) {
    const j = days.indexOf(us.dayOf(hour.t[i])) - 1;
    if (j >= 0 && hour.c[i] > day.h[j] && hour.c[i - 1] <= day.h[j]) want.push(i);
  }
  assert.ok(want.length > 20, `${want.length}번`);
  // 일봉 자료가 끝난 뒤의 시간봉은 견줄 전일이 없다
  assert.deepEqual(
    got.filter((i) => us.dayOf(hour.t[i]) <= days.at(-1)!),
    want,
  );
});
test('알림을 만들 수 있는 모든 지표가 처음 고른 값으로 오류 없이 셈해진다', () => {
  for (const id of Object.keys(INDICATORS).filter(canWatch)) {
    const c = firstCond({ id, inputs: {} });
    assert.ok(
      linesOf(id).some((p) => p.id === c.plot),
      id,
    );
    assert.equal(indicatorHits(c, 'cross', H, INDICATORS[id].per ? D : undefined).length, hour.t.length, id);
    assert.ok(!/undefined|NaN/.test(condText(c, 'up', '60')), id);
    assert.ok(inputsOf({ uid: '', ...c }));
  }
  assert.throws(() => indicatorHits({ id: '없는것', inputs: {}, plot: 'x', to: 1 }, 'up', D), /만들 수 없는/);
  assert.throws(() => indicatorHits({ id: 'zz', inputs: {}, plot: 'z', to: 1 }, 'up', D), /만들 수 없는/);
  assert.throws(() => indicatorHits({ id: 'rsi', inputs: {}, plot: 'x', to: 1 }, 'up', D), /없는 선/);
});
test('문장: 조사와 때가 맞는다', () => {
  const rsi = { id: 'rsi', inputs: {}, plot: 'r', to: 70 };
  assert.equal(condText(rsi, 'up', '60'), 'RSI 14가 70 위로 올라가면');
  assert.equal(condText({ id: 'macd', inputs: {}, plot: 'm', to: 's' }, 'cross', '1D'), 'MACD 12 26이 신호를 지나면');
  assert.equal(
    condText({ id: 'pivot', inputs: { per: '1W' }, plot: 'r1', to: 'close' }, 'down', '60'),
    '종가가 전주 피벗 R1 아래로 내려가면',
  );
  assert.equal(
    condText({ id: 'sma', inputs: { n: 20 }, plot: 'ma', to: 'close' }, 'cross', '1D', true),
    '종가가 SMA 20을 지남',
  );
  assert.equal(
    condText({ id: 'prev', inputs: {}, plot: 'h', to: 'close' }, 'up', '5'),
    '종가가 전일 고가 위로 올라가면',
  );
  assert.deepEqual(
    ['선', '고가', '20', '14', '70', '3', 'MACD', 'RSI', '"화면"'].map((x) => josa(x, '을', '를')),
    ['을', '를', '을', '를', '을', '을', '를', '를', '을'],
  );
});
