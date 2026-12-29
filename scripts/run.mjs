/**
 * Fibo를 켠다. Fibo.cmd나 바탕화면 아이콘을 두 번 누르는 것과 같다.
 *
 * 처음이면 필요한 것을 설치하고 화면을 만든 뒤, 서버를 뒤에서 켜고 창을 연다. 이미 켜져 있으면 창만 연다.
 *   --quiet    창을 열지 않는다 (컴퓨터를 켤 때 함께 시작)
 *   --here     뒤로 보내지 않고 이 창에서 돌린다 (서버로 옮겼을 때, 문제를 살펴볼 때)
 *   --no-open  --quiet와 같다
 */
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..'),
  at = (...p) => path.join(root, ...p),
  [major] = process.versions.node.split('.').map(Number),
  say = (s) => console.log(s),
  stop = (s) => {
    console.error(`\n${s}\n`);
    process.exit(1);
  };
process.chdir(root);
if (major < 24)
  stop(
    `Node.js 24 이상이 필요합니다. 지금은 ${process.versions.node}입니다.\nhttps://nodejs.org/ko 에서 LTS 버전을 설치한 뒤 다시 켜 주세요.`,
  );

const time = (f) => fs.statSync(f, { throwIfNoEntry: false })?.mtimeMs ?? 0;
/** 폴더 안에서 가장 늦게 고친 때 */
const newest = (d) =>
  fs.readdirSync(d, { recursive: true, withFileTypes: true }).reduce((m, e) => (e.isFile() ? Math.max(m, time(path.join(e.parentPath, e.name))) : m), 0); // prettier-ignore

// 1. 부품 설치 (처음이거나 목록이 바뀌었을 때)
const managed = !!process.env.FIBO_LAUNCH_ROOT;
const needsInstall = () => {
  if (time(at('node_modules', '.package-lock.json')) >= time(at('package-lock.json'))) return false;
  const pkg = JSON.parse(fs.readFileSync(at('package.json'), 'utf8')),
    lock = JSON.parse(fs.readFileSync(at('package-lock.json'), 'utf8'));
  return Object.keys({ ...pkg.dependencies, ...pkg.devDependencies }).some((name) => {
    const file = at('node_modules', name, 'package.json');
    return (
      !fs.existsSync(file) ||
      JSON.parse(fs.readFileSync(file, 'utf8')).version !== lock.packages['node_modules/' + name]?.version
    );
  });
};
if (!managed && needsInstall()) {
  say('필요한 부품을 설치합니다. 처음 한 번만 1~2분 걸립니다.');
  const r = spawnSync('npm ci --no-audit --no-fund', { stdio: 'inherit', shell: true });
  if (r.status !== 0) stop('부품을 설치하지 못했습니다. 인터넷 연결을 확인하고 다시 켜 주세요.');
}
// 2. 화면 만들기 (처음이거나 코드가 바뀌었을 때)
const source = Math.max(
  newest(at('web')),
  newest(at('shared')),
  ...['index.html', 'vite.config.ts', 'package.json'].map((f) => time(at(f))),
);
const dist = path.resolve(root, process.env.FIBO_DIST ?? 'dist');
if (!managed && time(path.join(dist, 'index.html')) < source) {
  say('화면을 만듭니다.');
  const r = spawnSync(
    process.execPath,
    [at('node_modules', 'vite', 'bin', 'vite.js'), 'build', '--logLevel', 'warn', '--outDir', dist, '--emptyOutDir'],
    {
      stdio: 'inherit',
    },
  );
  if (r.status !== 0) stop('화면을 만들지 못했습니다. 위에 나온 내용을 확인해 주세요.');
}

