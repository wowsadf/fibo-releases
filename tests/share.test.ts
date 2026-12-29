import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
// @ts-expect-error 타입이 없는 스크립트
import { pick, readme, zip } from '../scripts/share.mjs';

const root = path.resolve(import.meta.dirname, '..');
test('남에게 줄 묶음에는 내 자료, 비밀 값, 내 TradingView 그림이 든 시험 자료가 없다', () => {
  const L: string[] = pick();
  for (const f of [
    'Fibo.command',
    'Fibo.cmd',
    'package-lock.json',
    'server/main.ts',
    'web/main.tsx',
    'scripts/start.mjs',
  ])
    assert.ok(L.includes(f), f);
  assert.deepEqual(
    L.filter((f) => /^(data|tests|share|dist|\.cache|\.claude|\.git)\/|^\.env$|\.(db|log|zip|html)$/.test(f)),
    ['index.html'],
  );
  assert.deepEqual(
    L.filter((f) => f.startsWith('docs/')),
    ['docs/guide.md', 'docs/markets.md'],
  );
});
test('묶음의 설명서는 묶음에 없는 파일을 가리키지 않는다', () => {
  const L: string[] = pick(),
    s: string = readme(fs.readFileSync(path.join(root, 'docs/guide.md'), 'utf8'));
  for (const [, to] of s.matchAll(/\]\((?!https?:)([^)#]+)/g)) assert.ok(L.includes(to), to);
  assert.doesNotMatch(s, /tests\/|progress\.md|npm run share|npm test/);
});
test('맥에서 두 번 눌러 켤 파일에 실행 권한이 있고 줄 끝이 LF다', () => {
  const b: Buffer = zip([{ name: 'a/x.command', data: Buffer.from('hi'), time: Date.now(), run: true }]),
    i = b.indexOf('PK\x01\x02', 0, 'latin1');
  assert.equal(b[i + 5], 3);
  assert.equal(b.readUInt32LE(i + 38) >>> 16, 0o100755);
  assert.ok(!fs.readFileSync(path.join(root, 'Fibo.command')).includes(13));
});
