/** README의 화면 사진을 만든다: node tests/reference/make_shots.mjs. 그림은 보기로 그린 것이다 */
import fs from 'node:fs';
import path from 'node:path';
import { PC, PHONE, browser, ev, open, ready, root, seen, server, wait } from '../e2e/lib.mjs';

const out = path.join(root, 'docs/images'),
  s = await server(8860),
  b = await browser();
fs.mkdirSync(out, { recursive: true });
const shot = async (name, o, dark, symbol, setup) => {
  const p = await open(b, s.url, { ...o, deviceScaleFactor: 2 }, { colorScheme: dark ? 'dark' : 'light', first: true });
  await seen(p);
  await ev(p, ([s, i]) => fibo.openSymbol(s, i), [symbol, '1W']);
  await ready(p, `${symbol}|1W`);
  await ev(p, setup);
  await wait(2500);
  await p.screenshot({ path: path.join(out, name), animations: 'disabled' });
  await p.context().close();
};
/** 실제 봉의 고점과 저점에 맞춘 채널 */
const draw = () => {
  const a = fibo.active.value,
    B = a.chart.data.bars,
    n = B.t.length,
    low = (x, y) => { let k = x; for (let i = x; i < y; i++) if (B.l[i] < B.l[k]) k = i; return k; }, // prettier-ignore
    high = (x, y) => { let k = x; for (let i = x; i < y; i++) if (B.h[i] > B.h[k]) k = i; return k; }, // prettier-ignore
    i = low(n - 100, n - 80),
    j = low(n - 48, n - 32),
    h = high(i + 25, j),
    put = (id, type, L, o) =>
      fibo.docs.put('drawing', id + a.c.symbol, {
        id: id + a.c.symbol,
        symbol: a.c.symbol,
        type,
        points: L.map(([k, p]) => ({ t: B.t[k], p })),
        style: { color: '#2f7de1', width: 1.5, dash: 0, extL: false, extR: true, fillOn: true, fill: 0.08 },
        z: 1,
        visible: true,
        locked: false,
        splitAt: 2e9,
        createdAt: 1,
        ...o,
      });
  put('channel', 'fibChannel', [[i, B.l[i]], [j, B.l[j]], [h, B.h[h]]], { levels: [0, 0.5, 1].map((v) => ({ v, color: '#2f7de1', on: true })) }); // prettier-ignore
  return [i, j, h];
};
await Promise.all([
  shot('chart-light.png', PC, false, 'US:AAPL', draw),
  shot('chart-dark.png', PC, true, 'US:MSFT', draw),
  shot('phone.png', PHONE, true, 'US:AAPL', draw),
]);
await b.close();
await s.stop();
process.exit(0);
