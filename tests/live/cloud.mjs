/** 구글 스크립트가 쓰는 시세 주소가 실제로 맞는 봉을 주는지: 스크립트의 읽는 함수로 읽어 Fibo의 봉과 견준다 */
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import { promisify } from 'node:util';
import vm from 'node:vm';
import { feedsOf } from '../../server/feeds.ts';
import { root, server } from '../e2e/lib.mjs';

const ctx = vm.createContext({ Date, Math, JSON }),
  ex = promisify(execFile);
vm.runInContext(fs.readFileSync(`${root}/cloud/fibo-alerts.js`, 'utf8'), ctx);
const call = (f, ...a) => ((ctx.__a = a), vm.runInContext(`${f}(...__a)`, ctx));
const s = await server(8893),
  now = Date.now() / 1000,
  ids =
    'BINANCE:BTCUSDT BINANCE:BTCUSDT.P BYBIT:BTCUSDT BYBIT:ETHUSDT.P OKX:BTCUSDT UPBIT:BTCKRW BITHUMB:BTCKRW BITGET:BTCUSDT BITGET:BTCUSDT.P COINBASE:BTCUSD KRAKEN:BTCUSD GATE:BTCUSDT KUCOIN:BTCUSDT MEXC:BTCUSDT US:PLTR KR:005930 IDX:SPX FX:USDKRW FUT:GC TSE:7203'.split(
      ' ',
    );
/** 저장해 둔 봉이 먼저 오면, 새로 받은 봉이 올 때까지 기다린다 */
const bars = async (id) => {
  for (let i = 0; ; i++) {
    const b = await (await fetch(`${s.url}api/bars?s=${encodeURIComponent(id)}&i=1`)).json();
    if (!b.refreshing || i > 9) return b;
    await new Promise((r) => setTimeout(r, 1500));
  }
};
const rows = [];
await Promise.all(
  ids.map(async (id) => {
    const F = feedsOf(id);
    if (typeof F === 'string') return void rows.push({ 종목: id, 결과: F });
    const crypto = /BINANCE|BYBIT|OKX|UPBIT|BITHUMB|BITGET|COINBASE|KRAKEN|GATE|KUCOIN|MEXC/.test(id),
      mine = await bars(id),
      at = new Map((mine.t ?? []).map((t, i) => [t, i])),
      back = crypto ? 3000 : 4 * 86400;
    for (const f of F) {
      const q = call('ask', f, 0, now - back, now);
      try {
        const { stdout } = await ex('curl', ['-s', '-m', '20', '-A', 'Mozilla/5.0', '-w', '\n%{http_code}', q.url], {
            maxBuffer: 2e7,
            windowsHide: true,
          }),
          i = stdout.lastIndexOf('\n'),
          code = stdout.slice(i + 1);
        if (code !== '200') throw new Error(`응답 ${code}`);
        const B = call('read', f, stdout.slice(0, i));
        let same = 0,
          diff = 0;
        // 마지막 두 봉은 아직 만들어지는 중이다
        for (const b of B.slice(0, -2)) {
          const k = at.get(b.t);
          if (k === undefined) continue;
          if ([mine.h[k] - b.h, mine.l[k] - b.l, mine.c[k] - b.c].every((x) => Math.abs(x) < 1e-6 * b.c + 1e-9)) same++;
          else diff++;
        }
        rows.push({
          종목: id,
          곳: f.n,
          대신: f.alt ? '예' : '',
          봉: B.length,
          같음: same,
          다름: diff,
          '마지막(분 전)': Math.round((now - (B.at(-1)?.t ?? 0)) / 60),
        });
      } catch (e) {
        rows.push({ 종목: id, 곳: f.n, 대신: f.alt ? '예' : '', 결과: e.message.slice(0, 60) });
      }
    }
  }),
);
rows.sort((a, b) => ids.indexOf(a.종목) - ids.indexOf(b.종목));
console.table(rows);
await s.stop();
