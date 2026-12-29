/** 컴퓨터가 꺼져 있을 때의 알림을 설정 화면에서 켜고 끈다. 구글은 가짜로 대신한다 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { ev, open, root, seen, server, suite, wait } from './lib.mjs';
import { tmp } from '../tmp.ts';

const env = () => ({ FIBO_ENV_FILE: path.join(tmp(), '.env') });
const show = (p) => ev(p, () => (fibo.dialog.value = { k: 'settings', tab: 'notify' }));
await suite(8900, [
  [
    '스크립트 복사, 잘못된 주소의 안내',
    async (b, s) => {
      const p = await open(b, s.url);
      await p.context().grantPermissions(['clipboard-read', 'clipboard-write']);
      await seen(p);
      await show(p);
      await p.getByRole('button', { name: '켜는 방법' }).click();
      await p.getByRole('button', { name: '스크립트 복사' }).click();
      await wait(300);
      const t = await ev(p, () => navigator.clipboard.readText());
      assert.equal(
        t.replaceAll('\r\n', '\n'),
        fs.readFileSync(`${root}/cloud/fibo-alerts.js`, 'utf8').replaceAll('\r\n', '\n'),
      );
      for (const [u, why] of [
        ['https://evil.example.com/macros/s/AAAAAAAAAAAAAAAAAAAAAAAAAA/exec', /script\.google\.com/],
        ['https://script.google.com/home/projects/abc/edit', /\/exec 로 끝나는/],
      ]) {
        await p.getByLabel('웹 앱 주소').fill(u);
        await p.getByRole('button', { name: '연결하기' }).last().click();
        await p.getByText(why).last().waitFor();
      }
      assert.equal(fs.existsSync(`${s.data}/cloud.json`), false);
      const bad = await p.evaluate(() =>
        fetch('/api/cloud', { method: 'POST', body: '{"do":"off"}' }).then((r) => r.status),
      );
      assert.ok(bad >= 400, '다른 누리집에서 보낼 수 있는 모양의 요청은 받지 않는다');
    },
    env,
  ],
  [
    '휴대폰 연결: 주제를 만들어 .env에 적고 QR을 보인다. 다시 눌러도 같은 주제다',
    async (b, s) => {
      const p = await open(b, s.url);
      await seen(p);
      await show(p);
      assert.equal(await p.locator('.pairbox').count(), 0);
      await p.getByRole('button', { name: '연결하기' }).click();
      const topic = await p.locator('.pairbox .sel').textContent();
      assert.match(topic, /^fibo-\w{16}$/);
      assert.ok((await p.locator('.pairbox canvas').boundingBox()).width > 100);
      await p.getByRole('button', { name: '접기' }).click();
      await p.getByRole('button', { name: '다시 보기' }).click();
      assert.equal(await p.locator('.pairbox .sel').textContent(), topic);
      assert.ok(!s.log().includes(topic), '기록에 남지 않는다');
      const boot = await p.evaluate(() => fetch('/api/boot').then((r) => r.text()));
      assert.ok(!boot.includes(topic));
      assert.deepEqual(p.errors, []);
    },
    env,
  ],
]);
