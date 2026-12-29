/**
 * 남에게 줄 묶음을 만든다: npm run share → share/Fibo.zip
 *
 * 빼는 것이 아니라 고른 것만 담는다. 내 그림과 설정(data), 비밀 값(.env), git 기록은 물론이고,
 * 시험 자료(tests)와 개발 문서도 들어가지 않는다.
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';

const root = path.resolve(import.meta.dirname, '..'),
  FILES = ['Fibo.cmd', 'Fibo.command', 'LICENSE', 'THIRD-PARTY.md', 'docs/guide.md', '.env.example', 'package.json', 'package-lock.json', 'index.html', 'vite.config.ts', 'tsconfig.json', 'docs/markets.md'], // prettier-ignore
  DIRS = ['server/', 'shared/', 'web/', 'cloud/', 'scripts/'],
  MINE = ['scripts/share.mjs', 'scripts/start-mac.txt', 'scripts/release.mjs', 'scripts/licenses.mjs'];

/** 담을 파일. git이 아는 것 가운데서만 고르므로 곁에 둔 다른 파일이 딸려 가지 않는다 */
export const pick = () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'fibo-files-')),
    file = path.join(tmp, 'list');
  try {
    const fd = fs.openSync(file, 'w');
    try {
      execFileSync('git', ['ls-files', '-z', '--cached', '--others', '--exclude-standard'], {
        cwd: root,
        stdio: ['ignore', fd, 'inherit'],
      });
    } finally {
      fs.closeSync(fd);
    }
    return fs
      .readFileSync(file, 'utf8')
      .split('\0')
      .filter(
        (f) =>
          f &&
          !MINE.includes(f) &&
          !/(^|\/)(?:\.|.*\.(?:key|pem|log|db|bak|zip)$)/i.test(f.replace(/^\.env\.example$/, 'example')) &&
          !f.includes('/private/') &&
          (FILES.includes(f) || DIRS.some((d) => f.startsWith(d))),
      );
  } finally {
    fs.rmSync(file, { force: true });
    fs.rmdirSync(tmp);
  }
};

/** 묶음의 README는 사용 설명서다. 묶음에 없는 문서를 가리키는 말을 빼고, 옮긴 만큼 길을 고친다 */
export function readme(s) {
  const cut = / 자세한 규칙은 \[docs\/tradingview-import\.md\]\([^)]*\)에 있습니다\./;
  if (!cut.test(s)) throw new Error('docs/guide.md가 바뀌어 고칠 곳을 찾지 못했습니다');
  return s.replace(cut, '').replaceAll('](markets.md)', '](docs/markets.md)');
}

/** 묶음에 없는 것을 부르는 명령을 뺀다 */
const trim = (b) => {
  const j = JSON.parse(b);
  delete j.scripts.share;
  delete j.scripts.release;
  delete j.scripts.format;
  delete j.scripts['format:check'];
  delete j.scripts.test;
  return Buffer.from(JSON.stringify(j, null, 2) + '\n');
};

