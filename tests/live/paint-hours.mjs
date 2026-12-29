// npm install --prefix .cache @napi-rs/canvas@1.2.1
import { createCanvas } from '../../.cache/node_modules/@napi-rs/canvas/index.js';
import { Chart } from '../../web/engine/chart.ts';
import { PALETTES } from '../../web/theme.ts';
import { Market } from '../../server/market.ts';
import { parseInterval, aggregate } from '../../shared/bars.ts';
import { calendars } from '../../shared/calendar.ts';
import { TimeAxis } from '../../shared/timeaxis.ts';
import assert from 'node:assert/strict';
import fs from 'node:fs';
const noop = () => {};
globalThis.window = globalThis;
globalThis.matchMedia = () => ({ addEventListener: noop, removeEventListener: noop });
globalThis.document = { createElement: () => Object.assign(createCanvas(100, 100), { style: {}, remove: noop }) };
globalThis.requestAnimationFrame = () => 1;
globalThis.cancelAnimationFrame = noop;
globalThis.ResizeObserver = class {
  observe() {}
  disconnect() {}
};
const host = {
  getBoundingClientRect: () => ({ width: 1250, height: 640 }),
  append: noop,
  addEventListener: noop,
  removeEventListener: noop,
};
const db = new Market(process.env.FIBO_HOURS_TEST_DIR),
  cal = calendars.us;
let rendered = 0;
for (const symbol of ['US:AAPL', 'US:NVDA', 'US:PLTR'])
  for (const n of [1, 2, 3, 4, 6, 8, 12])
    for (const dpr of [1, 2]) {
      globalThis.devicePixelRatio = dpr;
      const iv = parseInterval(String(n * 60)),
        bars = aggregate(db.peek(symbol, '60m').bars, iv, cal, false);
      const axis = new TimeAxis(bars.k, bars.t, iv, cal, false);
      const ch = new Chart(host, PALETTES.light, false, axis, new Proxy({}, { get: () => noop }));
      try {
        ch.setData({ bars, axis, symbol, live: false, digits: 2, ext: false, splits: [] }, 'home');
        const pivot = bars.t.findIndex((t) => t >= Date.parse('2024-02-01') / 1000);
        assert.ok(pivot > 45);
        ch.show(pivot - 45, pivot + 12);
        ch.flush();
        const layer = ch.layers[0],
          ctx = layer.getContext('2d');
        const colors = ch.colors.map((c) => parseInt(c.slice(1), 16));
        assert.equal(layer.width, 1250 * dpr);
        for (let i = pivot - 42; i < pivot + 10; i++) {
          const x = Math.round(ch.X(i) * dpr),
            p = ctx.getImageData(x - 1, 0, 3, Math.ceil(ch.main.h * dpr)).data;
          let hit = false;
          for (let j = 0; j < p.length; j += 4)
            if (colors.includes((p[j] << 16) | (p[j + 1] << 8) | p[j + 2])) {
              hit = true;
              break;
            }
          assert.ok(hit, symbol + ' ' + n + 'h ' + i + ' ' + new Date(bars.t[i] * 1000).toISOString());
          rendered++;
        }
        if (symbol === 'US:AAPL' && n === 4 && dpr === 1)
          fs.writeFileSync('.cache/aapl-4h.png', layer.toBuffer('image/png'));
        for (const kind of ['markers', 'ohlc4', 'hl2']) {
          ch.o.kind = kind;
          ch.flush();
        }
      } finally {
        ch.destroy();
      }
    }
db.close();
console.log('Verified candle pixels', rendered);
