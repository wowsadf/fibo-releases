/** Real Binance API. No user data directory or API credentials required. */
import assert from 'node:assert/strict';
import { olderHours } from '../../server/crypto.ts';
import { parseInterval, aggregate } from '../../shared/bars.ts';
import { calendars } from '../../shared/calendar.ts';
const start = Date.parse('2023-12-01') / 1000,
  end = Date.parse('2024-10-01') / 1000;
const b = await olderHours('BINANCE:BTCUSDT', end, start);
for (const n of [1, 2, 3, 4, 6, 8, 12]) {
  const { t } = aggregate(b, parseInterval(n + 'H'), calendars['247'], false);
  assert.equal(t.length, (end - start) / (3600 * n));
  assert.ok(t.every((x, i) => x === start + n * 3600 * i));
  console.log('BTCUSDT', n + 'H', t.length);
}
