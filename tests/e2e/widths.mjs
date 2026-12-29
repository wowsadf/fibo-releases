/** 창 너비마다 단추가 잘리거나 화면 밖으로 나가지 않는지 본다: node tests/e2e/widths.mjs */
import { browser, open, ready, seen, server } from './lib.mjs';
const s = await server(8910),
  b = await browser(),
  bad = [],
  size = [
    [360, 740, true],
    [390, 844, true],
    [667, 375, true],
    [844, 390, true],
    [770, 900],
    [820, 1180],
    [900, 700],
    [1024, 768],
    [1100, 700],
    [1180, 820],
    [1280, 720],
    [1440, 900],
    [1920, 1080],
    [2560, 1440],
  ];
let k = 0;
try {
  await Promise.all(
    Array.from({ length: 4 }, async () => {
      while (k < size.length) {
        const [width, height, isMobile = false] = size[k++],
          p = await open(b, s.url, { viewport: { width, height }, isMobile, hasTouch: isMobile });
        await seen(p);
        // 짧은 코드와, 이름이 긴 비율 종목
        for (const [sym, panel] of ['US:PLTR', 'UPBIT:BTCKRW/BINANCE:BTCUSDT/FX:USDKRW'].flatMap((x) =>
          (isMobile ? ['none'] : ['none', 'watch']).map((y) => [x, y]),
        )) {
          await p.evaluate(
            ([symbol, panel]) => {
              fibo.active.value.set({ symbol, interval: '1D' });
              fibo.setLayout({ panel });
            },
            [sym, panel],
          );
          await ready(p, sym, 25000);
          // 이름은 서버가 알려 준 뒤에 길어진다
          await p.waitForFunction(
            (x) => document.querySelector('.sym span, .psym small')?.textContent.includes(x),
            sym === 'US:PLTR' ? '팔란티어' : '÷',
          );
          await p.waitForTimeout(250);
          const out = await p.evaluate(() => {
            const cut = (e) => {
              const r = e.getBoundingClientRect();
              if (!r.width || !r.height) return false;
              if (r.right > innerWidth + 1 || r.bottom > innerHeight + 1 || r.left < -1 || r.top < -1) return true;
              // 넘치는 것을 숨기는 부모에 가려진 단추 (스크롤되는 곳은 괜찮다)
              for (let q = e.parentElement; q; q = q.parentElement) {
                const o = getComputedStyle(q).overflowX;
                if (o === 'auto' || o === 'scroll') return false;
                if (o === 'hidden' && q.getBoundingClientRect().right < r.right - 1) return true;
              }
              return false;
            };
            return [...document.querySelectorAll('.top button, .foot button, .legend button, nav button')]
              .filter(cut)
              .map((e) => (e.ariaLabel || e.title || e.textContent).trim().slice(0, 20));
          });
          if (out.length) bad.push(`${width}×${height} ${sym.slice(0, 12)} ${panel}: ${out.join(', ')}`);
        }
        bad.push(...p.errors);
        await p.context().close();
      }
    }),
  );
} catch (e) {
  bad.push(e.message.split('\n')[0]);
}
console.log(
  bad.length ? `실패\n  ${bad.join('\n  ')}` : `통과: 너비 ${size.length}가지에서 잘린 단추 없음 (짧은 이름, 긴 이름)`,
);
await b.close();
await s.stop();
process.exit(bad.length ? 1 : 0);
