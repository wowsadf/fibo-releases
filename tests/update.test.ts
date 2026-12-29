import { test } from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPairSync, sign } from 'node:crypto';
import { gzipSync } from 'node:zlib';
import path from 'node:path';
import fs from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmp } from './tmp.ts';
// @ts-expect-error 실행기는 TypeScript 없이도 돌아야 해서 타입이 없다
import * as U from '../scripts/update.mjs';

const { hash, check, version, active, activate, candidate, localPackage, markFailed, stageRelease } = U;

const { privateKey, publicKey } = generateKeyPairSync('ed25519');
function make(v: string, extra: string[] = [], run = '') {
  const files = [
    'package.json',
    'scripts/run.mjs',
    'server/main.ts',
    'dist/index.html',
    'node_modules/ws/package.json',
    'node_modules/hyparquet/package.json',
    ...extra,
  ];
  const payload = gzipSync(
    JSON.stringify(
      files.map((f) => [
        f,
        Buffer.from(run && f === 'scripts/run.mjs' ? run : JSON.stringify({ version: v })).toString('base64'),
      ]),
    ),
  );
  const sha256 = hash(payload);
  const m = {
    version: v,
    sha256,
    signature: sign(null, Buffer.from('fibo-v1 ' + v + ' ' + sha256), privateKey).toString('base64'),
  };
  return { payload, m, local: Buffer.concat([Buffer.from(JSON.stringify(m) + '\n'), payload]) };
}
test('업데이트 서명, 변조, 다운그레이드와 버전 형식', () => {
  const { m, local } = make('0.10.0');
  assert.ok(check(m, publicKey, '0.9.9'));
  assert.equal(check(m, publicKey, '0.10.0'), false);
  assert.throws(() => check({ ...m, version: '1.0.0' }, publicKey, '0.0.0'));
  assert.throws(() => check(m, generateKeyPairSync('ed25519').publicKey, '0.0.0'));
  assert.throws(() => localPackage(local, publicKey, '1.0.0'));
  local[local.length - 1] ^= 1;
  assert.throws(() => localPackage(local, publicKey, '0.1.0'));
  for (const v of ['v1', '../1.0.0', '0.0.01', '0.2.0-rc1']) assert.throws(() => version(v));
});
test('서명이 있어도 사용자 자료나 상위 경로에는 쓰지 않는다', () => {
  const dir = tmp();
  for (const name of [
    'data/user.db',
    '.env',
    'scripts/../../bad',
    'dist/CON.txt',
    'shared/x\\y',
    'SERVER/Main.ts',
    'scripts/run.mjs',
  ]) {
    const { m, payload } = make('1.0.0', [name]);
    assert.throws(() => stageRelease(dir, payload, m));
    assert.deepEqual(fs.readdirSync(dir), []);
  }
});
test('릴리즈 다운로드 후 기동 성공 전까지 기존 위치를 유지한다', async () => {
  const root = tmp(),
    dir = tmp(),
    old = globalThis.fetch;
  fs.writeFileSync(path.join(root, 'package.json'), JSON.stringify({ version: '0.1.0' }));
  const { m, payload } = make('0.2.0');
  const urls: string[] = [];
  globalThis.fetch = async (input) => {
    urls.push(String(input));
    return String(input).endsWith('.json') ? Response.json(m) : new Response(payload);
  };
  try {
    const ch = { repo: 'example/test', publicKey };
    const staged = await candidate(ch, dir, '0.1.0');
    assert.equal(active(root, dir), root);
    activate(dir, staged);
    assert.equal(active(root, dir), staged);
    assert.equal(await candidate(ch, dir, '0.2.0'), undefined);
    assert.deepEqual(
      urls.map((s) => s.split('/').pop()),
      ['fibo.json', 'fibo.gz', 'fibo.json'],
    );
    assert.ok(urls.every((s) => s.startsWith('https://github.com/example/test/releases/latest/download/')));
  } finally {
    globalThis.fetch = old;
  }
});

test('버전 포인터 또는 설치된 화면이 손상되면 원본에서 다시 시작한다', () => {
  const root = tmp(),
    dir = tmp();
  fs.writeFileSync(path.join(root, 'package.json'), JSON.stringify({ version: '0.1.0' }));
  const pointer = path.join(dir, 'active.json');
  fs.writeFileSync(pointer, '{');
  assert.equal(active(root, dir), root);
  const { payload, m } = make('0.2.0');
  const stage = stageRelease(dir, payload, m);
  activate(dir, stage);
  assert.equal(active(root, dir), stage);
  fs.unlinkSync(path.join(stage, 'dist/index.html'));
  assert.equal(active(root, dir), root);
});

