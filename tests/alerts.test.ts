/** 알림: 프로그램이 꺼지거나 컴퓨터가 잠들어 있던 동안 지나간 가격을 놓치지 않는가 */
import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { aggregate, emptyBars, parseInterval, type Bars } from '../shared/bars.ts';
import { calendars, ymd } from '../shared/calendar.ts';
import { calOf } from '../shared/symbols.ts';
import { closing, tmp } from './tmp.ts';

process.env.FIBO_TOAST = '0';
// 시험이 진짜 휴대폰으로 알림을 보내지 않게 한다
for (const k of ['NTFY_TOPIC', 'TELEGRAM_TOKEN', 'TELEGRAM_CHAT']) process.env[k] = '';
const { Alerts, ringBar } = await import('../server/alerts.ts'),
  { Store } = await import('../server/store.ts');
type Al = InstanceType<typeof Alerts>;

const COIN = 'BINANCE:BTCUSDT',
  MIN = 60,
  HOUR = 3600,
  DAY_S = 86400,
  T0 = ymd(2026, 12, 22) * 86400 + 10 * HOUR; // 화요일 10시(UTC)
/** 시각마다 가격이 정해진 가짜 시장. 봉은 1분 값에서 만든다 */
function world(price: (t: number) => number, o: { from?: number; fail?: () => boolean; coarse?: boolean } = {}) {
  const asked: string[] = [];
  return {
    asked,
    peek: () => null,
    fresh: async (symbol: string, base: string) => {
      asked.push(base);
      await new Promise((r) => setImmediate(r));
      if (o.fail?.()) throw new Error('시세 서버에 연결할 수 없습니다');
      if (o.coarse && base !== '60m' && base !== '1d') throw new Error('분봉이 없습니다');
      const cal = calendars[calOf(symbol)],
        now = Math.floor(Date.now() / 1000),
        m: Bars = emptyBars();
      for (let t = o.from ?? T0 - 6 * 86400; t <= now; t += MIN) {
        if (!cal.segments(cal.dayOf(t), false).some((s) => t >= s.start && t < s.end)) continue;
        const a = price(t),
          b = price(Math.min(now, t + MIN - 1)),
          all = [0, 10, 20, 30, 40, 50, 59].map((x) => price(Math.min(now, t + x)));
        m.k.push(t);
        m.t.push(t);
        m.o.push(a);
        m.c.push(b);
        m.h.push(Math.max(...all));
        m.l.push(Math.min(...all));
        m.v.push(1);
      }
      const iv = base === '1d' ? '1D' : String(parseInt(base));
      return {
        bars: base === '1m' ? m : aggregate(m, parseInterval(iv), cal, false),
        info: { symbol, base, splits: [], dividends: [], error: null },
      };
    },
  };
}
const store = () => closing(new Store(tmp()));
const put = (s: InstanceType<typeof Store>, more: object = {}) =>
  s.apply(
    [
      {
        op: Math.random().toString(36),
        kind: 'alert',
        id: 'a',
        base: s.get('alert', 'a')?.rev ?? 0,
        body: {
          id: 'a',
          symbol: COIN,
          name: '',
          kind: 'price',
          op: 'cross',
          price: 100,
          interval: '60',
          scale: 'lin',
          repeat: 'once',
          active: true,
          createdAt: Date.now(),
          ...more,
        },
      },
    ],
    'pc',
  );
const q = (price: number, state = 'open', symbol = COIN, more = {}) =>
  ({ symbol, price, prev: price, time: Date.now() / 1000, at: Date.now(), state, source: '', ...more }) as never;
const settle = async () => {
  for (let i = 0; i < 60; i++) await new Promise((r) => setImmediate(r));
};
/** 시계를 멈춰 두고 시험이 정한 만큼만 흐르게 한다 */
const clock = (t: TestContext, at = T0) => {
  t.mock.timers.enable({ apis: ['Date'], now: at * 1000 });
  return (sec: number) => t.mock.timers.setTime(sec * 1000);
};
const tick = (a: Al) => (a as unknown as { tick(): Promise<void> }).tick();
/** 가격은 99이고, 정한 동안만 다른 값이다 */
const bump =
  (from: number, to: number, v: number, base = 99) =>
  (t: number) =>
    t >= from && t < to ? v : base;

