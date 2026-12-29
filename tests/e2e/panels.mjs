/** 패널과 막대를 여닫는 길: 탭, 닫기 단추, 손잡이, 두 번 누르기, 끝까지 밀기, 단축키, 차트만 보기 */
import assert from 'node:assert/strict';
import { PC, ev, open, seen, server, suite, wait } from './lib.mjs';

const L = (p) =>
  ev(p, () => ({ panel: fibo.layout.value.panel, bottom: fibo.layout.value.bottom, w: fibo.layout.value.panelW }));
const plot = (p) => p.locator('main canvas').first().boundingBox();
/** 화면이 그 상태가 될 때까지 기다렸다가 마지막 값을 돌려준다. 되지 않으면 3초 뒤의 값으로 시험이 실패한다 */
const until = async (read, ok) => {
  for (let i = 0; ; i++) {
    const v = await read();
    if (ok(v) || i >= 60) return v;
    await wait(50);
  }
};
const width = (p, ok) => until(async () => (await plot(p)).width, ok);

await suite(8871, [
  [
    '옆 패널을 여러 길로 여닫는다',
    async (b, s) => {
      const p = await open(b, s.url);
      await seen(p);
      await ev(p, () => fibo.setLayout({ panel: 'none' }));
      const wide = await width(p, (w) => w > 1350);
      assert.ok(wide > 1350);
      // 닫힌 상태의 오른쪽 띠
      await p.getByRole('button', { name: '패널 열기' }).click();
      const less = await width(p, (w) => w < wide - 200);
      assert.equal((await L(p)).panel, 'watch');
      assert.ok(less < wide - 200, '차트가 좁아져야 한다');
      // 닫기 단추
      await p.locator('.panel .ph').getByRole('button', { name: '닫기' }).click();
      const back = await width(p, (w) => w === wide);
      assert.equal((await L(p)).panel, 'none');
      assert.equal(back, wide, '닫으면 차트가 원래 너비로 돌아온다');
      // 단축키: Alt+3 알림, 다시 누르면 닫힘, Alt+W는 마지막에 본 알림을 다시 연다
      await p.keyboard.press('Alt+3');
      assert.equal((await L(p)).panel, 'alerts');
      await p.keyboard.press('Alt+3');
      assert.equal((await L(p)).panel, 'none');
      await p.keyboard.press('Alt+w');
      assert.equal((await L(p)).panel, 'alerts');
      // 경계를 두 번 누르면 닫힘
      await wait(100);
      const e = await p.locator('.panel > .edge').boundingBox();
      await p.mouse.dblclick(e.x + e.width / 2, 200);
      await wait(100);
      assert.equal((await L(p)).panel, 'none');
    },
  ],
  [
    '경계를 끝까지 밀면 닫히고, 다시 열면 전의 너비다',
    async (b, s) => {
      const p = await open(b, s.url);
      await seen(p);
      await ev(p, () => fibo.setLayout({ panel: 'drawings', panelW: 340 }));
      await wait(150);
      let e = await p.locator('.panel > .edge').boundingBox();
      const x = e.x + e.width / 2;
      await p.mouse.move(x, 200);
      await p.mouse.down();
      await p.mouse.move(x - 60, 200, { steps: 4 });
      await p.mouse.up();
      assert.equal((await L(p)).w, 400, '끌면 너비가 바뀐다');
      await wait(100);
      e = await p.locator('.panel > .edge').boundingBox();
      await p.mouse.move(e.x + e.width / 2, 200);
      await p.mouse.down();
      await p.mouse.move(1430, 200, { steps: 8 });
      await p.mouse.up();
      assert.equal((await L(p)).panel, 'none');
      await p.keyboard.press('Alt+w');
      const l = await L(p);
      assert.deepEqual([l.panel, l.w], ['drawings', 400]);
      await wait(100);
      assert.equal((await p.locator('.panel').boundingBox()).width, 400);
    },
  ],
  [
    '아래 패널도 두 번 누르거나 끝까지 내리면 닫힌다',
    async (b, s) => {
      const p = await open(b, s.url);
      await seen(p);
      await p.keyboard.press('Alt+5');
      assert.equal((await L(p)).bottom, 'screener');
      await wait(200);
      let e = await p.locator('.bottom > .edge').boundingBox();
      await p.mouse.dblclick(700, e.y + e.height / 2);
      await wait(100);
      assert.equal((await L(p)).bottom, 'none');
      await p.keyboard.press('Alt+6');
      assert.equal((await L(p)).bottom, 'strategy');
      await wait(200);
      e = await p.locator('.bottom > .edge').boundingBox();
      await p.mouse.move(700, e.y + e.height / 2);
      await p.mouse.down();
      await p.mouse.move(700, 895, { steps: 8 });
      await p.mouse.up();
      assert.equal((await L(p)).bottom, 'none');
    },
  ],
  [
    '차트만 보기: 막대가 모두 사라지고 Esc로 돌아온다',
    async (b, s) => {
      const p = await open(b, s.url);
      await seen(p);
      await ev(p, () => fibo.setLayout({ panel: 'watch', bottom: 'screener' }));
      await wait(200);
      await p.keyboard.press('Alt+0');
      const r = await until(
        () => plot(p),
        (r) => r.width > 1350 && r.height > 820,
      );
      assert.ok(r.width > 1350 && r.height > 820, `차트가 창을 채운다 (${r.width}×${r.height})`);
      assert.equal(await p.locator('.panel').isVisible(), false);
      assert.equal(await p.locator('.foot').isVisible(), false);
      await p.keyboard.press('Escape');
      await wait(200);
      const l = await L(p);
      assert.deepEqual([l.panel, l.bottom], ['watch', 'screener'], '열어 두었던 패널이 그대로다');
      assert.equal(await p.locator('.panel').isVisible(), true);
      // 위 막대의 단추와 화면의 돌아가기 단추
      await p.getByRole('button', { name: '차트만 보기' }).click();
      await p.getByRole('button', { name: /돌아가기/ }).click();
      assert.equal(await p.locator('.foot').isVisible(), true);
    },
  ],
  [
    '시간축과 시계가 한국 시간이고, 거래소 시간으로 바꿀 수 있다',
    async (b, s) => {
      const p = await open(b, s.url, PC, { timezoneId: 'America/New_York' });
      await seen(p);
      const kst = () => new Date(Date.now() + 9 * 36e5).toISOString().slice(11, 16),
        shown = async () => (await p.locator('.foot time.now').textContent()).slice(0, 5);
      const a = kst(),
        v = await shown();
      assert.ok(v === a || v === kst(), `컴퓨터가 뉴욕 시간이어도 한국 시간이다 (${v} / ${a})`);
      await ev(p, () => fibo.setInterval_('60'));
      await p.waitForFunction(
        () => fibo.active.value.status.value === 'ready' && fibo.active.value.c.interval === '60',
      );
      // 미국 정규장이 여는 봉(뉴욕 9시 30분)은 한국 시간으로 23시 30분(겨울)이나 22시 30분(여름)
      const at = () =>
        ev(p, () => {
          const c = fibo.active.value.chart,
            B = fibo.active.value.s.bars;
          for (let i = B.t.length - 1; i > 0; i--) {
            const h = new Date(B.t[i] * 1000).toLocaleTimeString('en-GB', { timeZone: 'America/New_York' }).slice(0, 5);
            if (h === '09:30') return new Date((B.t[i] + c.clock.off(B.t[i])) * 1000).toISOString().slice(11, 16);
          }
        });
      assert.match(await at(), /^2[23]:30$/);
      await ev(p, () => fibo.setSetting({ tz: 'exchange' }));
      await wait(100);
      assert.equal(await at(), '09:30');
      // 예전에 고른 '서울'은 한국 시간과 같다
      await ev(p, () => fibo.setSetting({ tz: 'Asia/Seoul' }));
      await wait(100);
      assert.match(await p.locator('.foot').textContent(), /한국 시간/);
    },
  ],
]);