test('작은 아이콘부터 고해상도 아이콘까지 실제 PNG 크기와 컨테이너 크기가 일치한다', () => {
  const ico = fs.readFileSync('web/public/icon.ico'),
    icns = fs.readFileSync('scripts/Fibo.icns');
  const sizes = [];
  assert.equal(ico.readUInt16LE(2), 1);
  for (let i = 6; i < 6 + 16 * ico.readUInt16LE(4); i += 16) {
    const n = ico[i] || 256,
      offset = ico.readUInt32LE(i + 12);
    assert.equal(ico.readUInt32BE(offset + 16), n);
    assert.equal(ico.readUInt32BE(offset + 20), n);
    sizes.push(n);
  }
  assert.deepEqual(sizes, [16, 20, 24, 32, 40, 48, 64, 96, 128, 256]);
  assert.equal(icns.readUInt32BE(4), icns.length);
  const mac: Record<string, number> = {};
  for (let i = 8; i < icns.length;) {
    const len = icns.readUInt32BE(i + 4);
    assert.ok(len > 32 && i + len <= icns.length);
    mac[icns.toString('ascii', i, i + 4)] = icns.readUInt32BE(i + 24);
    assert.equal(icns.readUInt32BE(i + 24), icns.readUInt32BE(i + 28));
    i += len;
  }
  assert.deepEqual(mac, {
    icp4: 16,
    icp5: 32,
    icp6: 64,
    ic07: 128,
    ic08: 256,
    ic09: 512,
    ic10: 1024,
    ic11: 32,
    ic12: 64,
    ic13: 256,
    ic14: 512,
  });
  for (const f of ['Fibo.command', 'scripts/install-mac.sh']) assert.ok(!fs.readFileSync(f).includes(13));
});

/** 실제 start.mjs를 켠다. 서버 대신 어느 버전이 불렸는지만 적는다 */
function box() {
  const dir = tmp(),
    root = path.join(dir, 'Fibo'),
    note = path.join(dir, 'ran.txt'),
    run = (v: string, code: number) =>
      `import fs from 'node:fs';fs.appendFileSync(${JSON.stringify(note)}, '${v} ');process.exit(${code});`;
  fs.mkdirSync(path.join(root, 'scripts'), { recursive: true });
  fs.mkdirSync(path.join(root, 'data'));
  for (const f of ['start.mjs', 'update.mjs']) fs.copyFileSync('scripts/' + f, path.join(root, 'scripts', f));
  fs.writeFileSync(path.join(root, 'scripts/run.mjs'), run('0.1.0', 0));
  fs.writeFileSync(path.join(root, 'package.json'), JSON.stringify({ version: '0.1.0' }));
  fs.writeFileSync(
    path.join(root, 'channel.json'),
    JSON.stringify({ repo: 'example/none', publicKey: publicKey.export({ format: 'pem', type: 'spki' }) }),
  );
  const env: NodeJS.ProcessEnv = { ...process.env, LOCALAPPDATA: dir, HOME: dir, FIBO_UPDATES: '0' };
  for (const k of ['FIBO_DATA', 'FIBO_ENV_FILE', 'FIBO_DIST']) delete env[k];
  const pending = path.join(root, 'data/pending.fibo');
  return {
    run,
    pending,
    put: (x: { local: Buffer }) => fs.writeFileSync(pending, x.local),
    launch: () => {
      fs.writeFileSync(note, '');
      const r = spawnSync(process.execPath, [path.join(root, 'scripts/start.mjs')], { env, encoding: 'utf8' });
      return { ran: fs.readFileSync(note, 'utf8').trim(), status: r.status, out: r.stdout + r.stderr };
    },
    home: () => {
      const v = path.join(dir, process.platform === 'darwin' ? 'Library/Application Support/Fibo' : 'Fibo', 'versions');
      return path.join(v, fs.readdirSync(v)[0]);
    },
  };
}
test('켜지지 않는 새 버전은 한 번만 시도하고 이전 버전으로 돌아온다. 그다음 버전은 받아들인다', () => {
  const b = box();
  assert.equal(b.launch().ran, '0.1.0');
  b.put(make('0.2.0', [], b.run('0.2.0', 1)));
  const r = b.launch();
  assert.equal(r.ran, '0.2.0 0.1.0', '새 버전이 실패하면 곧바로 이전 버전을 켠다');
  assert.equal(r.status, 0);
  assert.match(r.out, /이전 버전으로 돌아왔습니다/);
  assert.equal(b.launch().ran, '0.1.0', '다시 켜도 실패한 버전을 되풀이하지 않는다');
  assert.ok(!fs.existsSync(b.pending));
  b.put(make('0.3.0', [], b.run('0.3.0', 0)));
  assert.equal(b.launch().ran, '0.3.0');
  assert.equal(b.launch().ran, '0.3.0', '다음부터는 새 버전으로 켜진다');
});
test('옛 버전은 바로 앞의 하나만 남기고 치운다', () => {
  const b = box();
  for (const v of ['0.2.0', '0.3.0', '0.4.0']) {
    b.put(make(v, ['node_modules/new-part/index.js'], b.run(v, 0)));
    assert.equal(b.launch().ran, v);
  }
  assert.deepEqual(
    fs
      .readdirSync(b.home())
      .filter((x) => x[0] === 'v')
      .map((x) => x.split('-')[0])
      .sort(),
    ['v0.3.0', 'v0.4.0'],
  );
});
test('이 컴퓨터에서 켜지지 않은 버전은 GitHub에서도 다시 받지 않는다', async () => {
  const dir = tmp(),
    old = globalThis.fetch,
    { m, payload } = make('0.2.0');
  let n = 0;
  globalThis.fetch = async (u) => (String(u).endsWith('.json') ? Response.json(m) : (n++, new Response(payload)));
  try {
    markFailed(dir, m);
    assert.equal(await candidate({ repo: 'a/b', publicKey }, dir, '0.1.0'), undefined);
    assert.equal(n, 0);
  } finally {
    globalThis.fetch = old;
  }
});