// 3. 켜기
const envFile = process.env.FIBO_ENV_FILE ?? at('.env');
if (fs.existsSync(envFile)) process.loadEnvFile(envFile);
const ownVersion = JSON.parse(fs.readFileSync(at('package.json'), 'utf8')).version;
if (
  (managed || process.env.FIBO_SHORTCUT_DIR || (!process.env.FIBO_DATA && !process.argv.includes('--here'))) &&
  process.platform === 'win32'
) {
  const { register } = await import('../server/shell.ts');
  await register().catch((e) => say(e.message));
}
if (managed && process.platform === 'darwin' && !process.argv.includes('--quiet') && !process.env.FIBO_SHORTCUT_DIR) {
  const r = spawnSync(
    '/bin/bash',
    [at('scripts', 'install-mac.sh'), process.env.FIBO_LAUNCH_ROOT, process.execPath, ownVersion],
    { stdio: 'inherit' },
  );
  if (r.status !== 0) say('응용 프로그램 등록 실패. Fibo.command로 실행할 수 있습니다.');
}
const has = (x) => process.argv.includes(x),
  quiet = has('--quiet') || has('--no-open'),
  here = has('--here') || (process.platform !== 'win32' && !(managed && process.platform === 'darwin')),
  port = Number(process.env.FIBO_PORT ?? 8790),
  url = `http://localhost:${port}`,
  wait = (ms) => new Promise((r) => setTimeout(r, ms)),
  /** 켜져 있으면 언제 켰는지까지. 401도 켜져 있다는 뜻이다(연결 코드를 요구하는 설정) */
  alive = () =>
    fetch(`http://127.0.0.1:${port}/api/boot`, { signal: AbortSignal.timeout(1500) })
      .then(async (r) => (r.status === 401 ? {} : r.ok ? await r.json() : null))
      .then((j) => (j && !('version' in j) && Object.keys(j).length ? null : j))
      .catch(() => null),
  gone = async () => {
    for (let i = 0; i < 60; i++) {
      if (!(await alive())) return true;
      await wait(250);
    }
    return false;
  },
  open = async () => {
    if (quiet) return;
    const { openWindow } = await import('../server/shell.ts');
    openWindow(url);
  };
if (has('--after') && !(await gone())) stop('이전 서버가 아직 종료되지 않았습니다');
let on = await alive();
// 코드가 켜 둔 것보다 새로우면 저장하고 새로 켠다
const code = Math.max(newest(at('server')), newest(at('shared')), time(at('package-lock.json')));
if (on?.started && (managed ? on.version !== ownVersion : on.started < code)) {
  say('새 버전으로 다시 켭니다.');
  await fetch(`http://127.0.0.1:${port}/api/app`, {
    method: 'POST',
    headers: { 'x-fibo': '1', 'content-type': 'application/json' },
    body: '{"do":"quit"}',
  }).catch(() => {});
  if (await gone()) on = null;
  else if (managed) stop('이전 버전을 종료한 뒤 다시 실행해 주세요');
} else if (on?.version && !on.started)
  say('\n예전 버전의 Fibo가 켜져 있습니다. 그 검은 창을 닫고 다시 켜면 새 버전이 됩니다.\n');
if (on) {
  say(`Fibo가 이미 켜져 있습니다: ${url}`);
  await open();
  // 예전 버전이면 안내를 읽을 수 있게 창을 남긴다 (Fibo.cmd가 멈춰 기다린다)
  setTimeout(() => process.exit(on.started ? 0 : 1), 300);
} else if (here) {
  await import('../server/main.ts');
  for (let i = 0; i < 100 && !(await alive()); i++) await wait(100);
  say('\n이 창을 닫으면 Fibo가 꺼지고 알림도 멈춥니다. 그림은 이미 저장돼 있습니다.\n');
  await open();
} else {
  // 뒤에서 켠다. 이 창도, 브라우저도 닫아도 계속 돌며 알림을 확인한다
  const data = path.resolve(root, process.env.FIBO_DATA ?? 'data'),
    file = path.join(data, 'fibo.log');
  fs.mkdirSync(data, { recursive: true });
  if ((fs.statSync(file, { throwIfNoEntry: false })?.size ?? 0) > 2e6) fs.renameSync(file, file + '.1');
  const out = fs.openSync(file, 'a'),
    p = spawn(process.execPath, [at('server', 'main.ts')], {
      cwd: root,
      detached: true,
      windowsHide: true,
      stdio: ['ignore', out, out],
      env: { ...process.env, FIBO_BACKGROUND: '1' },
    });
  let dead = false;
  p.on('exit', () => (dead = true));
  for (let i = 0; i < 200 && !dead && !(on = await alive()); i++) await wait(100);
  if (!on || (managed && on.version && on.version !== ownVersion))
    stop(`Fibo를 켜지 못했습니다. 이유는 ${file} 의 끝에 있습니다.\n\n${fs.readFileSync(file, 'utf8').slice(-600)}`);
  p.unref();
  if (process.platform === 'darwin') say('Fibo를 켰습니다. 이 창은 닫아도 됩니다. 종료는 설정 → 열고 닫기에서 합니다.');
  else say(`\nFibo를 켰습니다: ${url}\n이 창은 닫아도 됩니다. 끄려면 시계 옆의 Fibo 아이콘을 누르세요.\n`);
  await open();
  setTimeout(() => process.exit(0), 400);
}