test('컴퓨터가 잠든 사이 알림선을 지났다가 돌아온 가격도 깨어나면 알려 준다', async (t) => {
  const go = clock(t),
    s = store(),
    a = new Alerts(s, world(bump(T0 + 3 * HOUR, T0 + 3 * HOUR + 300, 101)) as never);
  put(s);
  await a.quote(q(99));
  await tick(a);
  go(T0 + 8 * HOUR); // 여덟 시간 잠듦
  await a.quote(q(99));
  await settle();
  const F = a.log();
  assert.equal(F.length, 1);
  assert.equal(F[0].at, (T0 + 3 * HOUR) * 1000, '지나간 때를 분까지 알려 준다');
  assert.match(F[0].detail, /꺼져|잠들/);
  assert.equal((s.get('alert', 'a')!.body as { active: boolean }).active, false);
  a.stop();
});
test('잠든 바로 그 1분 안에 선을 찍고 돌아온 가격도 놓치지 않고, 잠들기 전에 있던 일은 다시 울리지 않는다', async (t) => {
  // [가격이 튄 때(초), 울려야 하는가, 앞의 1분부터 보고 있었는가]
  for (const [at, rings, early] of [
    [40, true, true], // 20초에 잠들었고 40초에 찍었다
    [40, false, false], // 그 1분의 중간에 만든 알림: 만들기 전의 일일 수 있어 울리지 않는다
    [0, false, true], // 보고 있을 때 이미 지나간 고가. 아래에서 101을 보았고, 그것은 선(103)에 닿지 않았다
  ] as const)
    await t.test(`${at}초에 튐, ${early ? '전부터' : '중간부터'} 봄`, async (t) => {
      const go = clock(t, early ? T0 - 30 : T0 + 10),
        s = store(),
        top = at ? 104 : 101,
        a = new Alerts(s, world((x) => (x >= T0 + at && x < T0 + at + 10 ? top : 99)) as never);
      put(s, { price: at ? 100 : 103 });
      if (early) await a.quote(q(99));
      go(T0 + 5);
      await a.quote(q(at ? 99 : 101));
      go(T0 + 20);
      await a.quote(q(99));
      await tick(a);
      go(T0 + 2 * HOUR);
      await a.quote(q(99));
      await settle();
      assert.equal(a.log().length, rings ? 1 : 0);
      if (rings) assert.equal(a.log()[0].at, T0 * 1000);
      a.stop();
    });
});
test('잠들기 전에 받기 시작한 봉이 깨어난 뒤에 와도, 그것으로 되짚었다고 여기지 않는다', async (t) => {
  const go = clock(t),
    s = store(),
    w = world(bump(T0 + 3 * HOUR, T0 + 3 * HOUR + 300, 101));
  let asked = 0;
  // 첫 답은 잠들 무렵까지의 봉이다. 다시 달라고 하면 지금까지의 봉을 준다
  const market = {
    fresh: async (symbol: string, base: string) => {
      const r = await w.fresh(symbol, base);
      const n = r.bars.t.filter((x) => x <= T0 + 60).length;
      const cut = Object.fromEntries(Object.entries(r.bars).map(([k, v]) => [k, v.slice(0, n)])) as unknown as Bars;
      return { bars: cut, info: { ...r.info, fetchedAt: (T0 + 60) * 1000 } };
    },
    refresh: async (symbol: string, base: string) => {
      asked++;
      const r = await w.fresh(symbol, base);
      return { ...r, info: { ...r.info, fetchedAt: Date.now() } };
    },
  };
  const a = new Alerts(s, market as never);
  put(s);
  await a.quote(q(99));
  await tick(a);
  go(T0 + 8 * HOUR);
  await a.quote(q(99));
  await settle();
  assert.equal(a.log().length, 1, '잠든 사이의 일을 놓치지 않는다');
  assert.equal(a.log()[0].at, (T0 + 3 * HOUR) * 1000);
  assert.equal(asked, 1);
  a.stop();
});
test('다시 켰을 때 실시간 시세가 먼저 와도 꺼진 동안을 건너뛰지 않는다', async (t) => {
  const go = clock(t),
    s = store(),
    w = world(bump(T0 + 3 * HOUR, T0 + 3 * HOUR + 300, 101));
  put(s);
  const a = new Alerts(s, w as never);
  await a.quote(q(99));
  a.stop();
  go(T0 + 8 * HOUR);
  const b = new Alerts(s, w as never),
    c = b.catchUp();
  await Promise.all([b.quote(q(99)), c, b.quote(q(98.5))]);
  await settle();
  assert.equal(b.log().length, 1);
  b.stop();
});
test('지나가지 않았으면 울리지 않는다. 알림을 만들기 전의 고가도 마찬가지다', async (t) => {
  // 10시 5분에 101이었고, 알림은 10시 40분에 만들었다
  const go = clock(t, T0 + 40 * MIN),
    s = store(),
    a = new Alerts(s, world(bump(T0 + 5 * MIN, T0 + 9 * MIN, 101)) as never);
  put(s);
  await a.quote(q(99));
  go(T0 + 8 * HOUR);
  await a.quote(q(99));
  await settle();
  assert.equal(a.log().length, 0);
  assert.ok(a.active().length === 1);
  a.stop();
});
test('장이 닫힌 때 만든 알림: 다음 장의 시가가 선을 뛰어넘어도 울린다', async (t) => {
  const us = calendars.us,
    fri = ymd(2026, 12, 18),
    mon = us.segments(ymd(2026, 12, 21), false)[0].start,
    go = clock(t, fri * 86400 + 40 * HOUR), // 토요일
    s = store(),
    a = new Alerts(s, world((x) => (x < mon ? 99 : 103), { from: fri * 86400 }) as never);
  put(s, { symbol: 'US:PLTR' });
  await a.quote(q(99, 'closed', 'US:PLTR'));
  go(mon + 5);
  await a.quote(q(103, 'open', 'US:PLTR'));
  await settle();
  assert.equal(a.log().length, 1);
  a.stop();
});
test('장이 닫힌 때 만들고 바로 껐다가, 선을 지난 뒤에 켜도 알려 준다', async (t) => {
  const us = calendars.us,
    fri = ymd(2026, 12, 18),
    mon = us.segments(ymd(2026, 12, 21), false)[0].start,
    go = clock(t, fri * 86400 + 40 * HOUR),
    s = store(),
    w = world(bump(mon + HOUR, mon + 2 * HOUR, 101), { from: fri * 86400 });
  put(s, { symbol: 'US:PLTR' });
  const a = new Alerts(s, w as never);
  await tick(a); // 시세가 오기 전에 끔
  a.stop();
  go(mon + 30 * HOUR);
  const b = new Alerts(s, w as never);
  await b.catchUp();
  await settle();
  assert.equal(b.log().length, 1);
  assert.equal(b.log()[0].at, (mon + HOUR) * 1000);
  b.stop();
});
test('시세를 받지 못하던 동안은 확인한 것으로 치지 않는다', async (t) => {
  const go = clock(t),
    s = store(),
    a = new Alerts(s, world(bump(T0 + 20 * MIN, T0 + 25 * MIN, 101)) as never);
  put(s);
  await a.quote(q(99));
  // 한 시간 동안 연결이 끊겨 옛 가격과 오류만 온다. 프로그램은 켜져 있다
  for (let i = 1; i <= 240; i++) {
    go(T0 + i * 15);
    if (i % 8 === 0) await a.quote(q(99, 'open', COIN, { error: '연결할 수 없습니다' }));
    await tick(a);
  }
  await a.quote(q(99));
  await settle();
  assert.equal(a.log().length, 1);
  a.stop();
});
test('켜져 있는 동안에는 되짚어 보느라 시세를 더 받지 않는다', async (t) => {
  const go = clock(t),
    s = store(),
    w = world(() => 99),
    a = new Alerts(s, w as never);
  put(s);
  for (let i = 0; i <= 240; i++) {
    go(T0 + i * 15);
    if (i % 60 === 0) await a.quote(q(99 + (i % 7) / 100)); // 15분에 한 번만 움직이는 종목
    await tick(a);
  }
  await settle();
  assert.deepEqual(w.asked, []);
  a.stop();
});
test('여러 번 울리는 알림은 꺼진 동안의 일을 한 번에 모아 알려 준다', async (t) => {
  const go = clock(t),
    s = store(),
    a = new Alerts(s, world((x) => (Math.floor((x - T0) / HOUR) % 2 ? 101 : 99)) as never);
  put(s, { repeat: 'bar' });
  await a.quote(q(99));
  go(T0 + 8 * HOUR + 60);
  await a.quote(q(99));
  await settle();
  const F = a.log();
  assert.equal(F.length, 1, '여덟 번 지났어도 알림은 하나');
  assert.match(F[0].detail, /8번/);
  assert.equal(a.active().length, 1);
  a.stop();
});
test('위로 지날 때만 울리는 알림: 한 봉 안에서 내려갔다 올라온 것도 잡는다', async (t) => {
  const go = clock(t),
    s = store(),
    // 100 위에 있다가 1분 봉 안에서 잠깐 내려갔다 온다
    f = (x: number) => (x === T0 + 2 * HOUR + 60 ? 98 : 101),
    a = new Alerts(s, world(f) as never);
  put(s, { op: 'up' });
  await a.quote(q(101));
  go(T0 + 5 * HOUR);
  await a.quote(q(101));
  await settle();
  assert.equal(a.log().length, 1);
  a.stop();
});
test('분봉이 없으면 1시간봉으로 되짚는다', async (t) => {
  const go = clock(t),
    s = store(),
    a = new Alerts(s, world(bump(T0 + 3 * HOUR, T0 + 3 * HOUR + 300, 101), { coarse: true }) as never);
  put(s);
  await a.quote(q(99));
  go(T0 + 8 * HOUR);
  await a.quote(q(99));
  await settle();
  assert.equal(a.log().length, 1);
  a.stop();
});
test('되짚을 자료를 끝내 받지 못하면 그 사실을 알리고, 지금 시세로는 계속 지켜본다', async (t) => {
  let down = true;
  const go = clock(t),
    s = store(),
    a = new Alerts(s, world(() => 99, { fail: () => down }) as never);
  put(s);
  await a.quote(q(99));
  go(T0 + 8 * HOUR);
  for (let i = 0; i < 30; i++) {
    go(T0 + 8 * HOUR + i * 15);
    await a.quote(q(99));
    await tick(a);
    await settle();
  }
  assert.match(a.problems().a ?? '', /확인하지 못/);
  assert.equal(a.log().length, 0);
  down = false;
  await a.quote(q(101));
  await settle();
  assert.equal(a.log().length, 1);
  a.stop();
});
test('조건 알림: 꺼진 사이에 조건이 맞은 봉도 찾아 알려 준다', async (t) => {
  const go = clock(t),
    s = store(),
    a = new Alerts(s, world((x) => (x >= T0 + 3 * HOUR ? 101 : 99)) as never);
  put(s, { kind: 'condition', expr: 'close > 100', price: undefined });
  await tick(a);
  go(T0 + 8 * HOUR);
  await tick(a);
  await settle();
  const F = a.log();
  assert.equal(F.length, 1);
  assert.equal(F[0].at, (T0 + 4 * HOUR) * 1000, '조건이 처음 맞은 봉이 닫힌 때');
  a.stop();
});

