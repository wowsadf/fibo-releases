/** 배포본에 함께 담기는 부품의 라이선스를 모은다: node scripts/licenses.mjs → THIRD-PARTY.md */
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..'),
  L = ['preact', '@preact/signals', '@preact/signals-core', 'ws', 'hyparquet', 'uqr', '@fontsource/ibm-plex-sans-kr'];
let s =
  '# 함께 쓰는 부품의 라이선스\n\nFibo의 배포본에는 아래의 부품이 들어 있습니다. `node scripts/licenses.mjs`로 만듭니다.\n';
for (const n of L) {
  const d = path.join(root, 'node_modules', n),
    p = JSON.parse(fs.readFileSync(path.join(d, 'package.json'), 'utf8')),
    text = fs.readFileSync(path.join(d, 'LICENSE'), 'utf8').replaceAll('\r', '').trim();
  s += `\n## ${n} (${p.license})\n\n\`\`\`text\n${text}\n\`\`\`\n`;
}
fs.writeFileSync(path.join(root, 'THIRD-PARTY.md'), s);
