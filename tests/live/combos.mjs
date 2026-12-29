// 비율·차이 차트의 값을, 안에 든 종목의 봉과 거래소의 원래 값으로 다시 계산해 확인한다.
// 켜 둔 서버의 주소를 넘긴다: node tests/live/combos.mjs http://127.0.0.1:8791
import { calendars } from '../../shared/calendar.ts';
import { COMBOS } from '../../shared/instruments.ts';
import { calOf } from '../../shared/symbols.ts';

const at = process.argv[2] ?? 'http://127.0.0.1:8791',
  get = async (u) => {
    const r = await fetch(u, { headers: { 'user-agent': 'Mozilla/5.0' }, signal: AbortSignal.timeout(60000) }),
      j = await r.json();
    if (!r.ok) throw new Error(`${r.status} ${j.error ?? ''}`);
    return j;
  },
  bars = (s, i) => get(`${at}/api/bars?s=${encodeURIComponent(s)}&i=${i}`);
let bad = 0;
const say = (ok, name, text) => {
  if (!ok) bad++;
  console.log(`${ok ? '통과' : '실패'}  ${name.padEnd(34)} ${text}`);
};

// 1. 일봉: 같은 날짜의 종가를 표로 만들어 식을 그대로 계산한다 (제품의 combine을 쓰지 않는다)
const list = [
  ...Object.keys(COMBOS),
  'US:PLTR/US:QQQ',
  'KR:005930/KR:000660',
  'US:MU/KR:000660',
  'BINANCE:ETHUSDT/BINANCE:BTCUSDT',
];
await Promise.all(
  list.map(async (id) => {
    try {
      const ids = id.split(/[/-](?=[A-Z]+:)/),
        ops = [...id.matchAll(/[/-](?=[A-Z]+:)/g)].map((m) => m[0]),
        [me, ...L] = await Promise.all([id, ...ids].map((x) => bars(x, '1D'))),
        day = (x, t) => calendars[calOf(x)].dayOf(t),
        maps = L.map((b, k) => new Map(b.t.map((t, i) => [day(ids[k], t), b.c[i]])));
      let n = 0,
        worst = 0,
        when = '';
      // 마지막 봉은 두 번 받는 사이에 움직이므로 뺀다
      for (let i = 0; i < me.t.length - 1; i++) {
        const d = day(id, me.t[i]),
          v = maps.map((m) => {
            for (let q = d; q > d - 13; q--) if (m.has(q)) return m.get(q);
          });
        if (v.some((x) => x === undefined))
          throw new Error(`${new Date(d * 864e5).toISOString().slice(0, 10)}에 없는 값으로 봉을 만들었다`);
        const want = v.slice(1).reduce((a, x, k) => (ops[k] === '/' ? a / x : a - x), v[0]),
          off = Math.abs(me.c[i] - want) / Math.max(1e-9, Math.abs(want), ops.includes('-') ? 1 : 0);
        n++;
        if (off > worst) [worst, when] = [off, new Date(d * 864e5).toISOString().slice(0, 10)];
      }
      say(
        n > 200 && worst < 1e-9,
        id,
        `${n}일, 최대 차이 ${(worst * 100).toExponential(1)}% ${when}  최근 ${me.c.at(-1).toPrecision(6)}`,
      );
    } catch (e) {
      say(false, id, e.message);
    }
  }),
);