test('지표 알림: 전일 고가를 넘은 봉이 닫힐 때 한 번 울리고, 무슨 일인지 제목에 적는다', async (t) => {
  const go = clock(t),
    s = store(),
    // 하루 내내 99~101을 오가다가 T0 + 3시간에 102를 넘는다
    a = new Alerts(s, world((x) => (x >= T0 + 3 * HOUR ? 103 : 100 + Math.sin(x / 5000))) as never);
  put(s, {
    kind: 'condition',
    ind: { id: 'prev', inputs: { per: '1D' }, plot: 'h', to: 'close' },
    op: 'up',
    repeat: 'bar',
    price: undefined,
  });
  await tick(a);
  assert.deepEqual(a.problems(), {});
  go(T0 + 8 * HOUR);
  await tick(a);
  await settle();
  const F = a.log();
  assert.equal(F.length, 1);
  assert.equal(F[0].at, (T0 + 4 * HOUR) * 1000, '넘은 봉이 닫힌 때');
  assert.match(F[0].title, /종가가 전일 고가 위로 올라감/);
  a.stop();
});
test('지표 알림: 볼 수 없는 설정이면 조용히 두지 않고 이유를 보인다', async () => {
  const s = store(),
    a = new Alerts(s, world(() => 100) as never);
  put(s, {
    kind: 'condition',
    ind: { id: 'prev', inputs: { per: '1D' }, plot: 'h', to: 'close' },
    interval: '1W',
    price: undefined,
  });
  await tick(a);
  assert.match(a.problems().a ?? '', /기간보다 길어/);
  a.stop();
});

