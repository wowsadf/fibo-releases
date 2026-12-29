/** TradingView 가져오기를 실제 서버·실제 Chrome에서 확인한다. 그림은 지어낸 것이다(tests/reference/make_clips.mjs). */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { D, PC, PHONE, ev, open, paste, ready, root, saved, seen, server, suite, wait } from './lib.mjs';
import { tmp } from '../tmp.ts';

const BTC = 'BINANCE:BTCUSDT',
  html = fs.readFileSync(path.join(root, 'tests/fixtures/tv-sample-10-drawings.html'), 'utf8'),
  // Binance에 실제로 있는 1시간봉의 시각
  H1 = JSON.parse(
    fs.readFileSync(path.join(root, 'tests/fixtures/binance-btcusdt-1h-times.json'), 'utf8'),
  ).runs.flatMap(([a, n]) => Array.from({ length: n }, (_, i) => a + i * 3600)),
  BASE = Date.UTC(2026, 2, 10, 9) / 1000,
  COUNTED = [-60000, -35000, -12000].map((n) => H1[H1.indexOf(BASE) + n]),
  iso = (t) => new Date(t * 1000).toISOString().slice(0, 16),
  placed = (p) =>
    p.waitForFunction(() => fibo.docs.list('drawing').every((d) => d.body.wait?.k !== 'check'), null, {
      timeout: 40000,
    }),
  go = (p, interval) => ev(p, ([s, i]) => fibo.openSymbol(s, i), [BTC, interval]),
  shots = path.join(root, '.cache/shots');
const start = async (b, s, o = PC, extra) => {
  const p = await open(b, s.url, o, extra);
  await seen(p);
  await go(p, '1W');
  await ready(p, `${BTC}|1W`);
  return p;
};
/** 캔버스 픽셀에서, 그 봉 위치의 선 높이를 가격으로 잰다 */
const measure = (p, id, bar, want) =>
  ev(
    p,
    ([id, bar, want]) => {
      const c = fibo.active.value.chart,
        m = c.main,
        g = c.layers[1].getContext('2d'),
        all = c.drawings;
      // 선만 잰다: 반투명 채움은 끈다
      c.setDrawings(
        all.filter((d) => d.origin?.id === id).map((d) => ({ ...d, style: { ...d.style, fillOn: false } })),
      );
      m.auto = false;
      const span = want * 0.02;
      m.lo = want - span;
      m.hi = want + span;
      c.space = 9;
      c.right = bar + 20;
      c.flush();
      const x = Math.round(c.X(bar) * c.dpr),
        im = g.getImageData(x, Math.round(m.top * c.dpr), 1, Math.round(m.h * c.dpr)).data;
      let w = 0,
        y = 0;
      for (let j = 0; j < im.length / 4; j++) {
        w += im[j * 4 + 3];
        y += im[j * 4 + 3] * (j + 0.5);
      }
      const prim = c.geometry(c.drawings[0]).prims.find((q) => q.k === 'line' && (q.level ?? 0) === 0),
        slope = (prim.b.y - prim.a.y) / (prim.b.x - prim.a.x),
        price =
          c.priceAt(m, y / w / c.dpr + Math.round(m.top * c.dpr) / c.dpr) - slope * (c.I((x + 0.5) / c.dpr) - bar);
      c.setDrawings(all);
      // 잴 수 있는 한계: 세로 0.6픽셀, 그리고 가파른 선에서는 가로 0.05픽셀만큼의 가격
      const px = (m.hi - m.lo) / m.h;
      return { price, px, tol: px * 0.6 + (Math.abs(slope) / c.space) * 0.05, on: w > 0 };
    },
    [id, bar, want],
  );

