import { test } from 'node:test';
import assert from 'node:assert/strict';

process.env.FIBO_TOAST = '0';
process.env.NTFY_TOPIC = 'secret-topic-123456';
process.env.TELEGRAM_TOKEN = '123:SECRETTOKEN';
process.env.TELEGRAM_CHAT = '42';
const { notify } = await import('../server/alerts.ts');
const { econKo } = await import('../server/econ-ko.ts');

test('휴대폰 알림: 보내는 곳과 내용, 실패 이유, 비밀 값이 새지 않음', async () => {
  const real = globalThis.fetch,
    log = console.log,
    sent: { url: string; body: any }[] = [],
    lines: string[] = [];
  console.log = (...a) => void lines.push(a.join(' '));
  globalThis.fetch = (async (url: string, o: any) => {
    sent.push({ url: String(url), body: JSON.parse(o.body) });
    if (String(url).includes('telegram')) return new Response('{"ok":false}', { status: 401 });
    return new Response('{}');
  }) as any;
  try {
    const r = await notify('PLTR 220.00', '현재가 220.10', true);
    assert.deepEqual(
      sent.map((s) => new URL(s.url).host),
      ['ntfy.sh', 'api.telegram.org'],
    );
    assert.equal(sent[0].body.message, '현재가 220.10');
    assert.equal(sent[1].body.text, 'PLTR 220.00\n현재가 220.10');
    assert.equal(r.find((x) => x.channel === 'ntfy')?.ok, true);
    const t = r.find((x) => x.channel === '텔레그램')!;
    assert.equal(t.ok, false);
    assert.ok(t.error);
    globalThis.fetch = (async (u: string) => {
      throw new Error('실패 ' + u);
    }) as any;
    const f = await notify('a', 'b', true);
    assert.ok(f.every((x) => !x.ok));
    assert.ok(
      !/SECRETTOKEN|secret-topic/.test(lines.join('\n') + JSON.stringify([r, f])),
      '토큰이 기록이나 화면에 나오지 않음',
    );
    sent.length = 0;
    assert.deepEqual(await notify('a', 'b', false), [], '휴대폰 보내기를 끈 알림은 보내지 않음');
  } finally {
    globalThis.fetch = real;
    console.log = log;
  }
});
test('경제 일정 제목에 나라가 겹치지 않는다', () => {
  assert.equal(econKo('German Buba Monthly Report', 'EUR'), '독일 연방은행 월간보고서');
  assert.equal(econKo('BOJ Gov Ueda Speaks', 'JPY'), '일본은행 총재 발언');
  assert.equal(econKo('HPI m/m', 'USD'), '미국 주택가격지수 전월비');
});
