/** Internet integration test. Uses a disposable database. */
import assert from 'node:assert/strict';
import { Market } from '../../server/market.ts';
import { tmp } from '../tmp.ts';
import { calendars } from '../../shared/calendar.ts';
import { parseInterval, aggregate } from '../../shared/bars.ts';
import { TimeAxis } from '../../shared/timeaxis.ts';
const dir = process.env.FIBO_HOURS_TEST_DIR || tmp(),
  us = calendars.us;
let market = new Market(dir);
try {
  for (const symbol of ['US:AAPL', 'US:NVDA', 'US:PLTR']) {
    const daily = market.peek(symbol, '1d') ?? (await market.refresh(symbol, '1d'));
    const orig = market.peek(symbol, '60m') ?? (await market.refresh(symbol, '60m'));
    const first = orig.bars.t[0],
      prior = orig.bars.c[0];
    const added = await market.extend(symbol);
    market.close();
    market = new Market(dir);
    const { bars, info } = market.peek(symbol, '60m');
    assert.equal(bars.c[bars.t.indexOf(first)], prior);
    assert.ok(info.archive);
    console.log(symbol, { first: new Date(first * 1000), added, start: new Date(bars.t[0] * 1000) });
    for (const hours of [1, 2, 3, 4, 6, 8, 12]) {
      const iv = parseInterval(String(hours * 60)),
        b = aggregate(bars, iv, us, false);
      const axis = new TimeAxis(b.k, b.t, iv, us, false);
      const expected = [];
      const days = new Set(daily.bars.t.map((t) => us.dayOf(t)));
      for (let d = Date.parse('2022-01-01') / 864e5; d < Date.parse('2024-03-01') / 864e5; d++) {
        if (!us.isOpen(d)) continue;
        assert.ok(days.has(d), '일봉 누락 ' + new Date(d * 864e5).toISOString());
        const [{ start, end }] = us.segments(d, false);
        for (let s = start; s < end; s += hours * 3600) expected.push(s);
      }
      assert.equal(expected.length, { 1: 3785, 2: 2162, 3: 1623, 4: 1081, 6: 1081, 8: 542, 12: 542 }[hours]);
      const times = b.t.filter((t) => t >= expected[0] && t <= expected.at(-1));
      const have = new Set(times);
      console.log(symbol, hours, expected.length, times.length, 'missing', expected.filter((t) => !have.has(t)).length);
      assert.deepEqual(times, expected);
      for (const t of times) assert.equal(axis.timeAt(axis.indexOf(t)), t);
    }
  }
} finally {
  market.close();
}