const list = (s: InstanceType<typeof Store>, items: string[]) =>
  s.apply(
    [
      {
        op: Math.random().toString(36),
        kind: 'watchlist',
        id: 'w',
        base: s.get('watchlist', 'w')?.rev ?? 0,
        body: { name: '코인', items, order: 0 },
      },
    ],
    'pc',
  );
const coins = (...L: string[]) => L.map((x) => `BINANCE:${x}USDT`);
/** 종목마다 가격이 다른 가짜 시장 */
const many = (price: (symbol: string, t: number) => number) => {
  const asked: string[] = [];
  return {
    asked,
    peek: () => null,
    fresh: (symbol: string, base: string) => {
      asked.push(`${symbol}|${base}`);
      return world((t) => price(symbol, t), { from: T0 - 2 * 86400 }).fresh(symbol, base);
    },
  };
};
test('관심목록 알림: 조건이 맞은 종목만, 종목마다 한 번 알리고 알림은 켜진 채로 남는다', async (t) => {
  const go = clock(t),
    s = store(),
    m = many((x, at) => (x.includes('ETH') && at >= T0 + 600 && at < T0 + 1200 ? 120 : 99)),
    a = new Alerts(s, m as never);
  list(s, ['#묶음', ...coins('BTC', 'ETH', 'SOL')]);
  put(s, { kind: 'condition', list: 'w', expr: 'close > 110', interval: '15', op: undefined, price: undefined });
  await tick(a);
  assert.equal(a.log().length, 0);
  go(T0 + 910);
  await tick(a);
  assert.deepEqual(
    a.log().map((f) => f.symbol),
    coins('ETH'),
  );
  assert.match(a.log()[0].title, /^ETHUSDT /);
  assert.equal(s.get('alert', 'a')!.body.active, true);
  // 뒤에 다시 맞아도 같은 종목은 또 알리지 않는다
  go(T0 + 1810);
  await tick(a);
  assert.equal(a.log().length, 1);
  a.stop();
});
test('관심목록 알림: 여러 종목이 한꺼번에 맞으면 하나로 묶는다', async (t) => {
  const go = clock(t),
    s = store(),
    a = new Alerts(s, many((_, at) => (at >= T0 + 600 ? 120 : 99)) as never);
  list(s, coins('BTC', 'ETH', 'SOL', 'XRP', 'ADA'));
  put(s, { kind: 'condition', list: 'w', expr: 'close > 110', interval: '15' });
  await tick(a);
  go(T0 + 910);
  await tick(a);
  const F = a.log();
  assert.equal(F.length, 1);
  assert.match(F[0].title, /외 4개/);
  for (const c of ['BTC', 'ETH', 'SOL', 'XRP', 'ADA']) assert.match(F[0].detail, new RegExp(c));
  a.stop();
});
test('관심목록 알림: 다음 봉이 마감되기 전에는 시세를 다시 묻지 않는다', async (t) => {
  const go = clock(t),
    s = store(),
    m = many(() => 99),
    a = new Alerts(s, m as never);
  list(s, coins('BTC', 'ETH'));
  put(s, { kind: 'condition', list: 'w', expr: 'close > 110', interval: '60' });
  await tick(a);
  const n = m.asked.length;
  assert.ok(n > 0);
  for (let k = 1; k <= 20; k++) {
    go(T0 + k * 120);
    await tick(a);
  }
  assert.equal(m.asked.length, n, '한 시간봉이면 40분 동안 물을 것이 없다');
  go(T0 + 3620);
  await tick(a);
  assert.ok(m.asked.length > n);
  a.stop();
});
test('관심목록 알림: 목록이 지워지면 이유를 보인다', async (t) => {
  clock(t);
  const s = store(),
    a = new Alerts(s, many(() => 99) as never);
  put(s, { kind: 'condition', list: '없는목록', expr: 'close > 1', interval: '60' });
  await tick(a);
  assert.match(a.problems().a, /관심목록이 지워졌습니다/);
  a.stop();
});

