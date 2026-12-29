/** 상위 봉 지표, 기간별 매물대, 자동 패턴, 표로 저장, 관심목록 알림을 실제 화면에서 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { PC, PHONE, ev, open, ready, saved, seen, server, suite, wait } from './lib.mjs';

const uses = (p, L) => ev(p, (L) => fibo.active.value.set({ uses: L }), L),
  to = async (p, i) => {
    await ev(p, (i) => fibo.setInterval_(i), i);
    await p.waitForFunction(
      (i) => fibo.active.value.status.value === 'ready' && fibo.active.value.shownKey.includes(`|${i}|`),
      i,
    );
  };

await suite(8880, [
  [
    '상위 봉 지표: 1시간봉에 겹친 일봉 EMA가 일봉 차트의 EMA와 같다',
    async (b, s) => {
      const p = await open(b, s.url);
      await seen(p);
      const E = [{ uid: 'e', id: 'ema', inputs: { n: 20 } }];
      await to(p, '1D');
      await uses(p, E);
      const day = await ev(p, () => {
        const c = fibo.active.value;
        return c.s.bars.k.map((k, i) => [k, c.chart.value('e').ma[i]]).slice(-40);
      });
      await to(p, '60');
      await uses(p, [{ ...E[0], tf: '1D' }]);
      await p.waitForFunction(() => fibo.active.value.chart.value('e')?.ma.at(-1) > 0);
      // 그날의 마지막 1시간봉부터 그날의 값이 나온다
      const hour = await ev(p, () => {
        const c = fibo.active.value,
          B = c.s.bars,
          cal = c.s.axis.cal,
          m = {};
        B.t.forEach((t, i) => {
          const d = cal.dayOf(t);
          // 일찍 닫는 날에는 공급원이 마지막 봉을 빼먹기도 한다. 장이 끝날 때까지 봉이 있는 날만 견준다
          if (t + 3600 >= cal.segments(d, false)[0].end) m[d] = c.chart.value('e').ma[i];
        });
        return m;
      });
      let n = 0;
      for (const [k, v] of day.slice(0, -1))
        if (hour[k] !== undefined) {
          assert.ok(Math.abs(hour[k] - v) < 1e-9, `${k}: ${hour[k]} / ${v}`);
          n++;
        }
      assert.ok(n > 30, `견준 날 ${n}`);
      await wait(150);
      assert.match(await p.locator('.legend, .lg, main').first().textContent(), /EMA 20 · 1일/);
      // 차트가 더 길어지면 거짓 값을 그리지 않고 쉰다
      await to(p, '1W');
      await wait(150);
      assert.match(await p.locator('main').first().textContent(), /차트보다 짧은 봉이라 쉽니다/);
      assert.deepEqual(p.errors, []);
    },
  ],
  [
    '자동 패턴과 매물대가 오류 없이 그려지고, 새로고침 뒤에도 남는다',
    async (b, s) => {
      const p = await open(b, s.url);
      await seen(p);
      await to(p, '1D');
      await uses(p, [
        { uid: 'a', id: 'shape', inputs: {} },
        { uid: 'b', id: 'candle', inputs: { doji: 'on' } },
        { uid: 'c', id: 'svp', inputs: {} },
      ]);
      await wait(300);
      const r = await ev(p, () => {
        const c = fibo.active.value.chart;
        return {
          shapes: c.shapes.get('a').length,
          marks: c.marks.get('b').length,
          text: c.foundText({ uid: 'a', id: 'shape' }, 1e9)?.text,
        };
      });
      assert.ok(r.shapes > 3 && r.marks > 50, JSON.stringify(r));
      assert.match(r.text, /\d+번 중 \d+번 목표에 닿음/);
      // 여러 배율로 훑으며 그려 본다
      for (const sp of [0.4, 1.5, 6, 20, 60]) {
        await ev(
          p,
          (sp) => {
            const c = fibo.active.value.chart;
            c.space = sp;
            c.home();
            c.mark(7);
          },
          sp,
        );
        await wait(80);
      }
      for (const i of ['60', '5', '1W', '1M']) {
        await to(p, i);
        await wait(120);
      }
      await saved(p);
      await p.reload();
      await ready(p, 'US:PLTR');
      assert.deepEqual(await ev(p, () => fibo.active.value.c.uses.map((u) => u.id)), ['shape', 'candle', 'svp']);
      assert.deepEqual(p.errors, []);
    },
  ],
  [
    '차트 자료를 표로 저장: 봉과 지표 값이 화면과 같다',
    async (b, s) => {
      const p = await open(b, s.url);
      await seen(p);
      await to(p, '1D');
      await uses(p, [{ uid: 'e', id: 'ema', inputs: { n: 20 } }]);
      await wait(150);
      // 파일을 만드는 바로 그 순간의 화면 값을 적어 둔다. 나중에 읽으면 그사이 들어온 시세와 견주게 된다
      await ev(p, () => {
        const make = URL.createObjectURL;
        URL.createObjectURL = (x) => {
          const c = fibo.active.value,
            b = c.s.bars,
            n = b.t.length - 1;
          window.__then = { n, c: b.c[n], v: b.v[n], e: c.chart.value('e').ma[n], k: b.k[n] };
          return make.call(URL, x);
        };
      });
      await p.keyboard.press('Control+k');
      await p.keyboard.type('표로 저장');
      const [d] = await Promise.all([p.waitForEvent('download'), p.keyboard.press('Enter')]);
      assert.equal(d.suggestedFilename(), 'PLTR-1D.csv');
      const f = `${s.data}/a.csv`;
      await d.saveAs(f);
      const L = fs.readFileSync(f, 'utf8').split('\r\n'),
        B = await ev(p, () => window.__then),
        later = await ev(p, () => fibo.active.value.s.bars.v.at(-1));
      if (later !== B.v) console.log(`내보낸 뒤 시세가 들어옴: 거래량 ${B.v} → ${later}`);
      assert.equal(L[0].charCodeAt(0), 0xfeff);
      assert.match(L[0], /"날짜","시가","고가","저가","종가","거래량","EMA 20 EMA"/);
      assert.equal(L.length, B.n + 2);
      const z = L.at(-1).split(',');
      assert.equal(z[0], new Date(B.k * 864e5).toISOString().slice(0, 10));
      assert.ok(Math.abs(+z[4] - B.c) < 1e-6 && +z[5] === B.v && Math.abs(+z[6] - B.e) < 1e-6);
    },
  ],
  [
    '관심목록 전체 알림을 화면에서 만들면 서버가 목록의 종목을 본다',
    async (b, s) => {
      const p = await open(b, s.url);
      await seen(p);
      await ev(
        p,
        () => (fibo.dialog.value = { k: 'alert', a: { kind: 'condition', expr: 'close > 0', interval: '1D' } }),
      );
      const pick = p.getByRole('dialog').getByLabel('어느 종목');
      await pick.selectOption({ index: 1 });
      assert.match(await pick.locator('option:checked').textContent(), /관심종목 전체 \(\d+개\)/);
      await p.getByRole('button', { name: '알림 켜기' }).click();
      await saved(p);
      const a = await ev(p, () => fibo.docs.list('alert')[0].body);
      assert.ok(a.list);
      assert.ok(await ev(p, (id) => !!fibo.docs.peek('watchlist', id), a.list), '목록도 함께 저장된다');
      // 처음에는 지금 봉을 기준으로 삼는다: 조건이 이미 맞는 종목들이 하나로 묶여 온다
      await p.waitForFunction(
        () =>
          fetch('/api/fired')
            .then((r) => r.json())
            .then((r) => JSON.stringify(r).includes('외 ')),
        null,
        { timeout: 45000, polling: 1500 },
      );
      await p.keyboard.press('Alt+3');
      await wait(200);
      assert.match(await p.locator('.panel').textContent(), /전체/);
    },
  ],
  [
    '전일 고가·저가·종가와 피벗이 그 전 거래일의 일봉에서 나오고, 봉 간격을 바꾸면 기간도 바뀐다',
    async (b, s) => {
      const p = await open(b, s.url);
      await seen(p);
      await to(p, '5');
      await uses(p, [
        { uid: 'p', id: 'prev', inputs: { back: 3 } },
        { uid: 'v', id: 'pivot', inputs: { back: 3 } },
      ]);
      await p.waitForFunction(() => fibo.active.value.chart.value('p')?.h.at(-1) > 0);
      const got = await ev(p, () => {
        const c = fibo.active.value,
          B = c.s.bars,
          cal = c.s.axis.cal,
          P = c.chart.value('p'),
          V = c.chart.value('v'),
          m = {};
        // 그날의 모든 봉이 같은 값이어야 한다. 마지막 봉이 벌써 오늘 값으로 넘어가면 안 된다
        B.t.forEach((t, i) => {
          const d = cal.dayOf(t);
          (m[d] ??= new Set()).add([P.h[i], P.l[i], P.c[i], V.p[i], V.r1[i]].join());
        });
        for (const d in m) {
          if (m[d].size !== 1) throw new Error(`${d}일의 값이 ${m[d].size}가지`);
          m[d] = [...m[d]][0].split(',').map(Number);
        }
        return m;
      });
      const day = await ev(p, () => fetch('/api/bars?s=US%3APLTR&i=1D').then((r) => r.json())),
        cal = await ev(p, () => fibo.active.value.s.axis.iv.id);
      assert.equal(cal, '5');
      const D = day.t.map((t) => Math.floor(t / 86400)), // 뉴욕 낮의 날짜는 UTC 날짜와 같다
        days = Object.keys(got).map(Number).sort((a, b) => a - b); // prettier-ignore
      let seenDays = 0;
      for (const d of days) {
        const i = D.indexOf(d);
        if (i < 1 || !(got[d][0] > 0)) continue;
        const [h, l, c] = [day.h[i - 1], day.l[i - 1], day.c[i - 1]],
          pv = (h + l + c) / 3;
        [h, l, c, pv, 2 * pv - l].forEach((w, k) =>
          assert.ok(Math.abs(got[d][k] - w) < 1e-6, `${d} ${k} ${got[d][k]} ${w}`),
        );
        seenDays++;
      }
      assert.equal(seenDays, 3, '마지막 세 기간만 보인다');
      const label = () => p.locator('.legend .ind .in').allInnerTexts();
      assert.deepEqual(await label(), ['지난 고저 · 전일', '피벗 전통 · 전일']);
      await to(p, '60');
      await p.waitForFunction(() => fibo.active.value.chart.value('p')?.h.at(-1) > 0);
      assert.deepEqual(await label(), ['지난 고저 · 전주', '피벗 전통 · 전주']);
      await to(p, '1D');
      await p.waitForFunction(() => fibo.active.value.chart.value('p')?.h.at(-1) > 0);
      assert.deepEqual(await label(), ['지난 고저 · 전월', '피벗 전통 · 전월']);
      assert.deepEqual(p.errors, []);
    },
  ],
  [
    '지표 이름 옆의 숫자: 자리가 있으면 모두 보이고, 휴대폰에서 모자라면 잘린 숫자 대신 통째로 빠진다',
    async (b, s) => {
      const U = [
        { uid: 'p', id: 'pivot', inputs: {} },
        { uid: 'm', id: 'mas', inputs: {} },
        { uid: 'x', id: 'vortex', inputs: {} },
        { uid: 'r', id: 'rvol', inputs: {} },
        { uid: 'k', id: 'kst', inputs: {} },
      ];
      // 줄마다 [온전히 보이는 숫자, 일부만 보이는 숫자, 모든 숫자]
      const read = (p) =>
        ev(p, () =>
          Object.fromEntries(
            [...document.querySelectorAll('.legend .ind')].map((r) => {
              const v = r.querySelector('.vals'),
                q = v.getBoundingClientRect(),
                w = document.querySelector('main canvas, .phone canvas').getBoundingClientRect().right,
                B = [...v.querySelectorAll('b')].map((e) => e.getBoundingClientRect()),
                row = B.filter((e) => e.top < q.bottom - 4);
              return [
                r.querySelector('.in').textContent.split(' ')[0],
                [
                  row.filter((e) => e.right <= q.right + 0.6 && e.right <= w).length,
                  row.filter((e) => e.right > q.right + 0.6 || e.right > w).length,
                  B.length,
                ],
              ];
            }),
          ),
        );
      for (const o of [PC, PHONE]) {
        const p = await open(b, s.url, o);
        await seen(p);
        await to(p, '15');
        await uses(p, U);
        await p.waitForFunction(() => fibo.active.value.chart.value('p')?.p.at(-1) > 0);
        await wait(400);
        const r = await read(p);
        assert.equal(Object.keys(r).length, 5, JSON.stringify(r));
        for (const [k, [whole, cut, all]] of Object.entries(r)) {
          assert.equal(cut, 0, `${k}: 잘린 숫자가 있다`);
          assert.ok(o === PC ? whole === all : whole >= 1, `${k} ${whole}/${all}`);
        }
        assert.deepEqual([r.VI, r.KST].map((x) => x[0]), [2, 2]); // prettier-ignore
        assert.deepEqual(p.errors, []);
      }
    },
  ],
  [
    '지표 이름의 종 단추로 알림을 만들고, 고친 값이 저장되고, 서버가 문제 없이 본다',
    async (b, s) => {
      const p = await open(b, s.url);
      await seen(p);
      await ev(p, () => fibo.openSymbol('BYBIT:BTCUSDT', '1'));
      await ready(p, 'BYBIT:BTCUSDT|1');
      await uses(p, [{ uid: 'r', id: 'rsi', inputs: { n: 9 } }]);
      const row = p.locator('.legend .ind', { hasText: 'RSI' });
      await row.hover();
      await row.getByRole('button', { name: '이 지표로 알림' }).click();
      const box = p.getByRole('dialog');
      assert.match(await box.textContent(), /1분봉이 마감할 때 RSI 9가 70 위로 올라가면 알립니다/);
      await box.getByLabel('정한 값').fill('50');
      await box.getByLabel('정한 값').press('Tab');
      await box
        .getByRole('radio', { name: '지나면' })
        .or(box.getByRole('button', { name: '지나면' }))
        .first()
        .click();
      assert.match(await box.textContent(), /RSI 9가 50을 지나면 알립니다/);
      await p.getByRole('button', { name: '알림 켜기' }).click();
      await saved(p);
      const a = await ev(p, () => fibo.docs.list('alert')[0].body);
      assert.deepEqual(
        [a.kind, a.op, a.ind],
        ['condition', 'cross', { id: 'rsi', inputs: { n: 9 }, plot: 'r', to: 50 }],
      );
      await p.keyboard.press('Alt+3');
      await p.locator('.panel').getByText('RSI 9가 50을 지나면').waitFor();
      // 고칠 때 만든 그대로 열리고, 조건식으로 바꾸면 지표는 떼어진다
      await ev(p, () => (fibo.dialog.value = { k: 'alert', a: fibo.docs.list('alert')[0].body }));
      assert.match(await box.textContent(), /RSI 9가 50을 지나면/);
      await box
        .getByRole('radio', { name: '조건식' })
        .or(box.getByRole('button', { name: '조건식' }))
        .first()
        .click();
      await box.getByRole('button', { name: '거래량 3배' }).click();
      await p.getByRole('button', { name: '저장', exact: true }).click();
      await saved(p);
      const c = await ev(p, () => fibo.docs.list('alert')[0].body);
      assert.equal(c.ind, undefined);
      assert.match(c.expr, /volume/);
      const st = await ev(p, () => fetch('/api/fired').then((r) => r.json()));
      assert.ok(!JSON.stringify(st.problems ?? {}).includes('지표'), JSON.stringify(st.problems));
      assert.deepEqual(p.errors, []);
    },
  ],
  [
    '차트 종류: 모두 서로 다른 모양으로, 어떤 확대 배율과 눈금에서도 오류 없이 그려진다',
    async (b, s) => {
      const p = await open(b, s.url);
      await seen(p);
      await to(p, '1D');
      await uses(p, []);
      await p.getByRole('button', { name: '차트 종류' }).click();
      const names = await p.locator('.menu [role=menuitem], .menu button').allInnerTexts();
      await p.keyboard.press('Escape');
      assert.ok(names.length >= 12, names.join());
      const r = await ev(p, async () => {
        const c = fibo.active.value,
          out = {},
          h = c.chart;
        for (const kind of [
          'candle',
          'hollow',
          'volc',
          'bar',
          'hl',
          'line',
          'step',
          'area',
          'hlc',
          'base',
          'col',
          'ha',
        ]) {
          c.set({ kind });
          await new Promise((r) => setTimeout(r, 60));
          for (const scale of ['log', 'lin'])
            for (const space of [0.2, 1.5, 4, 40]) {
              fibo.setChartPref('US:PLTR', { scale, invert: space === 4 });
              h.space = space;
              h.home();
              h.drawMain();
            }
          h.space = 9;
          h.home();
          h.drawMain();
          const cv = document.querySelector('main canvas');
          out[kind] = cv.toDataURL().length + ':' + cv.toDataURL().slice(2000, 9000);
        }
        return out;
      });
      assert.equal(new Set(Object.values(r)).size, 12, '모두 다르게 그려진다');
      assert.deepEqual(p.errors, []);
    },
  ],
]);
