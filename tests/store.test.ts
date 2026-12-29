import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { Store, type Op } from '../server/store.ts';
import { tmp } from './tmp.ts';

const dir = () => tmp();
const d = (p: number) => ({
  symbol: 'US:PLTR',
  type: 'trend',
  points: [
    { t: 1, p },
    { t: 2, p },
  ],
});
const op = (id: string, base: number, body: any, n = Math.random().toString(36)): Op => ({
  op: n,
  kind: 'drawing',
  id,
  base,
  body,
});

test('저장, 중복 전송, 지움, 이력에서 되살리기', () => {
  const s = new Store(dir()),
    a = op('a', 0, d(1), 'same');
  assert.equal(s.apply([a], 'pc')[0].status, 'ok');
  assert.equal(s.apply([a], 'pc')[0].status, 'dup');
  assert.equal(s.list('drawing').length, 1);
  s.apply([op('a', 1, d(2))], 'pc');
  s.apply([{ op: 'x', kind: 'drawing', id: 'a', base: 2, deleted: true }], 'pc');
  assert.equal(s.list('drawing').length, 0);
  assert.equal(s.trash('US:PLTR')[0].body.points[0].p, 2);
  assert.deepEqual(
    s.history('drawing', 'a').map((h) => h.rev),
    [3, 2, 1],
  );
  s.close();
});
test('두 기기가 동시에 고치면 충돌을 알리고 양쪽 내용을 모두 보관한다', () => {
  const s = new Store(dir());
  s.apply([op('a', 0, d(1))], 'pc');
  s.apply([op('a', 1, d(2))], 'pc');
  const r = s.apply([op('a', 1, d(3))], '휴대폰');
  assert.equal(r[0].status, 'conflict');
  assert.deepEqual(
    s.history('drawing', 'a').map((h) => h.body.points[0].p),
    [3, 2, 1],
  );
  s.close();
});
test('잘못된 자료는 거절하고 나머지는 저장한다', () => {
  const s = new Store(dir()),
    r = s.apply(
      [
        op('../x', 0, d(1)),
        op('n', 0, { symbol: 'US:A', points: [{ t: NaN, p: 1 }] }),
        { op: 'k', kind: 'evil' as any, id: 'a', base: 0, body: {} },
        op('ok', 0, d(1)),
      ],
      'pc',
    );
  assert.deepEqual(
    r.map((x) => x.status),
    ['rejected', 'rejected', 'rejected', 'ok'],
  );
  s.close();
});
test('자료 파일이 망가지면 원본을 보관하고 최근 백업으로 복구한다', async () => {
  const p = dir(),
    s = new Store(p);
  s.apply([op('a', 0, d(1))], 'pc');
  const home = s.home;
  await s.backup();
  s.close();
  const again = new Store(p);
  assert.equal(again.home, home, '다시 켜도 같은 자료다');
  again.close();
  fs.writeFileSync(path.join(p, 'user.db'), 'x'.repeat(9000));
  for (const x of ['-wal', '-shm']) fs.rmSync(path.join(p, 'user.db' + x), { force: true });
  const z = new Store(p);
  assert.match(z.recovery!, /백업으로 복구/);
  assert.notEqual(z.home, home, '되돌아간 자료임을 화면이 알 수 있다');
  assert.equal(z.list('drawing').length, 1);
  assert.ok(fs.readdirSync(p).some((n) => n.startsWith('손상보관')));
  z.close();
});
test('백업 파일 하나로 다른 컴퓨터에 옮기고, 변조된 파일은 거절한다', async () => {
  const a = new Store(dir()),
    b = new Store(dir());
  a.apply(
    Array.from({ length: 300 }, (_, i) => op('d' + i, 0, d(i))),
    'pc',
  );
  a.apply([{ op: 'z', kind: 'drawing', id: 'd5', base: 1, deleted: true }], 'pc');
  const f = JSON.parse(JSON.stringify(a.exportFile()));
  b.apply([op('mine', 0, d(7))], 'pc');
  assert.deepEqual(await b.restore(Store.verify(f), 'merge', true), { add: 299, update: 0, keep: 1, remove: 0 });
  assert.equal(b.list('drawing').length, 1);
  await b.restore(Store.verify(f), 'merge', false);
  assert.equal(b.list('drawing').length, 300);
  assert.deepEqual(await b.restore(Store.verify(f), 'merge', false), { add: 0, update: 0, keep: 300, remove: 0 });
  await b.restore(Store.verify(f), 'replace', false);
  assert.equal(b.list('drawing').length, 299);
  assert.equal(b.trash()[0].id, 'mine');
  f.docs[3].body.points[0].p = 999;
  assert.throws(() => Store.verify(f), /검사값/);
  assert.throws(() => Store.verify({}), /백업 파일이 아닙니다/);
  a.close();
  b.close();
});
test('저장 도중 프로그램이 강제로 꺼져도 "저장됨"으로 답한 그림은 모두 남는다', async () => {
  const p = dir(),
    code = `import {Store} from ${JSON.stringify(new URL('../server/store.ts', import.meta.url).href)};const s=new Store(process.argv[1]);for(let i=0;;i++){s.apply([{op:'o'+i,kind:'drawing',id:'d'+i,base:0,body:${JSON.stringify(d(1))}}],'pc');process.stdout.write(i+'\\n')}`;
  const log = path.join(p, 'ack.txt'),
    fd = fs.openSync(log, 'w');
  const c = spawn(process.execPath, ['--input-type=module', '-e', code, p], { stdio: ['ignore', fd, 'inherit'] });
  fs.closeSync(fd);
  // 켜지는 데 걸리는 시간은 컴퓨터마다 다르다. 쉰 개를 저장한 것을 본 뒤, 저장이 이어지는 도중에 끈다
  const count = () => fs.readFileSync(log, 'utf8').split('\n').length - 1;
  for (let i = 0; i < 600 && count() < 50; i++) await new Promise((r) => setTimeout(r, 50));
  c.kill('SIGKILL');
  await new Promise((r) => c.once('exit', r));
  const acked = fs.readFileSync(log, 'utf8').trimEnd().split('\n').length,
    s = new Store(p),
    n = s.list('drawing').length;
  console.log(`  강제 종료 전 저장 확인 ${acked}개, 다시 열었을 때 ${n}개`);
  assert.ok(acked >= 50, `저장이 너무 느려 확인하지 못함: ${acked}개`);
  assert.ok(n >= acked, `저장됨이라고 답한 ${acked}개 가운데 ${n}개만 남음`);
  assert.equal(s.recovery, null);
  s.close();
});