test('주식분할: 알림 가격도 같은 비율로 바뀌고, 분할로 떨어진 가격에 잘못 울리지 않는다', async (t) => {
  const M = 'US:MNST',
    open = ymd(2026, 8, 11) * 86400 + 13.5 * HOUR; // 분할 뒤 첫 거래일의 개장
  const go = clock(t, open - DAY_S),
    s = store();
  let known = false,
    asked = 0;
  const c = [88, 89, 90, 91],
    info = () => ({ splits: known ? [{ t: open, ratio: 2 }] : [], fetchedAt: Date.now(), error: null }),
    m = {
      ...world(() => 45),
      peek: () => ({ bars: { c: known ? c.map((x) => x / 2) : c }, info: info() }),
      refresh: async () => {
        asked++;
        await new Promise((r) => setImmediate(r));
        known = true; // 공급원에는 분할이 있지만 우리 창고는 아직 모르던 때
        return {};
      },
    },
    a = new Alerts(s, m as never);
  put(s, { symbol: M, price: 88 });
  const price = () => (s.get('alert', 'a')!.body as { price: number }).price;
  await a.quote(q(91, 'open', M));
  go(open - DAY_S + 30);
  // 분할 뒤의 첫 가격이 한꺼번에 여럿 와도 하나도 울리지 않는다
  await Promise.all([a.quote(q(45.6, 'open', M)), a.quote(q(45.5, 'open', M)), a.quote(q(45.4, 'open', M))]);
  assert.equal(a.log().length, 0);
  assert.equal(asked, 1);
  assert.equal(price(), 44);
  // 두 번 나누지 않는다
  go(open - DAY_S + 45);
  await a.quote(q(45.2, 'open', M));
  assert.equal(price(), 44);
  // 바뀐 가격을 지나면 제대로 울린다
  go(open - DAY_S + 58);
  await a.quote(q(43.9, 'open', M));
  assert.equal(a.log().length, 1);
  assert.match(a.log()[0].detail, /44\.00 아래로/);
  a.stop();
});
test('주식분할: 분할을 안 뒤에 정한 가격은 건드리지 않고, 진짜 폭락에는 울린다', async (t) => {
  const M = 'US:MNST',
    split = T0 - 2 * HOUR;
  clock(t);
  for (const [splits, body, want] of [
    [[{ t: split, ratio: 2 }], { price: 44, splitAt: T0 }, 44],
    [[{ t: split, ratio: 2 }], { price: 88, splitAt: split - 60 }, 44],
    [[], { price: 88, splitAt: T0 }, 88],
  ] as const) {
    const s = store(),
      m = {
        ...world(() => 45),
        peek: () => ({ bars: { c: [90, 90, 90] }, info: { splits } }),
        refresh: async () => ({}),
      },
      a = new Alerts(s, m as never);
    put(s, { symbol: M, ...body });
    await a.quote(q(90, 'open', M));
    await a.quote(q(43, 'open', M));
    assert.equal((s.get('alert', 'a')!.body as { price: number }).price, want);
    assert.equal(a.log().length, 1);
    a.stop();
  }
});