/** zip. 맥에서 두 번 눌러 켜려면 실행 권한이 남아야 해서 직접 만든다 */
export function zip(list) {
  const out = [],
    dir = [];
  let at = 0;
  for (const { name, data, time, run } of list) {
    const n = Buffer.from(name),
      z = zlib.deflateRawSync(data, { level: 9 }),
      d = new Date(time),
      h = Buffer.alloc(26);
    h.writeUInt16LE(20, 0);
    h.writeUInt16LE(0x800, 2); // 이름은 UTF-8
    h.writeUInt16LE(8, 4);
    h.writeUInt16LE((d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1), 6);
    h.writeUInt16LE(((d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate(), 8);
    h.writeUInt32LE(zlib.crc32(data), 10);
    h.writeUInt32LE(z.length, 14);
    h.writeUInt32LE(data.length, 18);
    h.writeUInt16LE(n.length, 22);
    const tail = Buffer.alloc(14);
    tail.writeUInt32LE((((0o100000 | (run ? 0o755 : 0o644)) << 16) >>> 0) + 0, 6);
    tail.writeUInt32LE(at, 10);
    dir.push(Buffer.from('PK\x01\x02'), Buffer.from([20, 3]), h, tail, n); // 3: Unix에서 만든 것
    out.push(Buffer.from('PK\x03\x04'), h, n, z);
    at += 30 + n.length + z.length;
  }
  const size = dir.reduce((s, b) => s + b.length, 0),
    end = Buffer.alloc(22);
  end.write('PK\x05\x06', 'latin1');
  end.writeUInt16LE(list.length, 8);
  end.writeUInt16LE(list.length, 10);
  end.writeUInt32LE(size, 12);
  end.writeUInt32LE(at, 16);
  return Buffer.concat([...out, ...dir, end]);
}

if (process.argv[1] && path.resolve(process.argv[1]) === import.meta.filename) {
  // 화면도 만들어 넣는다. 받은 사람은 부품만 설치하면 된다
  const dist = path.join(root, '.cache', 'share-dist');
  execFileSync(
    process.execPath,
    [path.join(root, 'node_modules', 'vite', 'bin', 'vite.js'), 'build', '--logLevel', 'warn', '--outDir', dist, '--emptyOutDir'], // prettier-ignore
    { cwd: root, stdio: 'inherit' },
  );
  // 시각은 지난날로 적는다. zip의 시각에는 시간대가 없어, 서쪽 나라에서 풀면 앞날의 파일이 되어 켤 때마다 다시 만든다
  const day = 864e5,
    now = Date.now(),
    read = (f) => fs.readFileSync(path.join(root, f)),
    list = pick().map((f) => ({
      name: `Fibo/${f === 'docs/guide.md' ? 'README.md' : f}`,
      data:
        f === 'docs/guide.md'
          ? Buffer.from(readme(read(f).toString()))
          : f === 'package.json'
            ? trim(read(f))
            : read(f),
      time: now - 3 * day,
      run: f.endsWith('.command'),
    }));
  // 앞의 표시가 있어야 맥의 텍스트 편집기가 한글을 바르게 읽는다
  list.unshift({ name: 'Fibo/START-MAC.txt', data: Buffer.from('\ufeff' + read('scripts/start-mac.txt')), time: now - 3 * day }); // prettier-ignore
  for (const e of fs.readdirSync(dist, { recursive: true, withFileTypes: true }))
    if (e.isFile()) {
      const f = path.join(e.parentPath, e.name);
      list.push({ name: `Fibo/dist/${path.relative(dist, f).replaceAll('\\', '/')}`, data: fs.readFileSync(f), time: now - 2 * day }); // prettier-ignore
    }
  // 프런트엔드는 이미 빌드되었다. 서버에 필요한 순수 JS 의존성만 포함한다.
  for (const pkg of ['ws', 'hyparquet']) {
    const folder = path.join(root, 'node_modules', pkg);
    for (const e of fs.readdirSync(folder, { recursive: true, withFileTypes: true })) {
      if (!e.isFile() || !/(?:\.m?js|package\.json|LICENSE(?:\.md)?)$/i.test(e.name)) continue;
      const f = path.join(e.parentPath, e.name);
      list.push({
        name: 'Fibo/node_modules/' + pkg + '/' + path.relative(folder, f).split(path.sep).join('/'),
        data: fs.readFileSync(f),
        time: now - 3 * day,
      });
    }
  }
  const { release } = await import('./release.mjs');
  const v = JSON.parse(read('package.json')).version;
  list.push({ name: 'Fibo/channel.json', data: release(list, v), time: now - 3 * day });
  const to = path.join(root, 'share', 'Fibo.zip'),
    b = zip(list);
  fs.mkdirSync(path.dirname(to), { recursive: true });
  fs.writeFileSync(to, b);
  const { hash } = await import('./update.mjs');
  fs.writeFileSync(to + '.sha256', hash(b) + '  Fibo.zip\n');
  console.log(
    `${to}\n파일 ${list.length}개, ${(b.length / 1048576).toFixed(1)}MB. 내 그림, 설정, 비밀 값은 들어 있지 않습니다.`,
  );
}
