/** 비교 차트의 % 기준과, 두 종목의 비율·차이 차트를 실제 화면에서 시험한다. */
import assert from 'node:assert/strict';
import { D, PC, PHONE, clip, ev, open, paste, ready, saved, seen, settled, suite, wait } from './lib.mjs';

const go = async (p, set, sym = set.symbol, timeout = 25000) => {
  await ev(p, (o) => fibo.active.value.set(o), { compare: [], ...set });
  await ready(p, sym, timeout);
};
/** 비교선이 화면에 실제로 그려진 높이를 화소에서 읽고, 눈금·꼬리표·왼쪽 위 글자가 뜻하는 값과 함께 돌려준다 */
const read = (p) =>
  ev(p, () => {
    const a = fibo.active.value,
      c = a.chart,
      o = c.compare[0],
      B = a.s.bars.c,
      from = Math.max(0, Math.ceil(c.I(0))),
      n = B.length - 1,
      hex = getComputedStyle(document.querySelector('.legend .key')).backgroundColor.match(/\d+/g).map(Number),
      cv = c.host.querySelector('canvas'),
      dpr = cv.width / cv.getBoundingClientRect().width,
      // 봉에 가리지 않는 마지막 두 봉의 한가운데에서 비교선의 색을 찾는다
      x = Math.round(c.X(n - 0.5) * dpr),
      px = cv.getContext('2d').getImageData(x, 0, 1, cv.height).data,
      hit = [];
    // 선이 두 화소에 걸치면 색이 배경과 섞인다. 배경에서 선 색 쪽으로 얼마나 갔는지로 찾는다
    const count = {};
    for (let y = 0; y < cv.height; y++) {
      const k = px.slice(y * 4, y * 4 + 3).join();
      count[k] = (count[k] ?? 0) + 1;
    }
    const bg = Object.entries(count)
      .sort((a, b) => b[1] - a[1])[0][0]
      .split(',')
      .map(Number);
    for (let y = 0; y < cv.height; y++) {
      const m = (px[y * 4] - bg[0]) / (hex[0] - bg[0]);
      if (m > 0.4 && [1, 2].every((k) => Math.abs(px[y * 4 + k] - (bg[k] + m * (hex[k] - bg[k]))) < 25))
        hit.push(y / dpr);
    }
    const want = (o.values[n] / o.values[from] - 1) * 100,
      y = (pct) => c.Y(c.main, (pct / 100 + 1) * B[from]);
    return {
      want,
      line: hit.length ? hit.reduce((x, y) => x + y, 0) / hit.length : null,
      axis: y(((o.values[n] + o.values[n - 1]) / 2 / o.values[from] - 1) * 100),
      legend: parseFloat(
        document
          .querySelector('.legend .ind')
          .innerText.replace('−', '-')
          .match(/[+-][\d.]+/)[0],
      ),
      from,
    };
  });

