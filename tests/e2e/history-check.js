(async () => {
  const delay = (ms) => new Promise((r) => setTimeout(r, ms));
  const wait = async (fn) => {
    for (let i = 0; i < 300; i++) {
      if (fn()) return;
      await delay(100);
    }
    throw Error('load timeout');
  };
  const result = document.createElement('output');
  result.id = 'verify';
  document.body.prepend(result);
  try {
    await wait(() => window.fibo?.active.value?.status.value === 'ready');
    const f = window.fibo;
    f.setSetting({ seenHelp: true });
    const cell = f.active.value;
    let count = 0;
    for (const symbol of ['US:NVDA', 'US:PLTR', 'US:AAPL'])
      for (const n of [1, 2, 3, 6, 8, 12, 4]) {
        const interval = String(n * 60);
        cell.set({ symbol, interval, ext: false, kind: 'candle' });
        await wait(() => cell.shownKey === symbol + '|' + interval + '|false' && cell.status.value === 'ready');
        const ch = cell.chart,
          t = cell.s.bars.t,
          i = t.findIndex((x) => x >= Date.parse('2024-02-01') / 1000);
        if (i < 50) throw Error('history missing ' + symbol);
        ch.show(i - 45, i + 12);
        ch.flush();
        const d = ch.dpr,
          ctx = ch.layers[0].getContext('2d'),
          colors = ch.colors.map((c) => parseInt(c.slice(1), 16));
        for (let j = i - 42; j < i + 10; j++) {
          const p = ctx.getImageData(Math.round(ch.X(j) * d) - 1, 0, 3, Math.ceil(ch.main.h * d)).data;
          let hit = false;
          for (let k = 0; k < p.length; k += 4)
            if (colors.includes((p[k] << 16) | (p[k + 1] << 8) | p[k + 2])) {
              hit = true;
              break;
            }
          if (!hit) throw Error('no candle ' + symbol + ' ' + n + 'H ' + j);
          count++;
        }
        await delay(50);
      }
    result.textContent = 'PASS ' + count + ' candles in 21 charts, AAPL 4H January-February 2024';
    document.title = result.textContent;
  } catch (e) {
    document.title = result.textContent = 'FAIL ' + e.message;
  }
})();
