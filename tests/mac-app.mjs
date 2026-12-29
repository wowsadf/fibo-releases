/** Mac에서만: 배포본을 응용 프로그램으로 등록하고, 그 앱으로 실제로 켜고 끈다. 먼저 npm run share */
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import { tmp } from './tmp.ts';

assert.equal(process.platform, 'darwin', 'Mac에서 돌립니다');
const home = fs.realpathSync(tmp()),
  root = path.join(home, '내 문서', 'Fibo'), // 이름에 빈칸과 한글이 있어도 된다
  app = path.join(home, 'Applications', 'Fibo.app'),
  port = 18977,
  env = { ...process.env, HOME: home, FIBO_PORT: String(port), FIBO_OFFLINE: '1', FIBO_TOAST: '0' };
fs.mkdirSync(path.dirname(root));
fs.mkdirSync(path.join(home, '.Trash'));
execFileSync('/usr/bin/ditto', ['-x', '-k', 'share/Fibo.zip', path.dirname(root)]); // Finder가 푸는 방식
fs.accessSync(path.join(root, 'Fibo.command'), fs.constants.X_OK);
fs.mkdirSync(path.join(root, 'data'));
fs.writeFileSync(path.join(root, 'data', 'app.json'), '{"window":false}');
fs.writeFileSync(path.join(root, '.env'), `FIBO_PORT=${port}\nFIBO_OFFLINE=1\n`);

const v = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')).version,
  boot = () =>
    fetch(`http://127.0.0.1:${port}/api/boot`)
      .then((r) => r.json())
      .catch(() => null),
  until = async (f, why) => {
    for (const end = Date.now() + 30000; Date.now() < end; await wait(200)) if (await f()) return;
    assert.fail(why);
  },
  quit = async () => {
    await fetch(`http://127.0.0.1:${port}/api/app`, { method: 'POST', headers: { 'x-fibo': '1' }, body: '{"do":"quit"}' }); // prettier-ignore
    await until(async () => !(await boot()), '꺼지지 않음');
  };
const install = (ver) =>
  assert.equal(
    spawnSync('/bin/bash', [path.join(root, 'scripts/install-mac.sh'), root, process.execPath, ver], { env, stdio: 'inherit' }).status, // prettier-ignore
    0,
  );
try {
  install(v);
  execFileSync('/usr/bin/codesign', ['--verify', '--strict', app]);
  const plist = (k) => execFileSync('/usr/bin/plutil', ['-extract', k, 'raw', path.join(app, 'Contents/Info.plist')], { encoding: 'utf8' }).trim(); // prettier-ignore
  assert.equal(plist('CFBundleShortVersionString'), v);
  assert.equal(plist('CFBundleIdentifier'), 'local.fibo.desktop');
  const made = fs.statSync(app).ino;
  install(v);
  assert.equal(fs.statSync(app).ino, made, '같은 버전이면 다시 만들지 않는다');
  // 앱을 직접 켠다
  const r = spawnSync(path.join(app, 'Contents/MacOS/applet'), { env, stdio: 'inherit', timeout: 60000 });
  assert.equal(r.status, 0);
  await until(boot, '앱을 켰지만 서버가 켜지지 않음');
  assert.equal((await boot()).version, v);
  assert.ok((await fetch(`http://127.0.0.1:${port}/`)).ok);
  await quit();
  // 새 버전으로 바뀌면 옛 앱은 휴지통으로 간다
  install('99.0.0');
  assert.equal(plist('CFBundleShortVersionString'), '99.0.0');
  assert.equal(fs.readdirSync(path.join(home, '.Trash')).length, 1);
  console.log('OK: Mac 응용 프로그램 등록, 서명, 켜기, 끄기, 바꾸기');
} finally {
  if (await boot()) await quit();
}
