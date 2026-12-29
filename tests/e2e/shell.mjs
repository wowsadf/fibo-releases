/** 프로그램을 켜고, 바로 가기를 만들고, 다시 켜고, 새 코드로 바꿔 켜고, 끄기 (Windows) */
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { root } from './lib.mjs';
import { tmp } from '../tmp.ts';

if (process.platform !== 'win32') {
  console.log('Windows에서만 하는 시험입니다');
  process.exit(0);
}
const dir = tmp(),
  port = 8868,
  env = {
    ...process.env,
    FIBO_DATA: path.join(dir, 'data'),
    FIBO_ENV_FILE: path.join(dir, '.env'),
    FIBO_PORT: String(port),
    FIBO_TOAST: '0',
    FIBO_SHORTCUT_DIR: dir,
  },
  u = `http://127.0.0.1:${port}/api/`,
  wait = (ms) => new Promise((r) => setTimeout(r, ms)),
  boot = () =>
    fetch(u + 'boot')
      .then((r) => r.json())
      .catch(() => null),
  app = (body) =>
    fetch(u + 'app', body && { method: 'POST', headers: { 'x-fibo': '1' }, body: JSON.stringify(body) }).then((r) =>
      r.json(),
    ),
  until = async (f, what) => {
    for (let i = 0; i < 80; i++) {
      const x = await f();
      if (x) return x;
      await wait(150);
    }
    throw new Error(`기다려도 안 됨: ${what}`);
  },
  // 창은 열지 않는다. 시험이 사용자의 화면에 창을 띄우지 않게 한다
  start = () => spawnSync(process.execPath, ['scripts/start.mjs', '--quiet'], { cwd: root, env, encoding: 'utf8' }),
  icons = () =>
    +execFileSync('powershell.exe', [
      '-NoProfile',
      '-Command',
      `@(Get-CimInstance Win32_Process -Filter "Name='powershell.exe'" | Where-Object { $_.CommandLine -match 'tray\\.ps1.*-Port ${port}' }).Count`,
    ]).toString();
let ok = false;
try {
  const a = start();
  assert.equal(a.status, 0, a.stdout + a.stderr);
  const one = await until(boot, '켜기');
  assert.ok(one.started);
  await until(icons, '시계 옆 아이콘');
  assert.match(start().stdout, /이미 켜져 있습니다/);
  assert.deepEqual(await app(), { win: true, icon: false, start: false, window: true, background: true });
  await app({ do: 'icon' });
  await app({ do: 'start', on: true });
  for (const p of ['Desktop', 'Startup']) assert.ok(fs.existsSync(path.join(dir, p, 'Fibo.lnk')), p);
  await app({ do: 'start', on: false });
  await app({ do: 'window', on: false });
  assert.deepEqual(await app(), { win: true, icon: true, start: false, window: false, background: true });
  assert.ok((await app({ do: '아무거나' })).error);
  assert.ok(
    (await fetch(u + 'app', { method: 'POST', body: '{"do":"quit"}' }).then((r) => r.json())).error,
    '머리말이 없으면 받지 않는다',
  );
  await app({ do: 'restart' });
  const two = await until(async () => {
    const b = await boot();
    return b && b.started > one.started && b;
  }, '다시 켜기');
  // 서버 코드가 더 새로우면 저장하고 새로 켠다
  const f = path.join(root, 'server', 'shell.ts'),
    was = fs.statSync(f);
  fs.utimesSync(f, was.atime, new Date(Date.now() + 5000));
  try {
    assert.match(start().stdout, /새 버전으로 다시 켭니다/);
  } finally {
    fs.utimesSync(f, was.atime, was.mtime);
  }
  assert.ok((await boot()).started > two.started);
  assert.equal(await until(async () => icons() === 1, '아이콘은 하나만 남는다'), true);
  await app({ do: 'quit' });
  await until(async () => !(await boot()), '끄기');
  await until(async () => icons() === 0, '아이콘도 사라진다');
  ok = true;
  console.log('통과: 켜기, 바로 가기, 다시 켜기, 새 버전, 끄기');
} catch (e) {
  console.log('실패', e);
  if (fs.existsSync(path.join(dir, 'data', 'fibo.log')))
    console.log(fs.readFileSync(path.join(dir, 'data', 'fibo.log'), 'utf8').slice(-800));
} finally {
  if (await boot()) await app({ do: 'quit' }).catch(() => {});
}
process.exit(ok ? 0 : 1);
