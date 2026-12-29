/** 캡처 여러 장을 한 장으로 모은다: node tests/e2e/sheet.mjs 결과 너비 이름… */
import fs from 'node:fs';
import { browser, root } from './lib.mjs';
const [out, w, ...L] = process.argv.slice(2),
  b = await browser(),
  p = await b.newPage({ viewport: { width: 1600, height: 900 } }),
  img = L.map(
    (n) =>
      `<img style="width:${w}px" src="data:image/png;base64,${fs.readFileSync(`${root}/.cache/shots/${n}.png`, 'base64')}">`,
  ).join('');
await p.setContent(
  `<body style="margin:0;display:inline-flex;gap:14px;background:#777;padding:8px;flex-wrap:nowrap">${img}</body>`,
);
await (await p.$('body')).screenshot({ path: `${root}/.cache/shots/${out}.png` });
await b.close();
