import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { calendars } from '../shared/calendar.ts';
import { parseYahoo } from '../shared/yahoo.ts';
import { runScript, runCondition, ScriptError } from '../shared/script.ts';
import * as T from '../shared/ta.ts';
import type { Bars } from '../shared/bars.ts';

const J = (f: string) => JSON.parse(fs.readFileSync(new URL(`./fixtures/${f}`, import.meta.url), 'utf8'));
const b = parseYahoo(J('sample-1d.json'), 86400, calendars.us, false).bars,
  REF = J('backtest-reference.json');
const mk = (rows: number[][]): Bars => ({
  k: rows.map((_, i) => i),
  t: rows.map((_, i) => 1700000000 + i * 86400),
  o: rows.map((r) => r[0]),
  h: rows.map((r) => r[1]),
  l: rows.map((r) => r[2]),
  c: rows.map((r) => r[3]),
  v: rows.map(() => 1000),
});
const near = (a: number, z: number, m = '', e = 1e-6) =>
  assert.ok(Math.abs(a - z) <= e * Math.max(1, Math.abs(z)), `${m} 기준 ${z}, 계산 ${a}`);

test('독립 구현(backtesting.py)과 같은 거래: 이동평균 교차 + 수수료 0.1%', () => {
  const r = runScript(
      `//@version=5
strategy("교차", overlay=true, initial_capital=1000000, default_qty_value=100, commission_type=strategy.commission.percent, commission_value=0.1)
f = ta.sma(close, 10)
s = ta.sma(close, 30)
if ta.crossover(f, s)
    strategy.entry("L", strategy.long)
if ta.crossunder(f, s)
    strategy.entry("S", strategy.short)
plot(f, "빠름", color=color.orange)`,
      b,
    ),
    w = REF.cross.trades;
  assert.equal(r.trades.length, w.length);
  r.trades.forEach((t, i) => {
    assert.deepEqual([t.inBar, t.outBar, t.dir * t.qty], [w[i][0], w[i][1], w[i][4]], `${i}번째 거래`);
    near(t.inPrice, w[i][2], `${i} 진입가`, 2e-3);
    near(t.pnl, w[i][5], `${i} 손익`, 1e-4);
  });
});
test('독립 구현과 같은 거래: 손절 7% · 익절 12% (봉 안 체결과 갭 포함)', () => {
  const r = runScript(
      `strategy("브래킷", initial_capital=1000000, default_qty_value=100)
r = ta.rsi(close, 14)
if ta.crossover(r, 50) and strategy.position_size == 0
    strategy.entry("L", strategy.long)
    strategy.exit("X", "L", stop=close * 0.93, limit=close * 1.12)`,
      b,
    ),
    w = REF.bracket.trades;
  const same = r.trades.filter(
    (t, i) => w[i] && t.inBar === w[i][0] && t.outBar === w[i][1] && Math.abs(t.outPrice! - w[i][3]) < 1e-6,
  ).length;
  console.log(`  거래 ${r.trades.length}건 중 ${same}건 완전 일치 (기준 ${w.length}건)`);
  assert.equal(r.trades.length, w.length);
  assert.equal(same, w.length);
});
test('손으로 계산한 체결: 역지정가, 지정가, 갭, 부분 청산, 추적 손절', () => {
  const bars = mk([
    [100, 101, 99, 100],
    [100, 106, 99, 105],
    [110, 112, 108, 111],
    [111, 121, 110, 120],
    [120, 121, 113, 114],
  ]);
  const a = runScript(
    `strategy("a", default_qty_value=10)
if bar_index == 0
    strategy.entry("L", strategy.long, stop=103)
    strategy.exit("x", "L", limit=108, qty_percent=50)`,
    bars,
  );
  // 1번 봉에서 103 돌파 체결, 2번 봉은 110에 갭 상승 → 108 지정가는 시가 110에 체결
  assert.deepEqual([a.trades[0].inPrice, a.trades[0].outPrice, a.trades[0].qty, a.openTrades[0].qty], [103, 110, 5, 5]);
  assert.equal(a.trades[0].pnl, 35);
  const c = runScript(
    `strategy("c", default_qty_value=1)
if bar_index == 0
    strategy.entry("L", strategy.long)
strategy.exit("t", "L", trail_points=500, trail_offset=300)`,
    bars,
  );
  // 봉 안 경로: 1번 100→99→106→105(발동), 2번 110→108→112→111(손절선 109, 닿지 않음), 3번 111→110→121→120, 4번 120→121→113에서 121-3=118 체결
  assert.equal(c.trades[0].inPrice, 100);
  assert.deepEqual([c.trades[0].outBar, c.trades[0].outPrice], [4, 118]);
  const g = runScript(
    `strategy("g", default_qty_value=1)\nif bar_index == 0\n    strategy.entry("L", strategy.long)\nstrategy.exit("t", "L", trail_points=500, trail_offset=300)`,
    mk([
      [100, 101, 99, 100],
      [100, 106, 99, 105],
      [110, 113, 106, 106.5],
    ]),
  );
  assert.equal(g.trades[0].outPrice, 110); // 고가 먼저: 110→113→106, 113-3=110
  const h = runScript(
    `strategy("h", default_qty_value=1)\nif bar_index == 0\n    strategy.entry("L", strategy.long)\nstrategy.exit("t", "L", trail_points=500, trail_offset=300)`,
    mk([
      [100, 101, 99, 100],
      [100, 106, 99, 105],
      [110, 118, 106, 117],
    ]),
  );
  assert.equal(h.trades[0].outPrice, 107); // 저가 먼저: 갭 시가 110이 고점이 되어 110-3=107
  const d = runScript(
    `strategy("d", default_qty_type=strategy.percent_of_equity, default_qty_value=50, initial_capital=10000, commission_type=strategy.commission.cash_per_order, commission_value=5, slippage=2)
if bar_index == 0
    strategy.entry("L", strategy.long)
if bar_index == 2
    strategy.close("L")`,
    bars,
  );
  assert.equal(d.trades[0].qty, 50);
  near(d.trades[0].inPrice, 100.02);
  near(d.trades[0].outPrice!, 110.98);
  near(d.trades[0].pnl, 50 * 10.96 - 10);
});
test('pyramiding=0이면 같은 방향으로 더 사지 않고, 반대 신호는 뒤집는다', () => {
  const bars = mk(Array.from({ length: 6 }, (_, i) => [100 + i, 101 + i, 99 + i, 100 + i]));
  const run = (p: number) =>
    runScript(
      `strategy("p", pyramiding=${p})\nif bar_index < 3\n    strategy.entry("L", strategy.long)\nif bar_index == 3\n    strategy.entry("S", strategy.short)`,
      bars,
    );
  assert.equal(run(0).trades.length, 1);
  assert.equal(run(2).trades.length, 3);
  assert.equal(run(0).openTrades[0].dir, -1);
});
test('스크립트 지표가 내장 지표와 같은 값을 낸다', () => {
  const r = runScript(
      `indicator("t")
[m, s, h] = ta.macd(close, 12, 26, 9)
plot(m)
plot(s)
plot(ta.rsi(close, 14))
plot(ta.atr(14))
plot(ta.hma(close, 20))
[p, q, x] = ta.dmi(14, 14)
plot(x)
plot(ta.cci(hlc3, 20))
[st, dir] = ta.supertrend(3, 10)
plot(st)
plot(ta.mfi(hlc3, 14))
plot(ta.wma(close, 20)[3])`,
      b,
    ),
    n = b.c.length;
  const mac = T.macd(b.c, 12, 26, 9),
    w = T.wma(b.c, 20),
    want = [
      mac.macd,
      mac.signal,
      T.rsi(b.c, 14),
      T.atr(b, 14),
      T.hma(b.c, 20),
      T.dmi(b, 14).adx,
      T.cci(b, 20),
      T.supertrend(b, 10, 3).line,
      T.mfi(b, 14),
      w.map((_, i) => w[i - 3] ?? NaN),
    ];
  want.forEach((a, k) => {
    for (let i = 60; i < n; i++) near(r.plots[k].values[i], a[i], `${k}번 ${i}봉`, 1e-9);
  });
});
test('언어: 변수, 함수별 독립 상태, 반복, switch, 들여쓰기, 이어쓰기', () => {
  const r = runScript(
      `indicator("언어")
avg2(x, n) =>
    s = 0.0
    for i = 0 to n - 1
        s += x[i]
    s / n
var int cnt = 0
cnt += close > open ? 1 : 0
mode = "b"
v = switch mode
    "a" => 1
    "b" => 2
    => 3
long = close > open and
     close > 0
k = 0
while k < 5
    k += 1
    if k == 3
        break
plot(avg2(close, 3))
plot(avg2(high, 5))
plot(cnt)
plot(v)
plot(k)
plot(long ? 1 : 0)`,
      b,
    ),
    n = b.c.length - 1;
  near(r.plots[0].values[n], (b.c[n] + b.c[n - 1] + b.c[n - 2]) / 3);
  near(r.plots[1].values[n], b.h.slice(-5).reduce((a, x) => a + x, 0) / 5);
  assert.equal(r.plots[2].values[n], b.c.filter((c, i) => c > b.o[i]).length);
  assert.deepEqual([r.plots[3].values[n], r.plots[4].values[n]], [2, 3]);
});
test('오류는 줄 번호와 이유를 한국어로 알려 준다', () => {
  const bad: [string, RegExp][] = [
    ['x = foo', /1번째 줄: "foo"를 찾을 수 없습니다/],
    ['a = 1\nb = (2 + ', /괄호|값이 와야/],
    ['x = close[-1]', /미래 봉/],
    ['while true\n    a = 1', /너무 오래/],
    ['f(x) => f(x)\nplot(f(1))', /자기 자신/],
    ['x = "abc', /따옴표/],
    ['constructor()', /지원하지 않습니다/],
    ['x = ta.constructor(1)', /지원하지 않습니다/],
    ['plot(request.security("A","D",close))', /request/],
    ['y := 3', /먼저 선언/],
  ];
  for (const [s, re] of bad)
    assert.throws(
      () => runScript(s, b, { budget: 1e6 }),
      (e: Error) => e instanceof ScriptError && re.test(e.message),
      s,
    );
  assert.throws(() => runScript('('.repeat(5000), b), ScriptError);
});
test('조건식은 마지막 봉과 그 전 봉의 참·거짓을 돌려준다', () => {
  assert.equal(runCondition('close > ta.sma(close, 50)', b).now, b.c.at(-1)! > T.sma(b.c, 50).at(-1)!);
  assert.equal(
    runCondition('n = 20\nclose > ta.ema(close, n) and volume > 0', b).now,
    b.c.at(-1)! > T.ema(b.c, 20).at(-1)!,
  );
});
test('성능: 1566봉 전략이 200ms 안에 끝난다', () => {
  const t = performance.now();
  runScript(
    'strategy("s")\nf=ta.ema(close,20)\ns=ta.ema(close,60)\nif ta.crossover(f,s)\n    strategy.entry("L",strategy.long)\nif ta.crossunder(f,s)\n    strategy.close("L")',
    b,
  );
  const d = performance.now() - t;
  console.log(`  ${d.toFixed(1)}ms`);
  assert.ok(d < 200);
});
