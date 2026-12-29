import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { IncomingMessage } from 'node:http';
import { Auth } from '../server/auth.ts';
import { config } from '../server/config.ts';
import { addresses } from '../server/lan.ts';

const req = (headers: Record<string, string>, remoteAddress = '127.0.0.1') =>
    ({ headers: { host: 'localhost:8790', ...headers }, socket: { remoteAddress } }) as unknown as IncomingMessage,
  auth = (lan = false) => new Auth({} as never, () => lan);

test('이 컴퓨터의 브라우저가 직접 보낸 요청만 코드 없이 믿는다', () => {
  const a = auth();
  assert.ok(a.isLocal(req({})) && a.isLocal(req({ host: '127.0.0.1:8790' })) && a.isLocal(req({ host: '[::1]:8790' })));
  assert.ok(!a.isLocal(req({}, '192.168.0.9')));
});
test('역방향 프록시나 터널을 거친 바깥 요청은 이 컴퓨터로 여기지 않는다', () => {
  const a = auth();
  for (const h of ['x-forwarded-for', 'x-real-ip', 'x-forwarded-proto', 'via', 'cf-connecting-ip', 'forwarded'])
    assert.ok(!a.isLocal(req({ [h]: '203.0.113.5' })), h);
  // 머리말을 하나도 붙이지 않는 프록시라도 주소 이름이 그대로 오면 막힌다
  assert.ok(!a.isLocal(req({ host: 'fibo.example.com' })));
  // 바깥 주소를 정해 둔 서버에서는 같은 컴퓨터의 접속도 코드를 요구한다
  config.extraHosts.push('fibo.example.com');
  assert.ok(!a.isLocal(req({})));
  config.extraHosts.pop();
});
test('모르는 주소 이름은 받지 않는다 (DNS 리바인딩)', () => {
  assert.ok(!auth(true).hostOk(req({ host: 'evil.example' })));
  assert.ok(!auth(false).hostOk(req({ host: '192.168.0.5:8790' })), '문을 닫아 두면 와이파이 주소도 거절');
  assert.ok(auth(true).hostOk(req({ host: '192.168.0.5:8790' })));
  assert.ok(!auth().originOk(req({ origin: 'https://evil.example' })));
});
test('휴대폰용 주소: 가상 연결과 공인 주소에는 문을 열지 않고, 와이파이를 먼저 보인다', () => {
  const v4 = (address: string, internal = false) => [{ address, family: 'IPv4', internal }] as never,
    r = addresses(
      {
        Tailscale: v4('100.90.1.2'),
        'vEthernet (WSL)': v4('172.20.0.1'),
        'VirtualBox Host-Only Network': v4('192.168.56.1'),
        'Wi-Fi': v4('192.168.0.5'),
        lo: v4('127.0.0.1', true),
        eth0: v4('203.0.113.7'),
        이더넷: v4('169.254.3.4'),
      },
      8790,
      '',
    );
  assert.deepEqual(r, [
    { ip: '192.168.0.5', url: 'http://192.168.0.5:8790', far: false },
    { ip: '100.90.1.2', url: 'http://100.90.1.2:8790', far: true },
  ]);
});
