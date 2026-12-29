/** 그리기 도구 전부를 실제로 그려 한 장에 모은다 */
import { browser, open, root, server } from './lib.mjs';
const s = await server(8860),
  b = await browser(),
  p = await open(b, s.url, { viewport: { width: 460, height: 420 }, deviceScaleFactor: 1 }, { userAgent: undefined });
await p.evaluate(() => {
  fibo.setSetting({ seenHelp: true, grid: false });
  fibo.active.value.set({ interval: '1D', uses: [] });
});
await p.waitForFunction(() => fibo.active.value.shownKey === 'US:PLTR|1D|false');
const names = process.argv.slice(2);
const T = (await p.evaluate(() => Object.keys(fibo.TOOLS))).filter((t) => !names.length || names.includes(t)),
  img = [],
  box = await p.evaluate(() => {
    const r = document.querySelector('.host').getBoundingClientRect();
    return { x: r.x, y: r.y, width: r.width, height: r.height };
  });
for (const t of T) {
  const bad = await p.evaluate((t) => {
    const f = fibo,
      c = f.active.value.chart,
      B = c.data.bars,
      n = c.last,
      tl = f.TOOLS[t],
      N = tl.n > 0 ? tl.n : 6,
      xs = [70, 8, 38, 20, 52, 30, 60],
      ys = [0.9, 1.05, 0.95, 1.08, 0.9, 1.02, 0.94];
    for (const d of f.docs.list('drawing')) f.docs.del('drawing', d.id);
    const I =
      N === 1
        ? [35]
        : N === 2
          ? [66, 14]
          : N === 3
            ? [66, 20, 44]
            : Array.from({ length: N }, (_, k) => 72 - Math.round((k * 62) / (N - 1)));
    const base = B.c[n - 40];
    const points = I.map((k, j) => ({
      t: B.t[n - k],
      p: +(base * [0.86, 1.02, 0.92, 1.04, 0.9, 1.0, 0.88][j]).toFixed(2),
    }));
    c.space = 4;
    c.right = n + 14;
    c.tool = t;
    c.toolStyle = {};
    const d = c.newDrawing(points, c.main);
    c.tool = null;
    d.id = 'x' + t;
    if (tl.opts?.includes('text')) d.text = d.text ?? '글';
    try {
      f.docs.put('drawing', d.id, d);
      c.select(null);
      c.flush();
    } catch (e) {
      return e.message;
    }
    return '';
  }, t);
  await p.waitForTimeout(60);
  if (bad || p.errors.length) {
    console.log(t, bad, p.errors.splice(0));
  }
  img.push([
    t,
    (await p.screenshot({ clip: { ...box, y: box.y, height: Math.min(box.height, 300) } })).toString('base64'),
  ]);
}
const q = await b.newPage({ viewport: { width: 1900, height: 1000 } });
await q.setContent(
  `<body style="margin:0;background:#666;display:grid;grid-template-columns:repeat(${T.length > 12 ? 8 : 4},1fr);gap:5px;font:11px sans-serif;color:#fff">${img.map(([t, d]) => `<div>${t}<img style="width:100%;display:block" src="data:image/png;base64,${d}"></div>`).join('')}</body>`,
);
await q.screenshot({ path: `${root}/.cache/shots/tools.png`, fullPage: true });
await b.close();
await s.stop();
process.exit(0);