await suite(8900, [
  [
    '비교 차트: 선, 눈금, 왼쪽 위의 %가 모두 같은 값을 가리킨다',
    async (b, s) => {
      const p = await open(b, s.url);
      await seen(p);
      await go(p, { symbol: 'US:PLTR', interval: '1D', compare: ['US:QQQ'] });
      await p.waitForFunction(() => fibo.active.value.chart.compare.length === 1);
      await settled(p, 'US:PLTR', 'US:QQQ');
      const froms = new Set();
      // 처음 연 그대로, 그리고 여러 자리와 배율로 옮겨 가며
      for (const [back, space] of [null, [0, 6], [3.3, 7.7], [11.6, 5.1], [2.5, 12]].map((x) => x ?? [])) {
        if (space)
          await ev(
            p,
            ([back, space]) => {
              const c = fibo.active.value.chart;
              c.space = space;
              c.right = c.last + 6 - back / 10;
              c.mark(7);
            },
            [back, space],
          );
        await wait(350);
        const r = await read(p);
        froms.add(r.from);
        assert.ok(Math.abs(r.legend - r.want) < 0.006, `왼쪽 위 ${r.legend}, 맞는 값 ${r.want}`);
        assert.ok(r.line !== null && Math.abs(r.line - r.axis) < 2, `선 ${r.line}, 눈금 ${r.axis}`);
      }
      assert.ok(froms.size >= 4, '기준 봉이 바뀌는 경우를 시험함');
      // 다음 화면이 그려지기 전에 글자만 다른 기준으로 쓰였다가 돌아와도, 틀린 숫자가 남지 않는다
      await ev(p, async () => {
        const a = fibo.active.value,
          c = a.chart,
          was = c.right,
          raf = window.requestAnimationFrame;
        window.requestAnimationFrame = () => 1;
        c.right = was - 37;
        a.rev.value++;
        await new Promise((r) => setTimeout(r, 60));
        c.right = was;
        window.requestAnimationFrame = raf;
        c.raf = 0;
        c.mark(7);
      });
      await wait(350);
      const back = await read(p);
      assert.ok(Math.abs(back.legend - back.want) < 0.006, `돌아온 뒤 왼쪽 위 ${back.legend}, 맞는 값 ${back.want}`);
      assert.deepEqual(p.errors, []);
    },
  ],
  [
    '비교 차트에서 비율 차트로 넘어가고, 그림이 비율 종목에 남는다',
    async (b, s) => {
      const p = await open(b, s.url);
      await seen(p);
      await go(p, { symbol: 'US:PLTR', interval: '1D', compare: ['US:QQQ'] });
      await p.waitForFunction(() => fibo.active.value.chart.compare.length === 1);
      await p.locator('.legend .ind').first().hover();
      await p.getByRole('button', { name: /비율 차트로 보기/ }).click();
      await ready(p, 'US:PLTR/US:QQQ', 25000);
      const [me, a, q] = await ev(p, async () => {
        const f = (s) => fetch(`/api/bars?s=${encodeURIComponent(s)}&i=1D`).then((r) => r.json());
        return Promise.all(['US:PLTR/US:QQQ', 'US:PLTR', 'US:QQQ'].map(f));
      });
      const A = new Map(a.t.map((t, i) => [t, a.c[i]])),
        Q = new Map(q.t.map((t, i) => [t, q.c[i]]));
      for (let i = 0; i < me.t.length - 1; i++)
        assert.ok(Math.abs(me.c[i] / (A.get(me.t[i]) / Q.get(me.t[i])) - 1) < 1e-9);
      assert.ok(me.t.length > 1000);
      // 그림을 그리고 다시 열어도 남는다
      await ev(p, () => {
        const B = fibo.active.value.s.bars;
        fibo.docs.put('drawing', 'r1', {
          id: 'r1',
          symbol: 'US:PLTR/US:QQQ',
          type: 'trend',
          points: [B.t.length - 90, B.t.length - 20].map((i) => ({ t: B.t[i], p: B.c[i] })),
          style: { color: '#2f74b5', width: 1, dash: 0 },
          z: 1,
          visible: true,
          locked: false,
          splitAt: 2e9,
          createdAt: 1,
        });
      });
      await saved(p);
      await p.reload();
      await ready(p, 'US:PLTR/US:QQQ', 25000);
      await p.waitForFunction(() => fibo.docs.list('drawing').length === 1, null, { timeout: 5000 });
      assert.equal((await D(p))[0].symbol, 'US:PLTR/US:QQQ');
      assert.deepEqual(p.errors, []);
    },
  ],
  [
    '찾기: PLTR/QQQ는 비율로, USD/KRW와 BRK/B는 한 종목으로 찾는다',
    async (b, s) => {
      const p = await open(b, s.url);
      await seen(p);
      const first = async (q) => {
        await ev(p, () => (fibo.dialog.value = { k: 'search' }));
        await p.locator('.sbox input').fill(q);
        await wait(900);
        return p.locator('.srow').first().innerText();
      };
      assert.match(await first('PLTR/QQQ'), /PLTR\/QQQ[\s\S]*팔란티어 ÷/);
      assert.match(await first('USD/KRW'), /USDKRW/);
      assert.match(await first('BRK/B'), /BRK\.B/);
      assert.match(await first('브렌트 - WTI'), /브렌트·WTI/);
      assert.match(await first('김프'), /김치 프리미엄/);
      await p.keyboard.press('Enter');
      await ready(p, 'UPBIT:BTCKRW/BINANCE:BTCUSDT/FX:USDKRW', 25000);
      const v = await ev(p, () => fibo.active.value.s.bars.c.at(-1));
      assert.ok(v > 0.8 && v < 1.3, `김치 프리미엄 ${v}`);
      assert.deepEqual(p.errors, []);
    },
  ],
  [
    '비율 종목에 가져온 TradingView 그림도 그 종목에 붙는다',
    async (b, s) => {
      const p = await open(b, s.url);
      await seen(p);
      const html = clip();
      assert.ok(html.includes('NASDAQ:PLTR'), '시험 자료의 종목 이름');
      await paste(p, html.replaceAll('NASDAQ:PLTR', 'NASDAQ:PLTR/NASDAQ:QQQ'));
      await p.waitForFunction(() => fibo.docs.list('drawing').length === 1, null, { timeout: 25000 });
      const [d] = await D(p);
      assert.equal(d.symbol, 'US:PLTR/US:QQQ');
      assert.deepEqual(p.errors, []);
    },
  ],
  [
    '비율 종목에서 가격·그림·조건 알림이 실제 시세로 울리고, 지표가 계산된다',
    async (b, s) => {
      const p = await open(b, s.url),
        K = 'UPBIT:BTCKRW/BINANCE:BTCUSDT/FX:USDKRW';
      await seen(p);
      // 시험 서버 여럿이 한꺼번에 물으면 Upbit이 잠시 막는다. 풀릴 때까지 기다린다
      await go(p, { symbol: K, interval: '1' }, K, 70000);
      await p.waitForFunction((k) => fibo.market.quoteOf(k).value?.price > 0, K, { timeout: 15000 });
      await ev(
        p,
        (K) => {
          const px = fibo.market.quoteOf(K).value.price,
            B = fibo.active.value.s.bars,
            n = B.t.length,
            mk = (x) => fibo.saveAlert(fibo.newAlert({ symbol: K, interval: '1', ...x }));
          for (let i = -5; i <= 5; i++) mk({ id: 'g' + i, price: px * (1 + i * 1.5e-5), op: 'cross', repeat: 'once' });
          fibo.docs.put('drawing', 'l1', {
            id: 'l1',
            symbol: K,
            type: 'trend',
            points: [30, 2].map((k) => ({ t: B.t[n - k], p: px * 1.00001 })),
            style: { color: '#c8503f', width: 1, dash: 0, extR: true },
            z: 1,
            visible: true,
            locked: false,
            splitAt: 2e9,
            createdAt: 1,
          });
          mk({ id: 'line', kind: 'drawing', drawing: 'l1' });
          mk({ id: 'cond', kind: 'condition', expr: 'ta.rsi(close, 14) > 0', repeat: 'bar' });
        },
        K,
      );
      await ev(p, () => fibo.addIndicator('rsi'));
      await p.waitForFunction(() => {
        const c = fibo.active.value.chart,
          u = c.uses.find((u) => u.id === 'rsi'),
          v = u && Object.values(c.vals.get(u.uid) ?? {})[0]?.[c.last];
        return v > 0 && v < 100;
      });
      // 가격 알림과 조건 알림은 1분 안에 꼭 울린다. 그림 알림은 가격이 선을 지나야 울린다
      await p.waitForFunction(
        () => ['g', 'cond'].every((k) => fibo.fired.value.some((f) => f.alert.startsWith(k))),
        null,
        { timeout: 75000 },
      );
      const F = await ev(p, () => fibo.fired.value.map((f) => ({ a: f.alert, t: f.title, d: f.detail })));
      assert.ok(
        F.every((f) => f.t.startsWith('김치 프리미엄')),
        JSON.stringify(F[0]),
      );
      const g = F.filter((f) => f.a !== 'cond').map((f) => f.a);
      assert.equal(new Set(g).size, g.length, '한 번만 울리는 알림은 한 번만');
      console.log(`  울린 알림: ${[...new Set(F.map((f) => f.a))].join(', ')} / ${F[0].t} / ${F[0].d}`);
      const bad = await ev(p, () => fibo.docs.list('alert').filter((a) => a.body.active).length);
      assert.ok(bad >= 1, '울리지 않은 알림은 켜져 있음');
      assert.deepEqual(p.errors, []);
    },
  ],
  [
    '휴대폰: 긴 이름이 넘치지 않고, 비율 차트가 열린다',
    async (b, s) => {
      const p = await open(b, s.url, { ...PHONE, viewport: { width: 360, height: 740 } });
      await seen(p);
      for (const x of ['UPBIT:BTCKRW/BINANCE:BTCUSDT/FX:USDKRW', 'UPBIT:ETHKRW/BINANCE:ETHUSDT/FX:USDKRW']) {
        await go(p, { symbol: x, interval: '1D' });
        await wait(500);
        const w = await ev(p, () => {
          const a = document.querySelector('.psym').getBoundingClientRect(),
            b = document.querySelector('.pp').getBoundingClientRect();
          return { wide: document.documentElement.scrollWidth, gap: b.left - a.right, right: b.right, h: a.height };
        });
        assert.ok(w.wide <= 360 && w.gap >= 0 && w.right <= 360 && w.h < 60, JSON.stringify(w));
      }
      assert.deepEqual(p.errors, []);
    },
  ],
]);