/** 고치면 기억을 지우는 것까지 실제 서버와 같게 잇는다 (main.ts의 store.onChange) */
const wired = (s: InstanceType<typeof Store>, a: Al) =>
  s.onChange((docs, device) => {
    for (const d of docs) if (d.kind === 'alert' && device !== '알림') a.reset(d.id);
  });
/** 문을 열 때까지 봉을 주지 않는 시장 */
const gated = (price: (t: number) => number) => {
  let open = () => {};
  const gate = new Promise<void>((r) => (open = r)),
    w = world(price);
  return { open, market: { ...w, fresh: (s: string, b: string) => gate.then(() => w.fresh(s, b)) } };
};
test('앞의 알림이 봉을 기다리는 사이에 가격을 고친 알림은 옛 가격으로 울리지 않는다', async () => {
  const s = store(),
    g = gated(() => 150),
    a = new Alerts(s, g.market as never);
  wired(s, a);
  const line = { id: 'd', symbol: COIN, type: 'hline', points: [{ t: T0, p: 1 }], style: {} };
  s.apply(
    [
      { op: 'd', kind: 'drawing', id: 'd', base: 0, body: line },
      {
        op: 'z',
        kind: 'alert',
        id: 'z',
        base: 0,
        body: { id: 'z', symbol: COIN, kind: 'drawing', drawing: 'd', op: 'cross', interval: '60', active: true },
      },
    ],
    'pc',
  );
  put(s);
  const wait = a.quote(q(101));
  await settle();
  put(s, { price: 200 });
  g.open();
  await wait;
  await a.quote(q(101));
  await settle();
  assert.deepEqual(
    a.log().map((f) => f.detail),
    [],
  );
  assert.equal(s.get('alert', 'a')!.body.active, true);
  a.stop();
});
test('봉을 기다리는 사이에 고친 조건 알림은 옛 조건으로 울리지 않고, 고친 내용도 덮이지 않는다', async (t) => {
  for (const edit of [false, true])
    await t.test(edit ? '고침' : '그대로 둠', async (t) => {
      const go = clock(t),
        s = store(),
        w = world((x) => (x >= T0 + HOUR ? 101 : 99)),
        g = gated((x) => (x >= T0 + HOUR ? 101 : 99)),
        m = { ...w },
        a = new Alerts(s, m as never);
      wired(s, a);
      put(s, { kind: 'condition', expr: 'close > 100', price: undefined });
      await tick(a); // 처음에는 지금까지의 봉을 기준으로 삼기만 한다
      m.fresh = g.market.fresh;
      go(T0 + 2 * HOUR);
      const wait = tick(a);
      await settle();
      if (edit) put(s, { kind: 'condition', expr: 'close > 500', price: undefined });
      g.open();
      await wait;
      assert.equal(a.log().length, edit ? 0 : 1);
      assert.equal(s.get('alert', 'a')!.body.expr, edit ? 'close > 500' : 'close > 100');
      assert.equal(s.get('alert', 'a')!.body.active, edit);
      a.stop();
    });
});
test('지운 알림은 되짚다가도 울리지 않는다', async (t) => {
  const go = clock(t),
    s = store(),
    a = new Alerts(s, world(bump(T0 + HOUR, T0 + HOUR + 300, 101)) as never);
  put(s);
  await a.quote(q(99));
  go(T0 + 3 * HOUR);
  const wait = a.quote(q(99));
  s.apply([{ op: 'x', kind: 'alert', id: 'a', base: 1, deleted: true }], 'pc');
  await wait;
  await settle();
  assert.equal(a.log().length, 0);
  a.stop();
});

