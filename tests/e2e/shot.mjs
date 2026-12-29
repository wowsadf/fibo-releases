/** 화면 캡처: node tests/e2e/shot.mjs [이름…]  결과는 .cache/shots */
import { PC, PHONE, browser, clip, open, paste, root, server } from './lib.mjs';
const want = process.argv.slice(2),
  out = `${root}/.cache/shots`,
  shared = await server(8801),
  b = await browser();
const one = async (name, o, dark, f) => {
  if (want.length && !want.some((w) => name.startsWith(w))) return;
  const s = name === 'pc-first' ? await server(8802) : shared,
    p = await open(b, s.url, o, { colorScheme: dark ? 'dark' : 'light' });
  try {
    await p.evaluate((n) => window.fibo.setSetting({ seenHelp: n !== 'pc-first' }), name);
    await p.waitForTimeout(60);
    await f?.(p);
    await p.waitForTimeout(350);
    await p.screenshot({ path: `${out}/${name}.png` });
    if (p.errors.length) console.log(name, p.errors.slice(0, 4));
  } catch (e) {
    console.log(name, '실패', e.message.split('\n')[0]);
  }
  await p.context().close();
  if (s !== shared) await s.stop();
};
const imp = async (p) => {
    await paste(p, clip());
    await p.waitForTimeout(300);
  },
  F = (p, f, a) => p.evaluate(f, a);
