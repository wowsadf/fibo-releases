/** 바깥 서비스가 끊기거나, 막히거나, 엉뚱한 답을 줄 때 화면이 정직하고 스스로 회복하는지 본다. */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { ev, open, ready, seen, settled, suite, wait } from './lib.mjs';
import { tmp } from '../tmp.ts';

const files = {},
  chaos =
    (k, start = '') =>
    () => {
      files[k] = path.join(tmp(), 'mode');
      fs.writeFileSync(files[k], start);
      return { CHAOS_FILE: files[k] };
    },
  shot = (p, n) => p.screenshot({ path: `.cache/shots/${n}.png` }),
  fresh = (p) => p.innerText('.legend .fresh'),
  bars = (p) =>
    ev(p, () => {
      const b = fibo.active.value.s.bars;
      return {
        n: b.t.length,
        c: b.c.at(-2), // 마지막 봉은 장중이면 시험하는 동안에도 움직인다
        bad: b.c.filter(
          (_, i) =>
            !(b.l[i] > 0 && b.l[i] <= Math.min(b.o[i], b.c[i]) && b.h[i] >= Math.max(b.o[i], b.c[i]) && b.h[i] < 1e6),
        ).length,
        order: b.t.every((t, i) => !i || t > b.t[i - 1]),
      };
    });

await suite(8930, [
  ...['down', 'html', '429', 'half'].map((m) => [
    `공급원이 고장나도(${m}) 받아 둔 차트는 보이고, 고쳐지면 회복한다`,
    async (b, s) => {
      const p = await open(b, s.url);
      await seen(p);
      await ev(p, () => fibo.active.value.set({ interval: '1D' }));
      await ready(p, 'US:PLTR|1D');
      await settled(p, 'US:PLTR');
      const before = await bars(p);
      fs.writeFileSync(files[m], m);
      // 처음 여는 종목은 이유와 다시 시도 단추를 보여 준다
      await ev(p, () => fibo.openSymbol('US:ZTS'));
      await p.waitForSelector('.oops', { timeout: 15000 });
      const text = await p.innerText('.oops');
      assert.ok(/Yahoo|네이버|응답|연결|막았/.test(text), text);
      assert.ok(!/undefined|TypeError|SyntaxError|JSON/.test(text), text);
      await shot(p, `fault-${m}`);
      await ev(p, () => fibo.openSymbol('US:PLTR'));
      await ready(p, 'US:PLTR');
      assert.deepEqual(await bars(p), before, '받아 둔 자료는 그대로');
      if (m === '429') {
        // 막힌 동안 바로 다시 두드리지 않고, 사람이 누르지 않아도 스스로 다시 열린다
        await ev(p, () => fibo.openSymbol('US:ZTS'));
        await p.waitForSelector('.oops', { timeout: 5000 });
        fs.writeFileSync(files[m], '');
        await ready(p, 'US:ZTS', 60000);
        return;
      }
      fs.writeFileSync(files[m], '');
      await ev(p, () => fibo.openSymbol('US:ZTS'));
      await p.waitForFunction(
        () => fibo.active.value.status.value === 'ready' && fibo.active.value.shownKey.startsWith('US:ZTS'),
        null,
        { timeout: 15000 },
      );
      assert.deepEqual(p.errors, []);
    },
    chaos(m),
  ]),
  [
    '값이 엉망인 자료가 섞여 와도 차트가 깨지지 않는다',
    async (b, s) => {
      const p = await open(b, s.url);
      await seen(p);
      await ev(p, () => fibo.openSymbol('US:MDLZ', '1D'));
      await ready(p, 'US:MDLZ|1D');
      const r = await bars(p);
      assert.equal(r.bad, 0, JSON.stringify(r));
      assert.ok(r.order && r.n > 500);
      const [lo, hi] = await ev(p, () => {
        const c = fibo.active.value.chart;
        return [c.priceAt(c.main, c.main.top + c.main.h), c.priceAt(c.main, c.main.top)];
      });
      assert.ok(hi < 500 && lo > -50, `축이 튄 값에 끌려가지 않음 ${lo}~${hi}`);
      await p.click('.legend .fresh button');
      assert.match(await p.innerText('.about'), /바로잡은 값/);
      await shot(p, 'fault-junk');
      assert.deepEqual(p.errors, []);
    },
    chaos('junk', 'junk'),
  ],
  [
    '서버가 저장을 못 하면 숨기지 않고, 되면 스스로 저장한다',
    async (b, s) => {
      const p = await open(b, s.url);
      await seen(p);
      await p.waitForFunction(() => fibo.docs.pending.value === 0);
      let block = true;
      await p.route('**/api/sync', (r) =>
        block && r.request().method() === 'POST'
          ? r.fulfill({ status: 500, contentType: 'application/json', body: '{"error":"디스크에 쓸 수 없습니다"}' })
          : r.continue(),
      );
      await ev(p, () => fibo.quickAlert(123));
      await p.waitForSelector('.save.warn, .save.bad', { timeout: 5000 });
      await shot(p, 'fault-save');
      block = false;
      await p.waitForFunction(() => fibo.docs.pending.value === 0, null, { timeout: 9000 });
      await wait(100);
      assert.equal(await p.locator('.save.warn, .save.bad').count(), 0, '회복하면 경고도 사라짐');
      const j = await (await fetch(s.url + 'api/sync?since=0')).json();
      assert.equal(j.docs.filter((d) => d.kind === 'alert' && !d.deleted).length, 1);
    },
  ],
  [
    '응답이 없으면 기다리는 중임을 보이고, 다른 종목은 바로 열린다',
    async (b, s) => {
      const p = await open(b, s.url);
      await seen(p);
      fs.writeFileSync(files.hang, 'hang');
      await ev(p, () => fibo.openSymbol('US:HSY'));
      await p.waitForSelector('.state .wait', { timeout: 4000 });
      await shot(p, 'fault-hang');
      const t = Date.now();
      await ev(p, () => fibo.openSymbol('US:PLTR'));
      await ready(p, 'US:PLTR');
      assert.ok(Date.now() - t < 1500);
      await wait(300);
      assert.ok(!(await p.isVisible('.state')), '늦게 온 답이 화면을 덮지 않음');
    },
    chaos('hang'),
  ],
]);
