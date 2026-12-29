/** 연결: 바깥에서 갑자기 끊거나 이상한 주소를 보내도 서버가 죽지 않는가, 끊긴 실시간 연결을 알리는가 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import net from 'node:net';
import path from 'node:path';
import { WebSocketServer } from 'ws';
import { tmp } from './tmp.ts';
import { Stream } from '../server/live.ts';

const root = path.resolve(import.meta.dirname, '..');
const port = () =>
  new Promise<number>((ok) => {
    const s = net.createServer().listen(0, '127.0.0.1', () => {
      const p = (s.address() as net.AddressInfo).port;
      s.close(() => ok(p));
    });
  });
test('코드 없는 기기가 연결을 갑자기 끊거나 이상한 주소를 보내도 서버는 살아 있다', { timeout: 60000 }, async () => {
  const p = await port(),
    dir = tmp(),
    c = spawn(process.execPath, [path.join(root, 'server/main.ts')], {
      env: {
        ...process.env,
        FIBO_ENV_FILE: path.join(dir, 'none.env'),
        FIBO_DATA: dir,
        FIBO_PORT: String(p),
        FIBO_OFFLINE: '1',
        FIBO_UPDATES: '0',
        FIBO_TOAST: '0',
      },
      stdio: 'ignore',
    }),
    alive = () => fetch(`http://127.0.0.1:${p}/api/boot`).then((r) => r.ok).catch(() => false); // prettier-ignore
  let dead = false;
  c.on('exit', () => (dead = true));
  try {
    for (let i = 0; i < 200 && !dead && !(await alive()); i++) await new Promise((r) => setTimeout(r, 100));
    const head = `GET /ws HTTP/1.1\r\nHost: localhost:${p}\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nOrigin: http://other.example\r\nSec-WebSocket-Version: 13\r\nSec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\n\r\n`,
      drop = (ms: number) =>
        new Promise<void>((ok) => {
          const s = net.connect(p, '127.0.0.1', () => {
            s.write(head);
            setTimeout(() => (s.resetAndDestroy(), ok()), ms);
          });
          s.on('error', () => ok());
        });
    for (let r = 0; r < 40 && !dead; r++) await Promise.all([0, 0, 0, 1, 1, 2, 3, 5].map(drop));
    await new Promise((r) => setTimeout(r, 300));
    assert.equal(dead, false, '서버가 죽었다');
    for (const u of ['/%', '/%E0%A4%A', '//'])
      assert.equal(
        await new Promise((ok, no) => {
          const s = net.connect(p, '127.0.0.1', () => s.write(`GET ${u} HTTP/1.1\r\nHost: localhost:${p}\r\nConnection: close\r\n\r\n`)); // prettier-ignore
          s.once('data', (d) => (ok(d.toString().split(' ')[1]), s.destroy()));
          s.on('error', no);
        }),
        '400',
        u,
      );
    assert.equal(await alive(), true);
  } finally {
    if (!dead) await new Promise((r) => (c.once('exit', r), c.kill()));
  }
});
test('이어지자마자 끊는 거래소는 점점 뜸하게 다시 부르고, 끊길 때마다 알린다', { timeout: 20000 }, async () => {
  const w = new WebSocketServer({ port: 0, host: '127.0.0.1' }),
    at: number[] = [],
    lost: string[][] = [];
  await new Promise((r) => w.once('listening', r));
  w.on('connection', (s) => (at.push(Date.now()), s.close()));
  const s = new Stream('시험', `ws://127.0.0.1:${(w.address() as net.AddressInfo).port}`, () => '{}', () => {}); // prettier-ignore
  s.onDrop = (ids) => lost.push(ids);
  s.set(['A', 'B']);
  await new Promise((r) => setTimeout(r, 6000));
  s.set([]);
  w.close();
  // 0.5초의 두 배씩(±30%) 늘어난다. 고치기 전에는 6초에 열 번쯤 불렀다
  assert.ok(at.length >= 2 && at.length <= 5, `${at.length}번`);
  assert.deepEqual(lost[0], ['A', 'B']);
});
