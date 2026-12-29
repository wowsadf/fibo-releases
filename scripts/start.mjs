import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import {
  active,
  activate,
  candidate,
  snapshot,
  localPackage,
  stageRelease,
  hash,
  markFailed,
  prune,
} from './update.mjs';

// 이 파일과 update.mjs는 업데이트되지 않는다. 처음 나눠 준 ZIP의 것이 끝까지 쓰인다.
const root = path.resolve(import.meta.dirname, '..'),
  at = (...p) => path.join(root, ...p);
const read = (f) => JSON.parse(fs.readFileSync(f, 'utf8'));
if (!fs.existsSync(at('channel.json'))) await import('./run.mjs');
else {
  const env = process.env;
  env.FIBO_LAUNCH_ROOT = root;
  env.FIBO_ENV_FILE ??= at('.env');
  if (fs.existsSync(env.FIBO_ENV_FILE)) process.loadEnvFile(env.FIBO_ENV_FILE);
  const base =
    process.platform === 'darwin'
      ? path.join(os.homedir(), 'Library', 'Application Support', 'Fibo')
      : path.join(env.LOCALAPPDATA || os.homedir(), 'Fibo');
  const channel = read(at('channel.json'));
  const home = path.join(base, 'versions', hash(channel.publicKey).slice(0, 16));
  env.FIBO_DATA = path.resolve(
    root,
    env.FIBO_DATA || (fs.existsSync(at('data')) ? at('data') : path.join(base, 'data')),
  );
  if (env.FIBO_BACKUP_DIR) env.FIBO_BACKUP_DIR = path.resolve(root, env.FIBO_BACKUP_DIR);
  const run = (dir) =>
    spawnSync(process.execPath, [path.join(dir, 'scripts', 'run.mjs'), ...process.argv.slice(2)], {
      stdio: 'inherit',
      cwd: dir,
      windowsHide: true,
    }).status === 0;
  const dir = active(root, home);
  const offline = path.join(env.FIBO_DATA, 'pending.fibo');
  const local = fs.existsSync(offline);
  let next, meta;
  if ((local || (env.FIBO_OFFLINE !== '1' && env.FIBO_UPDATES !== '0')) && !process.argv.includes('--here')) {
    try {
      const v = read(path.join(dir, 'package.json')).version;
      if (local) {
        let parsed;
        try {
          parsed = localPackage(fs.readFileSync(offline), channel.publicKey, v);
        } catch (e) {
          fs.renameSync(offline, offline + '.rejected-' + Date.now());
          throw e;
        }
        const { payload, m } = parsed;
        next = stageRelease(home, payload, m);
        meta = m;
      } else next = await candidate({ ...channel, seen: (m) => (meta = m) }, home, v, console.log);
      if (next) await snapshot(env.FIBO_DATA, read(path.join(next, 'package.json')).version);
    } catch (e) {
      next = null;
      // 공개 배포를 하지 않으면 늘 404다. 받는 사람에게 알릴 일이 아니다
      if (e.message !== 'GitHub 404') console.warn('기존 버전을 사용합니다.', e.message);
    }
  }
  if (next && run(next)) {
    activate(home, next);
    if (local) fs.rmSync(offline, { force: true });
    prune(home, [next, dir]);
  } else {
    if (next && local) fs.renameSync(offline, offline + '.failed-' + Date.now());
    if (!run(dir)) process.exitCode = 1;
    else if (next) {
      // 옛 버전은 켜지는데 새 버전만 안 켜졌다. 더 새로운 버전이 나올 때까지 다시 시도하지 않는다
      markFailed(home, meta);
      prune(home, [dir]);
      console.warn(
        '새 버전 ' + meta.version + '이 켜지지 않아 이전 버전으로 돌아왔습니다. 그림과 설정은 그대로입니다.',
      );
    }
  }
}
