/** Test only a freshly unpacked copy, with a separate data directory and port. */
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import assert from 'node:assert/strict';
import { setTimeout as wait } from 'node:timers/promises';
import { Store } from '../server/store.ts';
import { tmp } from './tmp.ts';
import { hash } from '../scripts/update.mjs';
const dir = tmp(),
  root = path.join(dir, 'Fibo'),
  data = path.join(root, 'data'),
  env = {
    ...process.env,
    FIBO_PORT: '18973',
    FIBO_OFFLINE: '1',
    FIBO_SHORTCUT_DIR: dir,
    FIBO_TOAST: '0',
    LOCALAPPDATA: dir,
    HOME: dir,
    FIBO_ENV_FILE: path.join(root, '.env'),
    FIBO_HOST: '127.0.0.1',
  };
delete env.FIBO_DATA;
const url = 'http://127.0.0.1:' + env.FIBO_PORT + '/api/';
const boot = async () =>
  fetch(url + 'boot')
    .then((r) => r.json())
    .catch(() => null);
assert.equal(await boot(), null, 'test port busy');
assert.equal(hash(fs.readFileSync('share/Fibo.zip')), fs.readFileSync('share/Fibo.zip.sha256', 'utf8').split(' ')[0]);
assert.equal(spawnSync('tar', ['-xf', 'share/Fibo.zip', '-C', dir], { stdio: 'inherit' }).status, 0);
for (const name of ['data', '.env', '.release-key.pem', 'tests', '.git', 'scripts/release.mjs'])
  assert.ok(!fs.existsSync(path.join(root, name)));
const pack = path.join(root, 'package.json'),
  pkg = JSON.parse(fs.readFileSync(pack));
fs.writeFileSync(pack, JSON.stringify({ ...pkg, version: '0.1.0' }));
fs.writeFileSync(env.FIBO_ENV_FILE, 'FIBO_TOAST=0\n');
const db = new Store(data),
  home = db.home;
db.apply(
  [
    { op: 'o', kind: 'setting', id: 'smoke', base: 0, body: { theme: 'dark' } },
    {
      op: 'a',
      kind: 'drawing',
      id: 'trend',
      base: 0,
      body: {
        type: 'trend',
        symbol: 'US:AAPL',
        points: [
          { t: 1, p: 2 },
          { t: 3, p: 4 },
        ],
      },
    },
  ],
  'test',
);
db.close();
fs.writeFileSync(path.join(data, 'app.json'), '{"window":false}');
const launch = () =>
  assert.equal(
    spawnSync(process.execPath, ['scripts/start.mjs', '--quiet'], { cwd: root, stdio: 'inherit', env, timeout: 60000 })
      .status,
    0,
  );
const post = (route, body) => fetch(url + route, { method: 'POST', headers: { 'x-fibo': '1' }, body });
const stop = async () => {
  await post('app', '{"do":"quit"}');
  for (let i = 0; i < 100 && (await boot()); i++) await wait(100);
  await wait(400);
};
try {
  launch();
  assert.equal((await boot()).version, '0.1.0');
  const update = fs.readFileSync('share/Fibo-update.fibo');
  update[update.length - 1] ^= 1;
  assert.equal((await post('update', update)).status, 400);
  update[update.length - 1] ^= 1;
  assert.equal((await post('update', update)).status, 200);
  assert.equal((await post('app', '{"do":"restart"}')).status, 200);
  for (let i = 0; i < 180 && (await boot())?.version !== pkg.version; i++) await wait(250);
  assert.equal((await boot())?.version, pkg.version);
  // The launcher commits its active version only after checking the new server.
  for (let i = 0; i < 100 && fs.existsSync(path.join(data, 'pending.fibo')); i++) await wait(100);
  assert.ok(!fs.existsSync(path.join(data, 'pending.fibo')));
  assert.equal((await post('update', update)).status, 400);
  assert.ok((await fetch(new URL('/', url))).ok);
  await stop();
  launch();
  assert.equal((await boot()).version, pkg.version);
  if (process.platform === 'win32') assert.ok(fs.existsSync(path.join(dir, 'Programs', 'Fibo.lnk')));
} finally {
  if (await boot()) await stop();
}
const restored = new Store(data);
assert.equal(restored.home, home);
assert.equal(restored.list('setting')[0].body.theme, 'dark');
assert.equal(restored.list('drawing')[0].body.points[1].p, 4);
assert.ok(restored.listBackups().some((f) => f.name.startsWith('user-before-')));
restored.close();
assert.equal(fs.readFileSync(env.FIBO_ENV_FILE, 'utf8'), 'FIBO_TOAST=0\n');
assert.equal(fs.readFileSync(path.join(data, 'app.json'), 'utf8'), '{"window":false}');
console.log('OK: ZIP, signature, update, restart, backup, user data');