await Promise.all([
  one('pc-light', PC, false, imp),
  one('pc-dark', PC, true, async (p) => {
    await imp(p);
    await F(p, () => window.fibo.setLayout({ panel: 'watch' }));
    await p.waitForTimeout(1500);
  }),
  one('pc-selected', PC, false, async (p) => {
    await imp(p);
    await F(p, () => {
      const f = window.fibo,
        a = f.active.value;
      a.chart.select(a.chart.drawings[0].id);
      f.setLayout({ panel: 'drawings' });
    });
  }),
  one('pc-profile', PC, false, async (p) => {
    await F(p, () => {
      const a = fibo.active.value;
      a.set({ interval: '1D' });
      fibo.addIndicator('vpvr');
    });
    await p.waitForTimeout(700);
    await p.mouse.move(1355, 300);
  }),
  one('pc-many', PC, true, async (p) => {
    await imp(p);
    await F(p, () => {
      const d = fibo.docs.list('drawing')[0].body;
      fibo.docs.put('drawing', 'second', {
        ...d,
        id: 'second',
        type: 'trend',
        levels: undefined,
        points: d.points.slice(0, 2).map((q) => ({ ...q, p: q.p * 1.4 })),
      });
      const c = fibo.active.value.chart;
      c.setMulti(c.drawings.map((x) => x.id));
    });
  }),
  one('pc-styles', PC, false, async (p) => {
    await imp(p);
    await F(p, () => {
      const id = fibo.docs.list('drawing')[0].id;
      fibo.active.value.chart.select(id);
      fibo.docs.put('preset', 'd_1', {
        name: '주봉 파랑',
        tool: 'fibChannel',
        style: { color: '#2f74b5' },
        levels: [{ v: 0, on: true, color: '#2f74b5' }],
      });
      fibo.dialog.value = { k: 'styles', id };
    });
  }),
  one('pc-search', PC, false, async (p) => {
    await p.keyboard.type('NV');
    await p.waitForTimeout(900);
  }),
  one('pc-indicators', PC, false, async (p) => {
    await p.keyboard.press('/');
    await p.waitForTimeout(300);
  }),
  one('pc-tools', PC, false, async (p) => {
    await p.click('[aria-label="피보나치 도구 더 보기"]');
  }),
  one('pc-strategy', PC, false, async (p) => {
    await F(p, () => {
      window.fibo.setLayout({ bottom: 'strategy' });
      window.fibo.active.value.set({ interval: '1D' });
    });
    await p.waitForTimeout(500);
    await p.click('.strat .btn.fill');
    await p.waitForTimeout(900);
  }),
  one('pc-screener', PC, true, async (p) => {
    await F(p, () => window.fibo.setLayout({ bottom: 'screener' }));
    await p.waitForTimeout(400);
    await p
      .waitForFunction(() => document.querySelectorAll('.tb tbody tr').length > 20, null, { timeout: 60000 })
      .catch(() => console.log('스크리너 느림'));
  }),
  one('pc-multi', PC, true, async (p) => {
    await F(p, () => window.fibo.setGrid('4'));
    await p.waitForTimeout(2500);
  }),
  one('pc-alerts', PC, false, async (p) => {
    await imp(p);
    await F(p, () => {
      const f = window.fibo;
      f.setLayout({ panel: 'alerts' });
      f.quickAlert(220);
      f.quickAlert(180);
      f.dialog.value = { k: 'alert', a: { kind: 'drawing', symbol: 'US:PLTR', drawing: f.docs.list('drawing')[0].id } };
    });
  }),
  one('pc-news', PC, false, async (p) => {
    await F(p, () => window.fibo.setLayout({ panel: 'news' }));
    await p.waitForTimeout(3500);
  }),
  one('pc-cal', PC, false, async (p) => {
    await F(p, () => window.fibo.setLayout({ panel: 'news' }));
    await p.click('.subtabs >> text=일정');
    await p.waitForTimeout(3500);
  }),
  one('pc-settings', PC, false, async (p) => {
    await F(p, () => (window.fibo.dialog.value = { k: 'settings', tab: 'chart' }));
  }),
  one('pc-backup', PC, false, async (p) => {
    await F(p, () => (window.fibo.dialog.value = { k: 'settings', tab: 'backup' }));
  }),
  one('pc-drawing', PC, false, async (p) => {
    await imp(p);
    await F(p, () => (window.fibo.dialog.value = { k: 'drawing', id: window.fibo.docs.list('drawing')[0].id }));
  }),
  one('pc-replay', PC, false, async (p) => {
    await F(p, () => window.fibo.active.value.startReplay(200));
    await p.waitForTimeout(300);
  }),
  one('pc-inds', PC, true, async (p) => {
    await F(p, () => {
      const f = window.fibo;
      f.active.value.set({ interval: '1D' });
      for (const i of ['bb', 'ichi', 'rsi', 'macd']) f.addIndicator(i);
    });
    await p.waitForTimeout(900);
  }),
  one('pc-help', PC, false, async (p) => {
    await p.keyboard.press('?');
  }),
  one('pc-import', PC, false, async (p) => {
    await F(p, () => (window.fibo.dialog.value = { k: 'import' }));
  }),
  one('pc-first', PC, false, async (p) => {}),
  one('pc-error', PC, false, async (p) => {
    await F(p, () => window.fibo.openSymbol('US:ZZZZQ'));
    await p.waitForTimeout(2500);
  }),
  one('ph-chart', PHONE, false, imp),
  one('ph-dark', PHONE, true, imp),
  one('ph-list', PHONE, false, async (p) => {
    await p.tap('.pbar button:nth-child(1)');
    await p.waitForTimeout(1500);
  }),
  one('ph-tools', PHONE, false, async (p) => {
    await p.tap('.pbar button:nth-child(3)');
  }),
  one('ph-draw', PHONE, false, async (p) => {
    await F(p, () => window.fibo.pickTool('fibChannel'));
    await p.waitForTimeout(200);
    await p.tap('.place');
  }),
  one('ph-selected', PHONE, false, async (p) => {
    await imp(p);
    await F(p, () => {
      const a = window.fibo.active.value;
      a.chart.select(a.chart.drawings[0].id);
    });
  }),
  one('ph-more', PHONE, false, async (p) => {
    await p.tap('.pbar button:nth-child(5)');
  }),
]);
await b.close();
await shared.stop();
process.exit(0);