test('실시간 연결이 끊긴 동안 선을 찍고 돌아온 가격: 다시 이어지면 알려 준다', async (t) => {
  for (const [gap, from, to] of [
    [40, 10, 30], // 1분이 되지 않게 끊긴 것
    [20 * MIN, 5 * MIN, 8 * MIN],
  ])
    await t.test(`${gap}초`, async (t) => {
      const go = clock(t, T0 - 30),
        s = store(),
        a = new Alerts(s, world(bump(T0 + from, T0 + to, 101)) as never);
      put(s);
      await a.quote(q(99));
      go(T0);
      await a.quote(q(99));
      a.lost([COIN]);
      go(T0 + gap);
      await a.quote(q(99));
      await settle();
      const F = a.log();
      assert.equal(F.length, 1);
      assert.match(F[0].detail, /연결이 끊겨/);
      assert.doesNotMatch(F[0].detail, /잠들어/);
      a.stop();
    });
});
test('실시간 연결이 막혀 있어도 봉으로 대신 보고, 끊기기 전의 가격으로 다시 울리지 않는다', async (t) => {
  for (const [name, op, to] of [
    // 3분 45초부터 15초만 넘는다. 되짚은 때와 겹치는 1분 안의 일도 잡아야 한다
    ['15초만 넘음', 'up', T0 + 4 * MIN],
    // 넘어간 채로 있다. 끊기기 전에 들은 99를 지금 가격으로 여기면 "아래로"가 또 울린다
    ['넘어간 채로 있음', 'cross', Infinity],
  ] as const)
    await t.test(name, async (t) => {
      const go = clock(t),
        s = store(),
        a = new Alerts(s, world(bump(T0 + 3 * MIN + 45, to, 101)) as never);
      put(s, { repeat: 'bar', interval: '1', op });
      await a.quote(q(99));
      a.lost([COIN]);
      for (let i = 1; i <= 40; i++) {
        go(T0 + i * 15);
        await tick(a);
        await settle();
      }
      assert.deepEqual(
        a.log().map((f) => f.at),
        [(T0 + 3 * MIN) * 1000],
      );
      a.stop();
    });
});
test('연결이 아주 끊기면 포기하지 않고 그 사실을 보이다가, 이어지면 되짚는다', async (t) => {
  let down = true;
  const go = clock(t),
    s = store(),
    a = new Alerts(s, world(bump(T0 + 20 * MIN, T0 + 25 * MIN, 101), { fail: () => down }) as never);
  put(s);
  await a.quote(q(99));
  a.lost([COIN]);
  for (let i = 1; i <= 160; i++) {
    go(T0 + i * 15);
    await tick(a);
    await settle();
  }
  assert.match(a.problems().a ?? '', /받지 못하고 있습니다/);
  assert.equal(a.log().length, 0);
  down = false;
  go(T0 + 41 * MIN + 30);
  await a.quote(q(99));
  await settle();
  assert.equal(a.log().length, 1);
  assert.deepEqual(a.problems(), {});
  a.stop();
});