await suite(8950, [
  [
    '10개가 모두 들어오고 두 번 가져와도 10개, 자리와 가격이 원본과 같다',
    async (b, s) => {
      const p = await start(b, s);
      await paste(p, html);
      await p.waitForFunction(() => fibo.docs.list('drawing').length === 10);
      await placed(p);
      await p.waitForSelector('.dialog');
      await wait(300);
      assert.equal(await p.locator('.toast').count(), 0, '다 셌으면 세는 중이라는 말은 사라진다');
      await p.screenshot({ path: `${shots}/tv-report.png` });
      let L = await D(p);
      const k = L.find((d) => d.origin.id === 'smpA01');
      console.log('  smpA01:', k.points.map((q) => iso(q.t)).join(', '), '| 센 방법', k.origin.how);
      assert.equal(new Set(k.points.map((q) => q.t)).size, 3);
      assert.equal(iso(k.points[0].t), '2019-05-06T09:00');
      assert.equal(L.filter((d) => d.type === 'fibChannel').length, 2);
      assert.equal(L.filter((d) => d.type === 'trend').length, 8);
      assert.equal(L.filter((d) => d.wait).length, 0);
      await p.keyboard.press('Escape');
      await paste(p, html);
      await wait(700);
      L = await D(p);
      assert.equal(L.length, 10, '두 번 가져와도 10개');
      await p.keyboard.press('Escape');
      // 화면에 그려진 픽셀에서 잰 가격 = 원본 점의 가격
      const out = [];
      for (const id of ['smpA01', 'smpD04', 'smpE05', 'smpG07', 'smpJ10']) {
        const d = L.find((x) => x.origin.id === id);
        for (const [i, q] of d.points.slice(0, 2).entries()) {
          const bar = await ev(p, (t) => fibo.active.value.chart.data.axis.indexOf(t), q.t),
            r = await measure(p, id, bar, q.p);
          assert.ok(r.on, `${id} 점 ${i + 1}에 선이 없다`);
          assert.ok(Math.abs(r.price - q.p) < r.tol, `${id} 점 ${i + 1}: ${r.price} ≠ ${q.p}`);
          out.push({
            그림: id,
            점: i + 1,
            시각: iso(q.t),
            원본: +q.p.toFixed(2),
            '픽셀에서 잼': +r.price.toFixed(2),
            허용: +r.tol.toFixed(2),
          });
        }
      }
      console.table(out);
      // 다시 열어도 그대로
      await saved(p);
      await p.reload();
      await p.waitForFunction(() => window.fibo?.docs.list('drawing').length === 10);
      const by = (x) => Object.fromEntries(x.map((d) => [d.id, d.points]));
      assert.deepEqual(by(await D(p)), by(L));
      assert.deepEqual(p.errors, []);
    },
  ],
  [
    '60분봉에서는 원본의 봉 수 그대로, 로그로 바꿔도 점은 제자리다',
    async (b, s) => {
      const p = await start(b, s);
      await paste(p, html);
      await p.waitForFunction(() => fibo.docs.list('drawing').length === 10);
      await placed(p);
      await p.keyboard.press('Escape');
      await go(p, '60');
      await ready(p, `${BTC}|60`);
      const n = await ev(
        p,
        (base) => {
          const c = fibo.active.value.chart,
            d = c.drawings.find((x) => x.origin.id === 'smpA01'),
            i = c.data.axis.indexOf(base);
          return c.geometry(d).P.map((q) => q.x - i);
        },
        BASE,
      );
      assert.deepEqual(n, [-60000, -35000, -12000]);
      const y = (log) =>
        ev(
          p,
          (log) => {
            const c = fibo.active.value.chart;
            return c.drawings.map((d) => c.geometry(d).P.map((q) => (log ? Math.exp(q.y) : q.y)));
          },
          log,
        );
      const lin = await y(false);
      await ev(p, () => fibo.toggleScale('log'));
      await wait(300);
      assert.equal(await ev(p, () => fibo.active.value.chart.scale), 'log');
      const log = await y(true);
      lin.flat().forEach((v, i) => assert.ok(Math.abs(v / log.flat()[i] - 1) < 1e-9));
      await p.screenshot({ path: `${shots}/tv-60-log.png` });
      assert.deepEqual(p.errors, []);
    },
  ],
  [
    '과거 봉을 받지 못하면 보관하고 알려 주며, 받게 되면 저절로 그린다',
    async (b, s) => {
      const p = await start(b, s);
      // 화면 위치가 없는 원본(검산할 수 없음) + 과거 봉이 있는 척하지 않는 서버
      const bare = html.replaceAll('geometry', 'geometri');
      await p.route('**/api/place', async (r) => {
        const q = r.request().postDataJSON();
        await r.fulfill({
          json: {
            items: q.items.map((i) => ({
              id: i.id,
              t: i.points.map((x) => x.t + x.n * 3600),
              how: 'calendar',
              wait: { k: 'short', iv: '60', need: 59333, since: Date.UTC(2024, 8, 14) / 1000 },
            })),
          },
        });
      });
      await paste(p, bare);
      await p.waitForFunction(() => fibo.docs.list('drawing').length === 10);
      await placed(p);
      await p.waitForSelector('.dialog');
      await wait(300);
      await p.screenshot({ path: `${shots}/tv-wait.png` });
      assert.match(await p.textContent('.dialog'), /59,333봉이 필요/);
      await p.keyboard.press('Escape');
      assert.match(await p.textContent('.legend .held'), /그리지 않은 그림 2개/);
      assert.equal(await ev(p, () => fibo.active.value.chart.drawings.length), 8, '틀린 자리에 그리지 않는다');
      await ev(p, () => fibo.setLayout({ panel: 'drawings' }));
      await wait(300);
      await p.screenshot({ path: `${shots}/tv-wait-panel.png` });
      // 서버가 셀 수 있게 됨 → 다시 세기
      await p.unroute('**/api/place');
      await p.click('.waits >> text=다시 세기');
      await p.waitForFunction(() => fibo.docs.list('drawing').filter((d) => d.body.wait).length === 1, null, {
        timeout: 40000,
      });
      await p.click('.waits >> text=거래 달력으로 세어 그리기');
      await p.waitForFunction(() => fibo.active.value.chart.drawings.length === 10);
      assert.equal(await p.locator('.held').count(), 0);
      assert.deepEqual(p.errors, []);
    },
  ],
  [
    '서버가 꺼진 채 가져온 그림도 잃지 않고, 연결되면 세어 그린다',
    async (b, s) => {
      const p = await start(b, s);
      await p.route('**/api/place', (r) => r.abort());
      await paste(p, html);
      await p.waitForFunction(() => fibo.docs.list('drawing').length === 10);
      await wait(1500);
      const L = await D(p);
      assert.equal(L.filter((d) => d.wait?.k === 'check').length, 2);
      assert.equal(await ev(p, () => fibo.active.value.chart.drawings.length), 8);
      await p.unroute('**/api/place');
      await placed(p);
      assert.equal(await ev(p, () => fibo.active.value.chart.drawings.length), 10);
      assert.equal((await D(p)).filter((d) => d.wait).length, 0);
    },
  ],
  [
    '예전 해석으로 저장된 그림을 켤 때 다시 계산한다',
    async (b, s) => {
      const p = await start(b, s);
      await paste(p, html);
      await p.waitForFunction(() => fibo.docs.list('drawing').length === 10);
      await placed(p);
      await saved(p);
      await p.context().close();
      // 예전 저장 모양으로 되돌린다: 화면 위치 없는 원본, 규칙 번호 없음, 틀린 시각
      const db = new DatabaseSync(path.join(s.data, 'user.db')),
        want = {};
      for (const r of db.prepare("SELECT id,body FROM docs WHERE kind='drawing'").all()) {
        const d = JSON.parse(r.body),
          { clip, rule, at, how, bars, cal, view, ...o } = d.origin;
        want[r.id] = d.points.map((q) => q.t);
        const old = {
          ...d,
          points: d.points.map((q, i) => {
            const w = o.raw.source.points[i];
            return { t: w.time_t + (o.id === 'smpJ10' ? w.offset * 7200 : 0), p: q.p };
          }),
          origin: {
            ...o,
            raw: o.raw.source,
            ...(o.id === 'smpA01' ? { at: [BASE, BASE, BASE] } : {}),
          },
        };
        db.prepare("UPDATE docs SET body=? WHERE kind='drawing' AND id=?").run(JSON.stringify(old), r.id);
      }
      db.close();
      const q = await open(b, s.url);
      await q.waitForFunction(
        () => fibo.docs.list('drawing').find((d) => d.body.origin.id === 'smpA01')?.body.origin.rule === 2,
        null,
        { timeout: 40000 },
      );
      const L = await D(q),
        k = L.find((d) => d.origin.id === 'smpA01'),
        g = L.find((d) => d.origin.id === 'smpJ10');
      // 원본에 화면 위치가 없으므로 실제 봉을 센 값이 된다
      assert.deepEqual(
        k.points.map((x) => x.t),
        COUNTED,
      );
      assert.deepEqual(
        g.points.map((x) => x.t),
        want[g.id],
      );
      // 같은 원본을 다시 붙여넣으면 화면 위치로 검산해 자리가 바로잡힌다
      await seen(q);
      await paste(q, html);
      await q.waitForFunction(
        () => fibo.docs.list('drawing').find((d) => d.body.origin.id === 'smpA01')?.body.origin.how === 'calendar',
        null,
        { timeout: 40000 },
      );
      assert.equal((await D(q)).length, 10);
      assert.deepEqual(
        (await D(q)).find((d) => d.origin.id === 'smpA01').points.map((x) => x.t),
        want[k.id],
      );
    },
  ],
  [
    '백업 파일 하나로 원본까지 옮겨지고, 휴대폰에서도 같은 자리에 보인다',
    async (b, s) => {
      const p = await start(b, s);
      await paste(p, html);
      await p.waitForFunction(() => fibo.docs.list('drawing').length === 10);
      await placed(p);
      await saved(p);
      const f = await (await fetch(`${s.url}api/backup`)).json();
      assert.equal(f.docs.filter((d) => d.kind === 'import').length, 1);
      assert.equal(f.docs.find((d) => d.kind === 'import').body.sources.length, 10);
      const t = await server(8970, {}, tmp());
      try {
        const r = await fetch(`${t.url}api/restore?mode=merge`, {
          method: 'POST',
          headers: { 'content-type': 'application/json', 'x-fibo': '1', origin: t.url.slice(0, -1) },
          body: JSON.stringify(f),
        });
        assert.ok(r.ok, await r.text());
        const q = await start(b, t, PHONE, { colorScheme: 'dark' });
        await q.waitForFunction(() => fibo.active.value.chart.drawings.length === 10);
        assert.deepEqual(
          (await D(q)).map((d) => JSON.stringify(d.points)).sort(),
          (await D(p)).map((d) => JSON.stringify(d.points)).sort(),
        );
        await wait(300);
        await q.screenshot({ path: `${shots}/tv-phone.png` });
        assert.deepEqual(q.errors, []);
      } finally {
        await t.stop();
      }
    },
  ],
  [
    '분할이 있었던 종목(MNST): 5분봉으로 두 달보다 오래전에 찍은 점도 그리고, 가격을 두 번 나누지 않는다',
    async (b, s) => {
      const p = await open(b, s.url);
      await seen(p);
      const day = await (await fetch(`${s.url}api/bars?s=US:MNST&i=1D`)).json(),
        at = (x) => day.t.findIndex((t) => iso(t).startsWith(x)),
        a = at('2026-04-15'),
        z = at('2026-11-18'),
        base = day.t[at('2026-12-23')],
        one = (id, interval, adj, pts) => ({
          type: 'drawing',
          source: {
            type: 'LineToolTrendLine',
            id,
            state: { linecolor: '#f5a623', linewidth: 2, interval, symbol: 'NASDAQ:MNST', adjustedToSplitTime: adj },
            points: pts.map(([time_t, offset, price]) => ({ time_t, offset, price, interval })),
          },
        }),
        before = 1780000000, // 2026-08-11 분할 전
        sources = [
          one('five', '5', 1798000000, [[base, -78 * 150, 40], [base, 0, 45]]), // prettier-ignore
          one('raw', '1D', before, [[day.t[a], 0, day.h[a] * 2], [day.t[z], 0, day.h[z] * 2]]), // prettier-ignore
          one('done', '1D', before, [[day.t[a], 0, day.h[a]], [day.t[z], 0, day.h[z]]]), // prettier-ignore
        ];
      await paste(p, `<span data-tradingview-clip="${JSON.stringify({ sources }).replaceAll('"', '&#34;')}">x</span>`);
      await p.waitForSelector('text=가져온 결과', { timeout: 40000 });
      const L = Object.fromEntries((await D(p)).map((d) => [d.origin.id, d]));
      assert.equal(L.five.wait, undefined);
      assert.equal(iso(L.five.points[0].t), '2026-05-19T17:00'); // 거래일 150일 앞의 같은 시각
      assert.ok(L.five.origin.sure > 500);
      await ev(p, () => {
        fibo.dialog.value = null;
        fibo.openSymbol('US:MNST', '1D');
      });
      await ready(p, 'US:MNST|1D');
      const y = await ev(
        p,
        ([a, z]) => {
          const c = fibo.active.value.chart;
          return Object.fromEntries(
            c.drawings
              .map((d) => [d.origin.id, d.points.map((q) => q.p * c.factor(d))])
              .concat([['bar', [c.data.bars.h[a], c.data.bars.h[z]]]]),
          );
        },
        [a, z],
      );
      for (const id of ['raw', 'done'])
        y[id].forEach((v, i) => assert.ok(Math.abs(v - y.bar[i]) < 0.02, `${id} ${v} ${y.bar[i]}`));
      assert.deepEqual(p.errors, []);
    },
  ],
]);
