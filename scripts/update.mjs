import fs from 'node:fs';
import path from 'node:path';
import { createHash, verify } from 'node:crypto';
import { gunzipSync } from 'node:zlib';
import { DatabaseSync, backup } from 'node:sqlite';

export const hash = (b) => createHash('sha256').update(b).digest('hex');
export function version(s) {
  if (typeof s !== 'string' || !/^(0|[1-9]\d{0,4})\.(0|[1-9]\d{0,4})\.(0|[1-9]\d{0,4})$/.test(s))
    throw Error('버전 형식 오류');
  return s.split('.').reduce((v, x) => v * 100000 + Number(x), 0);
}
const json = (file) => JSON.parse(fs.readFileSync(file, 'utf8'));
export function check(m, key, current) {
  if (
    !/^[a-f0-9]{64}$/.test(m.sha256) ||
    !verify(null, Buffer.from('fibo-v1 ' + m.version + ' ' + m.sha256), key, Buffer.from(m.signature, 'base64'))
  )
    throw Error('업데이트 서명 오류');
  return version(m.version) > version(current);
}
export function unpack(dir, payload, m) {
  if (hash(payload) !== m.sha256) throw Error('업데이트 해시 오류');
  const files = JSON.parse(gunzipSync(payload, { maxOutputLength: 96 * 1024 * 1024 }));
  const names = new Set();
  for (const [name, content] of files) {
    if (
      !/^(?:package\.json|(?:dist|scripts|server|shared|cloud|web\/public|node_modules)\/[a-zA-Z0-9_@.\/-]+)$/.test(
        name,
      ) ||
      name.split('/').some((p) => !p || p.endsWith('.') || /^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(p)) ||
      names.has(name.toLowerCase())
    )
      throw Error('허용되지 않은 업데이트 경로');
    names.add(name.toLowerCase());
    const f = path.join(dir, name);
    fs.mkdirSync(path.dirname(f), { recursive: true });
    fs.writeFileSync(f, Buffer.from(content, 'base64'), { flag: 'wx' });
  }
  for (const f of ['dist/index.html', 'server/main.ts', 'scripts/run.mjs'])
    if (!names.has(f)) throw Error('업데이트 필수 파일 누락');
  if (json(path.join(dir, 'package.json')).version !== m.version) throw Error('버전 불일치');
}
async function download(url, max, timeout) {
  const r = await fetch(url, { signal: AbortSignal.timeout(timeout) });
  if (!r.ok) throw Error('GitHub ' + r.status);
  const chunks = [];
  let n = 0;
  for await (const chunk of r.body) {
    n += chunk.length;
    if (n > max) throw Error('업데이트 크기 초과');
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}
// 새 버전을 별도 폴더에서 먼저 시작하고 정상 기동한 뒤에만 다음 시작 위치를 전환한다.
export async function candidate(channel, home, current, say = () => {}) {
  const url = 'https://github.com/' + channel.repo + '/releases/latest/download/';
  const m = JSON.parse(await download(url + 'fibo.json', 4096, 4500));
  if (!check(m, channel.publicKey, current) || failed(home) === m.sha256) return;
  channel.seen?.(m);
  say('새 버전 ' + m.version + '을 받습니다. 잠시만 기다려 주세요.');
  const payload = await download(url + 'fibo.gz', 32 * 1024 * 1024, 180000);
  return stageRelease(home, payload, m);
}
export function localPackage(buffer, key, current) {
  const i = buffer.indexOf(10);
  if (i < 1 || i > 4096 || buffer.length > 34 * 1024 * 1024) throw Error('업데이트 파일 형식 오류');
  const m = JSON.parse(buffer.subarray(0, i)),
    payload = buffer.subarray(i + 1);
  if (!check(m, key, current)) throw Error('현재 버전보다 높은 버전만 설치할 수 있습니다');
  if (hash(payload) !== m.sha256) throw Error('업데이트 해시 오류');
  return { payload, m };
}
export function stageRelease(home, payload, m) {
  fs.mkdirSync(home, { recursive: true });
  const stage = fs.mkdtempSync(path.join(home, 'v' + m.version + '-'));
  try {
    unpack(stage, payload, m);
    return stage;
  } catch (e) {
    fs.rmSync(stage, { recursive: true, force: true });
    throw e;
  }
}
/** 이 컴퓨터에서 켜지지 않은 버전. 기억해 두지 않으면 켤 때마다 다시 받고, 켜 둔 Fibo를 끄고, 또 실패한다 */
export function failed(home) {
  try {
    return json(path.join(home, 'failed.json')).sha256;
  } catch {
    return '';
  }
}
export const markFailed = (home, m) =>
  fs.writeFileSync(path.join(home, 'failed.json'), JSON.stringify({ version: m.version, sha256: m.sha256 }));
/** 쓰지 않는 옛 버전을 치운다. 바로 앞 버전은 남긴다 */
export function prune(home, keep) {
  const names = new Set(keep.map((d) => path.basename(d)));
  for (const e of fs.readdirSync(home, { withFileTypes: true }))
    if (e.isDirectory() && /^v\d+\.\d+\.\d+-[\w-]+$/.test(e.name) && !names.has(e.name))
      try {
        fs.rmSync(path.join(home, e.name), { recursive: true, force: true });
      } catch {
        /* 아직 쓰는 중이면 다음에 치운다 */
      }
}
export async function snapshot(data, ver) {
  const f = path.join(data, 'user.db');
  if (!fs.existsSync(f)) return;
  const db = new DatabaseSync(f, { readOnly: true });
  try {
    const dir = path.join(data, 'backups');
    fs.mkdirSync(dir, { recursive: true });
    const file = path.join(dir, 'user-before-' + ver + '-' + Date.now() + '.db');
    await backup(db, file);
    const copy = new DatabaseSync(file, { readOnly: true });
    try {
      if (copy.prepare('PRAGMA integrity_check').get().integrity_check !== 'ok') throw Error('백업 무결성 오류');
    } finally {
      copy.close();
    }
  } finally {
    db.close();
  }
}
export function active(root, home) {
  const pointer = path.join(home, 'active.json');
  if (!fs.existsSync(pointer)) return root;
  try {
    const { folder } = json(pointer);
    const match = /^v(\d+\.\d+\.\d+)-[\w-]+$/.exec(folder);
    if (!match) throw Error('업데이트 경로 오류');
    const dir = path.join(home, folder);
    if (version(match[1]) <= version(json(path.join(root, 'package.json')).version)) return root;
    if (json(path.join(dir, 'package.json')).version !== match[1]) throw Error('업데이트 버전 불일치');
    for (const name of ['scripts/run.mjs', 'server/main.ts', 'dist/index.html']) fs.accessSync(path.join(dir, name));
    return dir;
  } catch (e) {
    console.warn('설치된 업데이트를 읽지 못해 최초 배포본으로 실행합니다.', e.message);
    return root;
  }
}
export function activate(home, dir) {
  const f = path.join(home, 'active.json'),
    tmp = f + '.' + process.pid;
  fs.writeFileSync(tmp, JSON.stringify({ folder: path.basename(dir) }), { flag: 'wx' });
  fs.renameSync(tmp, f);
}
