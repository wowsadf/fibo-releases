/**
 * 실제 Binance 시세로: 실시간 연결을 100초 끊어 두고, 그동안 지나간 선이 모두 울리는지 거래소의 체결 기록과 견준다.
 *   node tests/live/cut.mjs
 */
import assert from 'node:assert/strict';
import { closing, tmp } from '../tmp.ts';
Object.assign(process.env, {
  FIBO_TOAST: '0',
  NTFY_TOPIC: '',
  TELEGRAM_TOKEN: '',
  TELEGRAM_CHAT: '',
  FIBO_DATA: tmp(),
});
const { Alerts } = await import('../../server/alerts.ts'),
  { Store } = await import('../../server/store.ts'),
  { Live } = await import('../../server/live.ts'),
  { Market } = await import('../../server/market.ts');
const S = 'BINANCE:BTCUSDT',
  dir = process.env.FIBO_DATA,
  store = closing(new Store(dir)),
  market = closing(new Market(dir)),
  live = new Live(),
  alerts = new Alerts(store, market),
  wait = (ms) => new Promise((r) => setTimeout(r, ms));
setInterval(() => {}, 1000); // 알림의 시계는 프로그램을 붙잡지 않는다
let n = 0,
  last;
live.onLost = (ids) => alerts.lost(ids);
live.onQuote = (q) => {
  n++;
  last = q;
  void alerts.quote(q);
};
live.watch(new Map([[S, true]]));
for (let i = 0; i < 150 && !last; i++) await wait(100);
assert.ok(last, '시세가 오지 않음');
const px = last.price,
  levels = Array.from({ length: 81 }, (_, i) => +(px * (1 + (i - 40) * 0.00005)).toFixed(2)).filter((x) => x !== px);
store.apply(
  levels.map((price, i) => ({
    op: 'o' + i,
    kind: 'alert',
    id: 'a' + i,
    base: 0,
    body: { id: 'a' + i, symbol: S, name: '', kind: 'price', op: 'cross', price, interval: '60', scale: 'lin', repeat: 'once', active: true }, // prettier-ignore
  })),
  'pc',
);
await wait(4000);
const [, stream] = live.streams.find(([is]) => is(S)),
  connect = stream.connect;
stream.connect = () => {}; // 다시 이어지지 못하게 막는다
const from = Date.now(),
  before = alerts.log(500).length;
stream.ws.terminate();
await wait(200);
const heard = n;
await wait(100e3);
assert.equal(n, heard, '끊긴 동안 시세가 왔다');
const during = alerts.log(500).length;
stream.connect = connect;
stream.connect();
await wait(12e3);
const to = Date.now(),
  F = alerts.log(500),
  rung = new Set(F.map((f) => +f.alert.slice(1)));
// 정답: 끊긴 동안의 실제 체결
let lo = Infinity,
  hi = -Infinity;
for (let t = from; t < to - 5000;) {
  const r = await (await fetch(`https://api.binance.com/api/v3/aggTrades?symbol=BTCUSDT&startTime=${t}&endTime=${to - 5000}&limit=1000`)).json(); // prettier-ignore
  if (!r.length) break;
  for (const x of r) ((lo = Math.min(lo, +x.p)), (hi = Math.max(hi, +x.p)));
  if (r.length < 1000) break;
  t = r.at(-1).T + 1;
}
const must = levels.map((p, i) => [p, i]).filter(([p]) => p > lo && p < hi),
  missed = must.filter(([, i]) => !rung.has(i)),
  cut = F.filter((f) => /연결이 끊겨/.test(f.detail)).length;
console.log(`끊긴 동안의 체결 ${lo}~${hi}. 그 사이의 선 ${must.length}개 가운데 놓친 것 ${missed.length}개`);
console.log(
  `끊기기 전에 울린 것 ${before}개, 끊긴 채로 울린 것 ${during - before}개, "연결이 끊겨 있던 동안"이라 적힌 것 ${cut}개`,
);
assert.equal(missed.length, 0);
assert.ok(must.length, '가격이 거의 움직이지 않아 확인하지 못했다. 다시 돌린다');
alerts.stop();
live.stop();
process.exit(0);
