/** 성능: 그림이 많은 상태에서 실제 화면의 프레임, 종목 전환, 첫 화면 */
import fs from 'node:fs';
import { PC, PHONE, browser, open, root, server } from './lib.mjs';
const s = await server(8850),
  b = await browser(),
  out = [];
for (const [name, o, slow] of [
  ['컴퓨터', PC, 1],
  ['휴대폰 (CPU 4배 느리게)', PHONE, 4],
]) {
  const p = await open(b, s.url, o);
  const cdp = await p.context().newCDPSession(p);
  if (slow > 1) await cdp.send('Emulation.setCPUThrottlingRate', { rate: slow });
  const first = await p.evaluate(() => {
    const n = performance.getEntriesByType('navigation')[0];
    return Math.round(
      performance.getEntriesByName('first-contentful-paint')[0]?.startTime ?? n.domContentLoadedEventEnd,
    );
  });
  await p.evaluate(() => {
    const f = fibo,
      a = f.active.value;
    f.setSetting({ seenHelp: true });
    a.set({ interval: '1D' });
  });
  await p.waitForFunction(() => fibo.active.value.shownKey === 'US:PLTR|1D|false');
  const r = await p.evaluate(async () => {
    const f = fibo,
      a = f.active.value,
      c = a.chart,
      n = c.last,
      B = a.s.bars,
      L = [];
    for (const i of ['bb', 'ichi', 'rsi', 'macd']) f.addIndicator(i);
    for (let i = 0; i < 100; i++) {
      const k = 50 + ((i * 137) % (n - 200)),
        t = i % 2 ? 'trend' : 'fibChannel',
        lv = [0, 0.5, 1, 1.5, 2, 2.5, 3].map((v) => ({ v, color: '#2f74b5', on: true }));
      L.push({
        kind: 'drawing',
        id: 'p' + i,
        body: {
          id: 'p' + i,
          symbol: 'US:PLTR',
          type: t,
          points: [
            [k, B.c[k]],
            [k + 90, B.c[k + 90]],
            [k + 30, B.c[k + 30] * 0.8],
          ]
            .slice(0, t === 'trend' ? 2 : 3)
            .map(([i, p]) => ({ t: B.t[i], p })),
          style: { color: '#c8503f', width: 1, dash: 0, extL: t !== 'trend', extR: true },
          levels: t === 'trend' ? undefined : lv,
          z: i,
          visible: true,
          locked: false,
          splitAt: 2e9,
          createdAt: i,
        },
      });
    }
    f.docs.write(L);
    await new Promise((r) => setTimeout(r, 700));
    const cost = [];
    let t0 = performance.now(),
      frames = 0;
    await new Promise((done) => {
      const step = () => {
        c.pan(frames % 200 < 100 ? 6 : -6);
        c.zoom(frames % 100 < 50 ? 1.01 : 1 / 1.01, 400);
        frames++;
        requestAnimationFrame(() => {
          cost.push(c.cost);
          if (performance.now() - t0 < 3000) step();
          else done();
        });
      };
      step();
    });
    const fps = frames / ((performance.now() - t0) / 1000);
    cost.sort((a, b) => a - b);
    const sw = [];
    await Promise.all(['NVDA', 'TSLA', 'AAPL', 'QQQ'].map((x) => f.market.load('US:' + x, '1D')));
    for (const x of ['NVDA', 'TSLA', 'AAPL', 'QQQ', 'PLTR']) {
      const q = performance.now();
      f.openSymbol('US:' + x);
      while (a.shownKey.split('|')[0] !== 'US:' + x) await new Promise((r) => setTimeout(r));
      c.flush();
      sw.push(performance.now() - q);
    }
    return {
      fps,
      p50: cost[cost.length >> 1],
      p95: cost[Math.floor(cost.length * 0.95)],
      sw: Math.max(...sw),
      bars: n + 1,
    };
  });
  out.push({
    화면: name,
    '첫 화면 ms': first,
    봉: r.bars,
    그림: 100,
    지표: 5,
    '초당 프레임': Math.round(r.fps),
    '한 장 중간값 ms': +r.p50.toFixed(2),
    '95% ms': +r.p95.toFixed(2),
    '종목 전환 최대 ms': Math.round(r.sw),
  });
  if (p.errors.length) console.log(p.errors);
  await p.context().close();
}
console.table(out);
fs.writeFileSync(`${root}/docs/evidence-perf.json`, JSON.stringify(out, null, 1));
await b.close();
await s.stop();
process.exit(0);
