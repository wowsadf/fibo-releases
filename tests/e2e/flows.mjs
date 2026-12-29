/** 사람이 쓰는 순서대로 눌러 보는 시험. 서로 독립이라 동시에 돌린다. */
import assert from 'node:assert/strict';
import { PC, PHONE, browser, clip, open, paste, server } from './lib.mjs';
const only = process.argv.slice(2),
  b = await browser(),
  res = [];
let port = 8810;
const run = async (name, f, env) => {
  if (only.length && !only.some((o) => name.includes(o))) return;
  const t = Date.now(),
    s = await server(port++, env);
  try {
    await f(s);
    res.push([name, '통과', Date.now() - t]);
  } catch (e) {
    res.push([name, '실패', Date.now() - t]);
    console.log(`✖ ${name}\n  ${(e.stack ?? e).split('\n').slice(0, 6).join('\n  ')}`);
  }
  await s.stop();
};
const ev = (p, f, a) => p.evaluate(f, a),
  D = (p) => ev(p, () => fibo.docs.list('drawing').map((d) => d.body)),
  ready = (p, sym) =>
    p.waitForFunction(
      (s) => {
        const a = fibo.active.value;
        return a.status.value === 'ready' && a.shownKey.startsWith(s);
      },
      sym,
      { timeout: 15000 },
    ),
  seen = (p) => ev(p, () => fibo.setSetting({ seenHelp: true, magnet: 'off' })),
  wait = (ms) => new Promise((r) => setTimeout(r, ms)),
  saved = (p) => p.waitForFunction(() => fibo.docs.pending.value === 0, null, { timeout: 9000 });
const xy = (p, i, price) =>
    ev(
      p,
      ([i, price]) => {
        const c = fibo.active.value.chart,
          r = c.host.getBoundingClientRect();
        return [r.left + c.X(i), r.top + c.Y(c.main, price)];
      },
      [i, price],
    ),
  last = (p) => ev(p, () => fibo.active.value.chart.last);
