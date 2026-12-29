/** 배포본이 켜져 있는 동안 새 버전을 스스로 받아 바꾸는지, 창이 열려 있으면 기다리는지 실제 묶음으로 확인한다. */
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import { WebSocket } from 'ws';
import { tmp } from './tmp.ts';

const dir = tmp(),
  root = path.join(dir, 'Fibo'),
  data = path.join(root, 'data'),
  port = 18975,
  url = `http://127.0.0.1:${port}/api/`;
// GitHub 대신 share 폴더를 내준다. 서명 검증은 실제와 같다
const asked = [];
let broken = false;
const hub = http.createServer((q, r) => {
  const f = path.basename(q.url);
  asked.push(f);
  const b = fs.readFileSync(path.join('share', f));
  if (broken && f === 'fibo.gz') b[b.length - 1] ^= 1; // 내려받다 망가진 파일
  r.end(b);
});
await new Promise((ok) => hub.listen(18976, '127.0.0.1', ok));
const env = {
  ...process.env,
  FIBO_PORT: String(port),
  FIBO_SHORTCUT_DIR: dir,
  FIBO_TOAST: '0',
  LOCALAPPDATA: dir,
  HOME: dir,
  FIBO_ENV_FILE: path.join(root, '.env'),
  FIBO_HOST: '127.0.0.1',
  FIBO_UPDATE_URL: 'http://127.0.0.1:18976/',
  FIBO_UPDATE_SPEED: '60',
};
delete env.FIBO_DATA;
const boot = () =>
  fetch(url + 'boot')
    .then((r) => r.json())
    .catch(() => null);
const until = async (f, ms, why) => {
  for (const end = Date.now() + ms; Date.now() < end; await wait(150)) if (await f()) return;
  assert.fail(`${why}\n${fs.readFileSync(path.join(data, 'fibo.log'), 'utf8').slice(-800)}`);
};
assert.equal(await boot(), null, '시험 포트를 다른 프로그램이 쓰고 있음');
assert.equal(spawnSync('tar', ['-xf', 'share/Fibo.zip', '-C', dir], { stdio: 'inherit' }).status, 0);
const pack = path.join(root, 'package.json'),
  pkg = JSON.parse(fs.readFileSync(pack));
fs.writeFileSync(pack, JSON.stringify({ ...pkg, version: '0.1.0' }));
fs.mkdirSync(data);
fs.writeFileSync(path.join(data, 'app.json'), '{"window":false}');
try {
  broken = true;
  // --quiet여도 실행기는 GitHub부터 본다. 여기서는 켜져 있는 동안의 확인만 보려고 그 확인을 끈다
  const first = { ...env, FIBO_OFFLINE: '1' };
  assert.equal(
    spawnSync(process.execPath, ['scripts/start.mjs', '--quiet'], { cwd: root, env: first, stdio: 'inherit' }).status,
    0,
  );
  assert.equal((await boot()).version, '0.1.0');
  await wait(7000);
  assert.deepEqual(asked, [], '오프라인 설정이면 묻지 않음');
  await fetch(url + 'app', { method: 'POST', headers: { 'x-fibo': '1' }, body: '{"do":"quit"}' });
  await until(async () => !(await boot()), 9000, '꺼지지 않음');

  // 실행기가 실제 GitHub의 버전을 받지 않게, 뒤에서 도는 프로그램을 직접 켠다
  const { spawn } = await import('node:child_process'),
    out = fs.openSync(path.join(data, 'fibo.log'), 'a');
  spawn(process.execPath, ['server/main.ts'], {
    cwd: root,
    env: { ...env, FIBO_LAUNCH_ROOT: root, FIBO_DATA: data, FIBO_BACKGROUND: '' },
    stdio: ['ignore', out, out],
    detached: true,
    windowsHide: true,
  }).unref();
  await until(boot, 15000, '켜지지 않음');
  const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`, { origin: `http://127.0.0.1:${port}` }),
    heard = [];
  ws.on('message', (m) => heard.push(JSON.parse(m)));
  await until(() => asked.includes('fibo.gz'), 15000, '새 버전을 찾지 않음');
  await wait(1000);
  assert.equal((await boot()).update, '', '망가진 파일은 받아들이지 않음');
  assert.ok(!fs.existsSync(path.join(data, 'pending.fibo')));
  broken = false;
  await fetch(url + 'app', { method: 'POST', headers: { 'x-fibo': '1' }, body: '{"do":"quit"}' });
  await until(async () => !(await boot()), 9000, '꺼지지 않음');
  spawn(process.execPath, ['server/main.ts'], {
    cwd: root,
    env: { ...env, FIBO_LAUNCH_ROOT: root, FIBO_DATA: data, FIBO_BACKGROUND: '' },
    stdio: ['ignore', out, out],
    detached: true,
    windowsHide: true,
  }).unref();
  await until(boot, 15000, '다시 켜지지 않음');
  const w2 = new WebSocket(`ws://127.0.0.1:${port}/ws`, { origin: `http://127.0.0.1:${port}` });
  w2.on('message', (m) => heard.push(JSON.parse(m)));
  await until(async () => (await boot())?.update === pkg.version, 15000, '새 버전을 받아 두지 않음');
  assert.ok(
    heard.some((m) => m.t === 'update' && m.version === pkg.version),
    '열린 창에 알려 줌',
  );
  await wait(4000);
  assert.equal((await boot()).version, '0.1.0', '창이 열려 있으면 끊지 않음');
  const asks = asked.length;
  w2.close();
  await until(async () => (await boot())?.version === pkg.version, 40000, '창을 닫아도 바뀌지 않음');
  await until(() => !fs.existsSync(path.join(data, 'pending.fibo')), 9000, '설치가 끝나지 않음');
  await wait(7000);
  assert.equal((await boot()).version, pkg.version);
  assert.equal((await boot()).update, '', '같은 버전을 다시 받지 않음');
  assert.ok(asked.slice(asks).every((f) => f !== 'fibo.gz'));
  console.log('OK: 자동 업데이트 (망가진 파일 거부, 창이 열려 있으면 기다림, 닫으면 바뀜, 되풀이 없음)');
} finally {
  if (await boot()) await fetch(url + 'app', { method: 'POST', headers: { 'x-fibo': '1' }, body: '{"do":"quit"}' });
  await wait(1000);
  hub.close();
}
process.exit(0);
