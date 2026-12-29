import { readFileSync } from 'node:fs';
import { parseYahoo } from '../shared/yahoo.ts';
import { aggregate, parseInterval, sanitize } from '../shared/bars.ts';
import { calendars } from '../shared/calendar.ts';
const raw = JSON.parse(readFileSync(new URL('./fixtures/sample-60m.json', import.meta.url)));
const cal = calendars.us;
const { bars } = parseYahoo(raw, 3600, cal, false);
const run = (name, fn) => {
  const a = [];
  for (let i = -10; i < 41; i++) {
    const t = performance.now();
    const out = fn();
    if (!out.c.length) throw Error(name);
    if (i >= 0) a.push(performance.now() - t);
  }
  a.sort((a, b) => a - b);
  console.log(name, JSON.stringify({ n: bars.t.length, p50: a[20].toFixed(3), p95: a[38].toFixed(3) }));
};
run('parseYahoo', () => parseYahoo(raw, 3600, cal, false).bars);
run('sanitize', () => sanitize(bars).bars);
run('4h', () => aggregate(bars, parseInterval('240'), cal, false));