await Promise.all([
  run('마우스로 추세선: 그리기, 끝점 옮기기, 통째로 옮기기, 되돌리기, 지우기, 새로고침', async (s) => {
    const p = await open(b, s.url);
    await seen(p);
    const n = await last(p);
    await p.keyboard.press('Alt+t');
    const A = await xy(p, n - 80, 80),
      B = await xy(p, n - 20, 180);
    await p.mouse.click(...A);
    await p.mouse.move((A[0] + B[0]) / 2, (A[1] + B[1]) / 2);
    await p.mouse.click(...B);
    let d = (await D(p))[0];
    assert.equal(d.type, 'trend');
    assert.ok(Math.abs(d.points[0].p - 80) < 0.4 && Math.abs(d.points[1].p - 180) < 0.4, JSON.stringify(d.points));
    const k = await ev(p, (d) => d.points.map((q) => fibo.active.value.s.axis.indexOf(q.t)), d);
    assert.deepEqual(k, [n - 80, n - 20]);
    assert.equal(await ev(p, () => fibo.selected.value), d.id, '그린 뒤 선택됨');
    const C = await xy(p, n - 10, 120);
    await p.mouse.move(...B);
    await p.mouse.down();
    await p.mouse.move(C[0] - 9, C[1] + 9);
    await p.mouse.move(...C);
    await p.mouse.up();
    d = (await D(p))[0];
    assert.ok(Math.abs(d.points[1].p - 120) < 0.4);
    assert.ok(Math.abs(d.points[0].p - 80) < 0.4, '다른 끝점은 그대로');
    const M = await xy(p, n - 45, 100);
    await p.mouse.move(...M);
    await p.mouse.down();
    await p.mouse.move(M[0] + 40, M[1] - 30, { steps: 4 });
    await p.mouse.up();
    const m = (await D(p))[0];
    assert.ok(
      m.points[0].p > 80.5 && Math.abs(m.points[1].p - m.points[0].p - (d.points[1].p - d.points[0].p)) < 1e-6,
      '모양 유지',
    );
    await p.keyboard.press('Control+z');
    assert.deepEqual((await D(p))[0].points, d.points);
    await p.keyboard.press('Control+z');
    await p.keyboard.press('Control+y');
    assert.deepEqual((await D(p))[0].points, d.points);
    await p.keyboard.press('Control+z');
    await p.keyboard.press('Control+z');
    assert.equal((await D(p)).length, 0, '그리기도 되돌림');
    await p.keyboard.press('Control+y');
    assert.equal((await D(p)).length, 1);
    await saved(p);
    await p.reload();
    await ready(p, 'US:PLTR');
    assert.equal((await D(p)).length, 1, '새로고침 뒤에도 있음');
    await p.mouse.click(...(await xy(p, n - 50, 80 + (100 * 30) / 60)));
    await p.keyboard.press('Delete');
    assert.equal((await D(p)).length, 0);
    await p.click('.toast button:has-text("되돌리기")');
    assert.equal((await D(p)).length, 1);
    assert.deepEqual(p.errors, []);
  }),
  run('피보나치 채널을 마우스로 세 점 찍어 그리고 레벨 고치기', async (s) => {
    const p = await open(b, s.url);
    await seen(p);
    const n = await last(p);
    await p.keyboard.press('Alt+n');
    for (const [i, v] of [
      [n - 100, 60],
      [n - 30, 120],
      [n - 60, 40],
    ]) {
      const q = await xy(p, i, v);
      await p.mouse.move(q[0] - 3, q[1]);
      await p.mouse.click(...q);
    }
    let d = (await D(p))[0];
    assert.equal(d?.type, 'fibChannel');
    assert.equal(d.points.length, 3);
    await p.click('.drawbar >> text=레벨');
    await p.waitForSelector('.levels');
    const on = d.levels.filter((l) => l.on).length;
    await p.click('.lvl input[type=checkbox] >> nth=0');
    await wait(60);
    d = (await D(p))[0];
    assert.notEqual(d.levels.filter((l) => l.on).length, on);
    await p.click('.dialog footer >> text=확인');
    assert.deepEqual(p.errors, []);
  }),
  run('종목 찾기: 이름, 초성, 한영 전환 잊음, 숫자로 봉 간격', async (s) => {
    const p = await open(b, s.url);
    await seen(p);
    await p.keyboard.type('NVDA', { delay: 5 });
    await p.waitForSelector('.res >> text=엔비디아');
    await p.keyboard.press('Enter');
    await ready(p, 'US:NVDA');
    await p.click('.sym');
    await p.keyboard.type('ㅅㅅㅈㅈ');
    await p.waitForSelector('.res >> text=삼성전자');
    await p.keyboard.press('Enter');
    await ready(p, 'KR:005930');
    await p.click('.sym');
    await p.keyboard.type('xptmffk');
    await p.waitForSelector('.res >> text=테슬라');
    await p.keyboard.press('Escape');
    await p.keyboard.type('60');
    await p.waitForSelector('.res.go');
    await p.keyboard.press('Enter');
    await p.waitForFunction(() => fibo.active.value.c.interval === '60');
    await ready(p, 'KR:005930|60');
    await p.keyboard.press('Space');
    await ready(p, 'KR:000660');
    assert.deepEqual(p.errors, []);
  }),
  run('휴대폰: 손가락으로 십자선을 밀어 추세선 긋기', async (s) => {
    const p = await open(b, s.url, PHONE);
    await seen(p);
    await p.tap('.pbar button:nth-child(3)');
    await p.tap('.tiles >> text=추세선');
    await p.waitForSelector('.place');
    const c = await p.context().newCDPSession(p),
      drag = async (x, y, dx, dy) => {
        await c.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
        for (let i = 1; i <= 8; i++)
          await c.send('Input.dispatchTouchEvent', {
            type: 'touchMove',
            touchPoints: [{ x: x + (dx * i) / 8, y: y + (dy * i) / 8 }],
          });
        await c.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      },
      cur = () => ev(p, () => ({ ...fibo.active.value.chart.cursor }));
    const c0 = await cur();
    await drag(200, 500, -90, 60);
    const c1 = await cur();
    assert.ok(c1.x < c0.x - 60 && c1.y > c0.y + 35, `손가락이 움직인 만큼 ${JSON.stringify([c0, c1])}`);
    await p.tap('.place');
    await drag(300, 300, 120, -100);
    const mid = await ev(p, () => {
      const c = fibo.active.value.chart;
      return { i: Math.round(c.I(c.cursor.x)), p: c.priceAt(c.main, c.cursor.y) };
    });
    await p.tap('.place');
    const d = (await D(p))[0];
    assert.equal(d?.type, 'trend');
    const e = await ev(p, (d) => fibo.active.value.chart.data.axis.indexOf(d.points[1].t), d);
    assert.ok(
      e === mid.i && Math.abs(d.points[1].p - mid.p) < 0.01,
      `십자선 자리에 찍힘 ${JSON.stringify([e, d.points[1].p, mid])}`,
    );
    assert.ok(await p.isVisible('.drawbar'), '그린 뒤 편집 막대');
    assert.deepEqual(p.errors, []);
  }),
  run('서버가 꺼진 동안 그린 그림이 다시 켜지면 저장된다', async (s) => {
    const p = await open(b, s.url);
    await seen(p);
    await saved(p);
    await s.stop();
    await p.waitForFunction(() => fibo.link.value === 'off', null, { timeout: 9000 });
    assert.ok(await p.isVisible('.save.warn'), '끊김을 보여 줌');
    await paste(p, clip());
    await wait(200);
    assert.equal((await D(p)).length, 1);
    await p.waitForSelector('.save >> text=기기에 보관');
    const s2 = await server(s.port, {}, s.data);
    try {
      await p.waitForFunction(() => fibo.link.value === 'on' && fibo.docs.pending.value === 0, null, {
        timeout: 15000,
      });
      const j = await (await fetch(s.url + 'api/sync?since=0')).json();
      assert.equal(j.docs.filter((d) => d.kind === 'drawing' && !d.deleted).length, 1, '서버에 저장됨');
    } finally {
      await s2.stop();
    }
  }),
  run('두 화면이 같은 그림을 실시간으로 나눠 본다', async (s) => {
    const [p, q] = await Promise.all([open(b, s.url), open(b, s.url, PHONE)]);
    await Promise.all([p, q].map((x) => x.waitForFunction(() => fibo.link.value === 'on')));
    await paste(p, clip());
    await q.waitForFunction(() => fibo.docs.list('drawing').length === 1, null, { timeout: 5000 });
    await ev(p, () => {
      const d = fibo.docs.list('drawing')[0];
      fibo.removeDrawing(d.id);
    });
    await q.waitForFunction(() => fibo.docs.list('drawing').length === 0, null, { timeout: 5000 });
  }),
  run('위험한 붙여넣기는 화면에 삽입되지 않는다', async (s) => {
    const p = await open(b, s.url);
    await seen(p);
    const pics = () => ev(p, () => document.querySelectorAll('img:not([src="/icon.svg"])').length);
    assert.equal(await pics(), 0);
    await paste(
      p,
      '<img src=x onerror="window.hacked=1"><div data-tradingview-clip="{&quot;sources&quot;:[{&quot;type&quot;:&quot;drawing&quot;,&quot;source&quot;:{&quot;type&quot;:&quot;<img src=x onerror=window.hacked=1>&quot;}}]}"></div>',
    );
    await wait(400);
    assert.equal(await ev(p, () => window.hacked), undefined);
    assert.equal(await pics(), 0, '붙여넣은 태그가 화면에 들어가지 않음');
    await p.keyboard.press('Escape');
    await wait(80);
    await paste(p, '', '그냥 글자');
    await wait(150);
    assert.ok(await p.isVisible('.toast'));
  }),
]);
await b.close();
console.table(res.map(([a, r, t]) => ({ 시험: a, 결과: r, ms: t })));
process.exit(res.some((r) => r[1] === '실패') ? 1 : 0);
