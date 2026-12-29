/** 그림 다루기 심화, 백업, 비교, 전략, 리플레이, 기기 연결, 오프라인을 실제 화면에서 시험한다. */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { D, PC, PHONE, clip, ev, last, open, paste, ready, saved, seen, server, suite, wait, xy } from './lib.mjs';

/** 추세선을 자료로 바로 넣는다 (그리는 동작 자체는 flows에서 시험) */
const put = (p, id, a, b, more = {}) =>
  ev(
    p,
    ([id, a, b, more]) => {
      const B = fibo.active.value.s.bars,
        c = fibo.active.value.c;
      fibo.docs.put('drawing', id, {
        id,
        symbol: c.symbol,
        type: 'trend',
        points: [a, b].map(([i, p]) => ({ t: B.t[i], p })),
        style: { color: '#2f74b5', width: 1, dash: 0 },
        z: 1,
        visible: true,
        locked: false,
        splitAt: 2e9,
        createdAt: 1,
        ...more,
      });
    },
    [id, a, b, more],
  );

await suite(8870, [
  [
    '고치자마자 창을 닫거나 새로고침해도 잃지 않는다',
    async (b, s) => {
      const p = await open(b, s.url);
      await seen(p);
      await saved(p);
      const n = await last(p);
      for (let k = 0; k < 8; k++) {
        // 그리기와 새로고침을 같은 순간에 한다: 보관함과 서버 어느 쪽에도 기록할 틈이 없다
        await Promise.all([
          p.waitForNavigation(),
          ev(
            p,
            ([k, n]) => {
              const B = fibo.active.value.s.bars;
              fibo.docs.put('drawing', 'q' + k, {
                id: 'q' + k,
                symbol: 'US:PLTR',
                type: 'hline',
                points: [{ t: B.t[n], p: 100 + k }],
                style: { color: '#2f74b5', width: 1, dash: 0 },
                z: 1,
                visible: true,
                locked: false,
                splitAt: 2e9,
                createdAt: 1,
              });
              fibo.setInterval_(k % 2 ? '1W' : '1D');
              location.reload();
            },
            [k, n],
          ),
        ]);
        await p.waitForFunction(() => window.fibo?.active.value?.status.value === 'ready');
        assert.equal((await D(p)).length, k + 1, `${k + 1}번째 그림`);
        assert.equal(await ev(p, () => fibo.active.value.c.interval), k % 2 ? '1W' : '1D', '봉 간격도 남음');
      }
      await saved(p);
      assert.equal(
        await ev(p, () => Object.keys(localStorage).filter((k) => k.startsWith('fibo-journal')).length),
        0,
        '일지가 비워짐',
      );
      const j = await (await fetch(s.url + 'api/sync?since=0')).json();
      assert.equal(j.docs.filter((d) => d.kind === 'drawing' && !d.deleted).length, 8, '서버에도 모두');
    },
  ],
  [
    '여러 그림을 한꺼번에: 고르기, 옮기기, 되돌리기, 지우기, 상자로 고르기',
    async (b, s) => {
      const p = await open(b, s.url);
      await seen(p);
      const n = await last(p);
      await put(p, 'a', [n - 80, 60], [n - 60, 80]);
      await put(p, 'b', [n - 50, 100], [n - 30, 60]);
      await put(p, 'c', [n - 25, 50], [n - 5, 50], { locked: true });
      await p.mouse.click(...(await xy(p, n - 70, 70)));
      await p.keyboard.down('Control');
      await p.mouse.click(...(await xy(p, n - 40, 80)));
      await p.keyboard.up('Control');
      assert.equal((await ev(p, () => fibo.selMany.value)).length, 2, 'Ctrl+누르기로 둘 고름');
      assert.equal((await D(p)).length, 3, 'Ctrl+누르기가 복제를 만들지 않음');
      assert.ok(await p.isVisible('.drawbar >> text=2개 고름'));
      await p.keyboard.press('Control+a');
      assert.equal((await ev(p, () => fibo.selMany.value)).length, 3);
      const from = await xy(p, n - 70, 70),
        to = await xy(p, n - 60, 90),
        before = await D(p);
      await p.mouse.move(...from);
      await p.mouse.down();
      await p.mouse.move((from[0] + to[0]) / 2, (from[1] + to[1]) / 2);
      await p.mouse.move(...to);
      await p.mouse.up();
      const after = await D(p),
        by = (L, id) => L.find((d) => d.id === id);
      for (const id of ['a', 'b'])
        for (const k of [0, 1])
          assert.ok(Math.abs(by(after, id).points[k].p - by(before, id).points[k].p - 20) < 0.6, `${id} 같이 이동`);
      assert.deepEqual(by(after, 'c').points, by(before, 'c').points, '잠긴 그림은 그대로');
      await p.keyboard.press('Control+z');
      assert.deepEqual(
        (await D(p)).map((d) => d.points),
        before.map((d) => d.points),
        '한 번에 되돌림',
      );
      await p.keyboard.press('Escape');
      const A = await xy(p, n - 85, 110),
        B = await xy(p, n - 28, 55);
      await p.keyboard.down('Control');
      await p.mouse.move(...A);
      await p.mouse.down();
      await p.mouse.move(...B, { steps: 4 });
      await p.mouse.up();
      await p.keyboard.up('Control');
      assert.deepEqual((await ev(p, () => fibo.selMany.value)).sort(), ['a', 'b'], '상자 안의 그림만');
      await p.keyboard.press('Delete');
      assert.deepEqual(
        (await D(p)).map((d) => d.id),
        ['c'],
      );
      await p.click('.toast button:has-text("되돌리기")');
      assert.equal((await D(p)).length, 3);
      assert.deepEqual(p.errors, []);
    },
  ],
  [
    '가격축 + 단추로 수평선과 알림 만들기, 알림선 끌어 옮기기',
    async (b, s) => {
      const p = await open(b, s.url);
      await seen(p);
      const axis = () =>
        ev(p, () => {
          const c = fibo.active.value.chart,
            r = c.host.getBoundingClientRect();
          return { x: r.left + c.plotW, y: r.top };
        });
      const { x } = await axis(),
        y = (await xy(p, 0, 150))[1];
      await p.mouse.move(x - 200, y);
      await p.mouse.move(x - 12, y);
      await p.mouse.click(x - 12, y);
      await p.click('.menu >> text=수평선');
      const h = (await D(p))[0];
      assert.equal(h?.type, 'hline');
      assert.ok(Math.abs(h.points[0].p - 150) < 0.4, String(h.points[0].p));
      await p.keyboard.press('Escape');
      const y2 = (await xy(p, 0, 120))[1];
      await p.mouse.move(x - 12, y2);
      await p.mouse.click(x - 12, y2);
      await p.click('.menu >> text=/에 알림$/');
      const al = () => ev(p, () => fibo.docs.list('alert').map((d) => d.body));
      let a = (await al())[0];
      assert.ok(Math.abs(a.price - 120) < 0.4 && a.active);
      const q = await xy(p, 0, a.price),
        z = await xy(p, 0, 130);
      await p.mouse.move(x - 14, q[1]);
      await p.mouse.down();
      await p.mouse.move(x - 14, (q[1] + z[1]) / 2);
      await p.mouse.move(x - 14, z[1]);
      await p.mouse.up();
      a = (await al())[0];
      assert.ok(Math.abs(a.price - 130) < 0.5, `알림선을 끌어 옮김 ${a.price}`);
      assert.deepEqual(p.errors, []);
    },
  ],
  [
    '백업 파일을 받아 다른 컴퓨터에서 되살리기',
    async (b, s) => {
      const p = await open(b, s.url);
      await seen(p);
      await paste(p, clip());
      await wait(200);
      await saved(p);
      await ev(p, () => fibo.dialog && (fibo.dialog.value = { k: 'settings', tab: 'backup' }));
      const [dl] = await Promise.all([p.waitForEvent('download'), p.click('text=백업 파일 받기')]);
      const f = `${s.data}/받은백업.json`;
      await dl.saveAs(f);
      const s2 = await server(s.port + 40);
      try {
        const q = await open(b, s2.url);
        await seen(q);
        await ev(q, () => (fibo.dialog.value = { k: 'settings', tab: 'backup' }));
        fs.writeFileSync(`${s.data}/깨진.json`, fs.readFileSync(f, 'utf8').replace(/"p":/, '"p":1'));
        await q.setInputFiles('input[type=file]', `${s.data}/깨진.json`);
        await q.waitForSelector('.toast >> text=/손상|검사값/');
        assert.equal((await D(q)).length, 0, '손상된 파일은 들어가지 않음');
        await q.setInputFiles('input[type=file]', f);
        await q.waitForSelector('.plan');
        await q.click('.plan >> text=합치기');
        await q.waitForFunction(() => fibo.docs.list('drawing').length === 1);
        {
          const [x, y] = [(await D(q))[0], (await D(p))[0]];
          for (const k of new Set([...Object.keys(x), ...Object.keys(y)]))
            assert.deepEqual(x[k], y[k], `그림의 ${k}가 다름`);
        }
        await q.setInputFiles('input[type=file]', f);
        await q.click('.plan >> text=합치기');
        await wait(300);
        assert.equal((await D(q)).length, 1, '두 번 합쳐도 하나');
        assert.deepEqual(q.errors, []);
      } finally {
        await s2.stop();
      }
    },
  ],
  [
    '다른 종목과 비교: 같은 출발점에서 퍼센트로',
    async (b, s) => {
      const p = await open(b, s.url);
      await seen(p);
      await p.click('[aria-label="다른 종목과 비교"]');
      await p.keyboard.type('QQQ');
      await p.waitForSelector('.res >> text=QQQ');
      await p.keyboard.press('Enter');
      await p.waitForFunction(
        () => fibo.active.value.chart.compare.length === 1 && fibo.active.value.chart.o.scale === 'pct',
        null,
        { timeout: 12000 },
      );
      await p.keyboard.press('Escape');
      const r = await ev(p, async () => {
        const c = fibo.active.value.chart,
          k = c.compare[0],
          i = c.last - 3,
          q = await (await fetch('/api/bars?s=US:QQQ&i=1D')).json();
        const day = c.data.bars.t[i],
          j = q.t.findLastIndex((t) => t < day + 5 * 86400);
        return { v: k.values[i], ref: q.c[j] };
      });
      assert.ok(Math.abs(r.v - r.ref) < 0.011, `주봉 종가가 일봉의 그 주 마지막 종가와 같음 ${JSON.stringify(r)}`);
      assert.ok(await p.isVisible('.legend >> text=나스닥 100 ETF'));
      assert.deepEqual(p.errors, []);
    },
  ],
  [
    '전략을 돌려 차트에 올리고, 새로고침 뒤에도 남는다',
    async (b, s) => {
      const p = await open(b, s.url);
      await seen(p);
      await p.click('text=전략');
      await p.waitForSelector('.code-side');
      await p.click('text=/^실행/');
      await p.waitForSelector('.stats, .sumup, table', { timeout: 9000 });
      await p.click('text=차트에 올리기');
      await p.waitForFunction(() => fibo.active.value.chart.scripts.length === 1, null, { timeout: 9000 });
      const n = await ev(p, () => fibo.active.value.chart.scripts[0].fills.length);
      assert.ok(n !== 0, `표시 ${n}개`);
      await saved(p);
      await p.reload();
      await ready(p, 'US:PLTR');
      await p.waitForFunction(() => fibo.active.value.chart.scripts.length === 1, null, { timeout: 9000 });
      assert.deepEqual(p.errors, []);
    },
  ],
  [
    '리플레이: 미래가 보이지 않고, 끝내면 돌아온다',
    async (b, s) => {
      const p = await open(b, s.url);
      await seen(p);
      const n = await last(p);
      await p.click('[aria-label*="리플레이"]');
      await p.waitForSelector('.replay');
      await p.mouse.click(...(await xy(p, n - 60, 100)));
      await p.waitForFunction(() => fibo.active.value.replay.value);
      const at = await last(p);
      assert.ok(Math.abs(at - (n - 60)) <= 1, `${at} ${n - 60}`);
      await p.keyboard.press('Shift+ArrowRight');
      assert.equal(await last(p), at + 1);
      await p.waitForFunction(() => fibo.market.quoteOf('US:PLTR').value?.price > 0);
      const now = await ev(p, () => fibo.active.value.chart.fmt(fibo.market.quoteOf('US:PLTR').value.price)),
        text = await p.innerText('.host, .cell');
      assert.ok(!text.includes(now), `지금 가격(${now})이 차트 범례에 보이면 안 됨`);
      await p.click('.replay >> text=매수');
      for (let i = 0; i < 5; i++) await p.keyboard.press('Shift+ArrowRight');
      await p.click('.replay >> text=정리');
      assert.ok(await p.isVisible('.replay >> text=/1번 중/'));
      await p.click('.replay >> text=끝내기');
      assert.equal(await last(p), n);
      assert.deepEqual(p.errors, []);
    },
  ],
  [
    '새 기기는 연결 코드가 있어야 열린다',
    async (b, s) => {
      for (const u of ['api/sync?since=0', 'api/bars?s=US:PLTR&i=1D', 'api/backup', 'api/status', 'api/devices'])
        assert.equal((await fetch(s.url + u)).status, 401, u);
      const code = /연결 코드: (\d{8})/.exec(s.log())[1],
        c = await b.newContext({ ...PHONE, locale: 'ko-KR' }),
        p = await c.newPage();
      p.setDefaultTimeout(9000);
      await p.goto(s.url);
      await p.waitForSelector('.locked');
      await p.screenshot({ path: '.cache/shots/ph-locked.png' });
      await p.fill('.codein', code === '12345678' ? '87654321' : '12345678');
      await p.tap('.locked button');
      await p.waitForSelector('.locked [role=alert]');
      await p.fill('.codein', code);
      await p.tap('.locked button');
      await p.waitForFunction(() => window.fibo?.active.value?.status.value === 'ready', null, { timeout: 15000 });
      const ck = (await c.cookies()).find((x) => x.name === 'fibo');
      assert.ok(ck.httpOnly && ck.sameSite === 'Strict');
      assert.equal(
        (
          await fetch(s.url + 'api/pair', {
            method: 'POST',
            headers: { 'x-fibo': '1', 'content-type': 'application/json' },
            body: JSON.stringify({ code }),
          })
        ).status,
        403,
        '코드는 한 번만',
      );
    },
    { FIBO_TRUST_LOCAL: '0' },
  ],
  [
    '설정에서 휴대폰 문을 열고, 코드로 연결하고, 닫으면 끊긴다',
    async (b, s) => {
      const far = `http://127.0.0.2:${s.port}/`,
        dead = () =>
          fetch(far).then(
            () => false,
            () => true,
          ),
        p = await open(b, s.url);
      await seen(p);
      assert.ok(await dead(), '처음에는 닫혀 있다');
      await ev(p, () => (fibo.dialog.value = { k: 'settings', tab: 'devices' }));
      await p.getByRole('switch', { name: '휴대폰에서 쓰기' }).click();
      await p.getByRole('button', { name: '연결 코드 만들기' }).click();
      const code = (await p.innerText('.paircode')).replace(/\D/g, '');
      await p.screenshot({ path: '.cache/shots/pc-lan.png' });
      assert.equal((await fetch(far + 'api/sync?since=0')).status, 401, '코드 없이는 못 본다');
      const c = await b.newContext({ ...PHONE, locale: 'ko-KR' }),
        q = await c.newPage();
      q.setDefaultTimeout(9000);
      await q.goto(far);
      await q.fill('.codein', code);
      await q.tap('.locked button');
      await q.waitForFunction(() => window.fibo?.active.value?.status.value === 'ready', null, { timeout: 15000 });
      const r = await q.evaluate(() =>
        fetch('/api/lan', {
          method: 'POST',
          headers: { 'x-fibo': '1', 'content-type': 'application/json' },
          body: '{"on":false}',
        }).then((r) => r.status),
      );
      assert.equal(r, 403, '휴대폰에서는 문을 여닫지 못한다');
      await p.getByRole('switch', { name: '휴대폰에서 쓰기' }).click();
      await wait(300);
      assert.ok(await dead(), '끄면 닫힌다');
      assert.ok((await fetch(s.url + 'api/boot')).ok, '이 컴퓨터는 그대로');
    },
    { FIBO_LAN_ADDRESS: '127.0.0.2' },
  ],
  [
    '서버가 꺼져 있어도 앱이 열리고 그림이 보인다',
    async (b, s) => {
      const p = await open(b, s.url);
      await seen(p);
      await paste(p, clip());
      await saved(p);
      await ev(p, () => navigator.serviceWorker.ready.then(() => 1));
      await p.reload();
      await ready(p, 'US:PLTR');
      await wait(500);
      await s.stop();
      await p.reload();
      await p.waitForFunction(() => window.fibo?.docs.list('drawing').length === 1, null, { timeout: 9000 });
      await wait(1500);
      await p.screenshot({ path: '.cache/shots/pc-offline.png' });
      assert.ok(await p.isVisible('text=/끊|꺼져|연결/'), '끊겼다고 알림');
    },
  ],
  [
    '처음 켠 화면: 애플로 시작하고, 시험에 쓰던 종목이 기본값에 남아 있지 않다',
    async (b, s) => {
      for (const o of [PC, PHONE]) {
        const p = await open(b, s.url, o, { first: true });
        const r = await p.evaluate(() => ({
          one: fibo.active.value.c.symbol,
          shown: fibo.active.value.shownKey,
          list: fibo.watchlists.value[0].body.items,
          text: document.body.innerText,
        }));
        assert.equal(r.one, 'US:AAPL');
        assert.ok(r.shown.startsWith('US:AAPL'));
        assert.equal(
          r.list.find((x) => x[0] !== '#'),
          'US:AAPL',
        );
        assert.ok(!r.list.includes('US:PLTR'));
        assert.doesNotMatch(r.text, /PLTR|팔란티어/);
        assert.deepEqual(p.errors, []);
        await p.context().close();
      }
    },
  ],
]);
