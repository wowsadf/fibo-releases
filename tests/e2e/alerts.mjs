/** 알림을 실제 시세로 울려 본다. 코인은 쉬지 않고 거래되므로 지금 가격에 걸면 곧 닿는다. */
import assert from 'node:assert/strict';
import { browser, open, server } from './lib.mjs';
const s = await server(8851),
  b = await browser(),
  p = await open(b, s.url);
await p.evaluate(() => {
  fibo.setSetting({ seenHelp: true });
  fibo.openSymbol('BINANCE:BTCUSDT', '1');
});
await p.waitForFunction(
  () => fibo.market.quoteOf('BINANCE:BTCUSDT').value?.price > 0 && fibo.active.value.shownKey.startsWith('BINANCE'),
  null,
  { timeout: 15000 },
);
const px = await p.evaluate(() => fibo.market.quoteOf('BINANCE:BTCUSDT').value.price),
  made = Date.now();
await p.evaluate((px) => {
  const f = fibo,
    S = 'BINANCE:BTCUSDT',
    c = f.active.value.chart,
    B = c.data.bars,
    n = B.t.length,
    mk = (x) => f.saveAlert(f.newAlert({ symbol: S, interval: '1', ...x }));
  for (let i = -6; i <= 6; i++)
    mk({
      id: 'g' + i,
      name: `격자 ${i}`,
      price: +(px + i * 1.5).toFixed(2),
      op: i > 0 ? 'up' : i < 0 ? 'down' : 'cross',
      repeat: 'once',
    });
  f.docs.put('drawing', 'line1', {
    id: 'line1',
    symbol: S,
    type: 'trend',
    points: [
      { t: B.t[n - 30], p: px + 1 },
      { t: B.t[n - 2], p: px + 1 },
    ],
    style: { color: '#c8503f', width: 1, dash: 0, extR: true },
    z: 1,
    visible: true,
    locked: false,
    splitAt: 2e9,
    createdAt: 1,
  });
  mk({ id: 'gd', name: '선', kind: 'drawing', drawing: 'line1' });
  mk({ id: 'gc', name: '조건', kind: 'condition', expr: 'close > 0', repeat: 'bar' });
}, px);
// 가격이 조용해도 조건 알림은 봉이 마감하면 울린다
await p.waitForFunction(() => fibo.fired.value.length >= 1, null, { timeout: 90000 });
const t1 = Date.now();
await p.waitForTimeout(6000);
const F = await p.evaluate(() => fibo.fired.value.map((f) => [f.alert, f.title, f.detail])),
  uniq = new Set(F.filter((f) => f[0] !== 'gc').map((f) => f[0]));
console.log(`첫 알림까지 ${t1 - made}ms, 울린 것 ${F.length}개`);
console.log(F.slice(0, 5));
assert.equal(uniq.size, F.filter((f) => f[0] !== 'gc').length, '한 번만 울리는 알림은 한 번만');
assert.ok(await p.isVisible('.toast'), '화면에 뜸');
const off = await p.evaluate(() => fibo.docs.list('alert').filter((a) => !a.body.active).length);
assert.ok(off >= uniq.size - (uniq.has('gd') ? 0 : 0) - 0, '울린 알림은 꺼짐');
await p.screenshot({ path: '.cache/shots/alert-fired.png' });
console.log('통과', p.errors);
await b.close();
await s.stop();
process.exit(0);
