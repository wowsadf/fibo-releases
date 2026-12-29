import { createPublicKey, generateKeyPairSync, sign } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { gzipSync } from 'node:zlib';
import { hash, version, check, unpack } from './update.mjs';
const key = process.env.FIBO_SIGNING_KEY || '.release-key.pem';
// 갈라 쓰는 사람과 자동 시험은 저마다의 열쇠를 쓴다: FIBO_SIGNING_KEY=… FIBO_PUBLIC_KEY=… node scripts/release.mjs init
const pub = process.env.FIBO_PUBLIC_KEY || 'release-public.pem';
if (process.argv[2] === 'init') {
  if (fs.existsSync(pub) || fs.existsSync(key)) throw Error('기존 키를 보존합니다');
  const pair = generateKeyPairSync('ed25519');
  fs.writeFileSync(key, pair.privateKey.export({ format: 'pem', type: 'pkcs8' }), { mode: 0o600, flag: 'wx' });
  fs.writeFileSync(pub, pair.publicKey.export({ format: 'pem', type: 'spki' }), { flag: 'wx' });
}
export function release(list, v) {
  version(v);
  const secret = fs.readFileSync(key),
    publicKey = fs.readFileSync(pub, 'utf8').replaceAll('\r', '');
  if (createPublicKey(secret).export({ type: 'spki', format: 'pem' }) !== publicKey) throw Error('배포 키 불일치');
  const files = list
    .filter((x) =>
      /^Fibo\/(package\.json$|dist\/|server\/|scripts\/|shared\/|cloud\/|web\/public\/|node_modules\/)/.test(x.name),
    )
    .map((x) => [x.name.slice(5), x.data.toString('base64')]);
  const gz = gzipSync(JSON.stringify(files), { level: 9 });
  const sha256 = hash(gz),
    signature = sign(null, Buffer.from('fibo-v1 ' + v + ' ' + sha256), secret).toString('base64');
  const m = { version: v, sha256, signature };
  check(m, publicKey, '0.0.0');
  const stage = fs.mkdtempSync(path.resolve('.cache', 'verify-release-'));
  try {
    unpack(stage, gz, m);
  } finally {
    fs.rmSync(stage, { recursive: true, force: true });
  }
  fs.mkdirSync('share', { recursive: true });
  fs.writeFileSync('share/fibo.gz', gz);
  fs.writeFileSync('share/Fibo-update.fibo', Buffer.concat([Buffer.from(JSON.stringify(m) + '\n'), gz]));
  fs.writeFileSync('share/fibo.json', JSON.stringify(m, null, 2));
  return Buffer.from(JSON.stringify({ repo: 'wowsadf/fibo-releases', publicKey }));
}