// 2. 원/위안: 두 환율을 나눈 값과 유럽중앙은행이 날마다 고시하는 환율.
//    고시는 중앙유럽 14시 15분, 우리 종가는 뉴욕 17시라 하루 안의 움직임만큼 다르다. 한쪽으로 치우치면 계산이 틀린 것이다
try {
  const from = new Date(Date.now() - 365 * 864e5).toISOString().slice(0, 10),
    mine = await bars('FX:USDKRW/FX:USDCNY', '1D'),
    ref = (await get(`https://api.frankfurter.dev/v1/${from}..?base=CNY&symbols=KRW`)).rates,
    off = [];
  mine.t.forEach((t, i) => {
    const r = ref[new Date(calendars.fx.dayOf(t) * 864e5).toISOString().slice(0, 10)]?.KRW;
    if (r) off.push(mine.c[i] / r - 1);
  });
  const mean = off.reduce((x, y) => x + y, 0) / off.length,
    abs = off.map(Math.abs).sort((x, y) => x - y),
    mid = abs[abs.length >> 1];
  say(
    off.length > 200 && mid < 0.004 && Math.abs(mean) < 0.001,
    '원/위안 (유럽중앙은행 고시와 비교)',
    `${off.length}일, 중앙값 ${(mid * 100).toFixed(3)}%, 치우침 ${(mean * 100).toFixed(3)}%, 최대 ${(abs.at(-1) * 100).toFixed(2)}%`,
  );
} catch (e) {
  say(false, '원/위안', e.message);
}

// 3. 김치 프리미엄 1시간봉: 업비트와 바이낸스에서 같은 시각에 끝난 봉을 바로 받아 계산한다
try {
  const id = 'UPBIT:BTCKRW/BINANCE:BTCUSDT/FX:USDKRW',
    [me, up, bi, fx] = await Promise.all([
      bars(id, '60'),
      get('https://api.upbit.com/v1/candles/minutes/60?market=KRW-BTC&count=100'),
      get('https://api.binance.com/api/v3/klines?symbol=BTCUSDT&interval=1h&limit=100'),
      bars('FX:USDKRW', '60'),
    ]),
    U = new Map(up.map((x) => [Date.parse(x.candle_date_time_utc + 'Z') / 1000, x.trade_price])),
    B = new Map(bi.map((x) => [x[0] / 1000, +x[4]]));
  let n = 0,
    worst = 0;
  for (let i = me.t.length - 80; i < me.t.length - 2; i++) {
    const t = me.t[i],
      j = fx.t.findLastIndex((x) => x <= t);
    if (!U.has(t) || !B.has(t)) continue;
    n++;
    worst = Math.max(worst, Math.abs(me.c[i] / (U.get(t) / B.get(t) / fx.c[j]) - 1));
  }
  say(
    n > 60 && worst < 5e-4,
    '김치 프리미엄 1시간봉',
    `${n}봉, 최대 차이 ${(worst * 100).toFixed(4)}%, 지금 ${((me.c.at(-1) - 1) * 100).toFixed(2)}%`,
  );
} catch (e) {
  say(false, '김치 프리미엄 1시간봉', e.message);
}

// 4. 미국 주식과 코인의 1시간봉: 9시 30분에 연 봉의 종가는 10시 30분의 코인 값으로 나눈 것이어야 한다
try {
  const [me, mu, half] = await Promise.all([
      bars('US:MSTR/BINANCE:BTCUSDT', '60'),
      bars('US:MSTR', '60'),
      get('https://api.binance.com/api/v3/klines?symbol=BTCUSDT&interval=30m&limit=1000'),
    ]),
    M = new Map(mu.t.map((t, i) => [t, mu.c[i]])),
    H = new Map(half.map((x) => [x[0] / 1000, +x[4]]));
  let n = 0,
    worst = 0;
  for (let i = me.t.length - 60; i < me.t.length - 2; i++) {
    const t = me.t[i],
      seg = calendars.us.segments(calendars.us.dayOf(t), false)[0],
      end = Math.min(t + 3600, seg.end);
    if (!H.has(end - 1800) || !M.has(t) || end !== t + 3600) continue;
    n++;
    worst = Math.max(worst, Math.abs(me.c[i] / (M.get(t) / H.get(end - 1800)) - 1));
  }
  say(n > 30 && worst < 1e-6, 'MSTR/BTC 1시간봉의 시각 맞춤', `${n}봉, 최대 차이 ${(worst * 100).toExponential(1)}%`);
} catch (e) {
  say(false, 'MSTR/BTC 1시간봉의 시각 맞춤', e.message);
}
console.log(bad ? `${bad}개 실패` : '모두 통과');
process.exit(bad ? 1 : 0);