test('봉마다 한 번: 같은 봉에서는 한 번만, 다음 봉에서는 다시 울린다', async (t) => {
  const utc = (d: number, h: number, m = 0) => ymd(2026, 12, d) * DAY_S + h * HOUR + m * MIN;
  // [종목, 봉, 같은 봉 안의 두 때, 다음 봉]. 손으로 적은 때이고, 미국 정규장은 14:30(UTC)에 연다
  for (const [symbol, interval, a1, a2, b1] of [
    ['US:PLTR', '60', utc(22, 14, 35), utc(22, 15, 10), utc(22, 15, 31)],
    ['US:PLTR', '240', utc(22, 15, 0), utc(22, 17, 0), utc(22, 18, 31)],
    [COIN, '60', utc(22, 10, 5), utc(22, 10, 55), utc(22, 11, 1)],
    [COIN, '1D', utc(22, 1), utc(22, 23), utc(23, 1)],
    [COIN, '1W', utc(22, 1), utc(27, 23), utc(28, 1)], // 27일은 일요일
    [COIN, '1M', utc(2, 1), utc(31, 23), utc(32, 1)],
    [COIN, '3M', ymd(2026, 10, 1) * DAY_S, utc(31, 23), utc(32, 1)],
    ['FX:USDKRW', '1D', utc(21, 22, 30), utc(22, 3), utc(22, 22, 30)], // 뉴욕 17시에 하루가 바뀐다
  ] as const)
    await t.test(`${symbol} ${interval}`, async () => {
      const iv = parseInterval(interval),
        cal = calendars[calOf(symbol)],
        k = (x: number) => ringBar(x, iv, cal).k;
      assert.equal(k(a1), k(a2));
      assert.notEqual(k(a1), k(b1));
      // 달력을 모르는 구글 스크립트도 같은 번호를 얻는다
      const { per, offset } = ringBar(a1, iv, cal);
      for (const x of [a1, a2, b1]) assert.equal(Math.floor((x + offset) / per), k(x));
    });
});
test('봉마다 한 번: 실제로 선을 여러 번 오가도 미국 1시간봉에서 한 번만 울린다', async (t) => {
  const open = ymd(2026, 12, 22) * DAY_S + 14.5 * HOUR,
    go = clock(t, open + 5 * MIN),
    s = store(),
    a = new Alerts(s, world(() => 99) as never),
    US = 'US:PLTR';
  put(s, { symbol: US, repeat: 'bar' });
  for (let i = 0; i <= 100; i++) {
    go(open + 5 * MIN + i * 30);
    await a.quote(q(Math.floor(i / 20) % 2 ? 101 : 99, 'open', US)); // 10분마다 오간다: 14:35~15:25
  }
  assert.equal(a.log().length, 1);
  a.stop();
});
