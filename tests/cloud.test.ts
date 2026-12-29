/** 컴퓨터가 꺼진 동안의 알림: 구글 스크립트를 가짜 구글 위에서 실제로 돌려 본다 */
import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { aggregate, emptyBars, parseInterval, type Bars } from '../shared/bars.ts';
import { calendars, ymd } from '../shared/calendar.ts';
import { levelsAt, type Drawing, type World } from '../shared/drawing.ts';
import { calOf } from '../shared/symbols.ts';
import { TimeAxis } from '../shared/timeaxis.ts';
import { closing, tmp } from './tmp.ts';

process.env.FIBO_TOAST = '0';
process.env.NTFY_TOPIC = 'topic-for-tests';
for (const k of ['TELEGRAM_TOKEN', 'TELEGRAM_CHAT']) process.env[k] = '';
// 시험이 진짜 알림을 보내지 않게 한다
const sent: string[] = [];
globalThis.fetch = (async (u: string, o: { body: string }) => {
  if (!String(u).startsWith('https://ntfy.sh/')) throw new Error('시험에서 부르면 안 되는 주소: ' + u);
  sent.push(JSON.parse(o.body).title);
  return new Response('{}');
}) as never;
const { Alerts } = await import('../server/alerts.ts'),
  { Store } = await import('../server/store.ts'),
  { Cloud, CODE } = await import('../server/cloud.ts'),
  { ahead } = await import('../server/ahead.ts'),
  { feedsOf } = await import('../server/feeds.ts');

const MIN = 60,
  HOUR = 3600,
  COIN = 'BINANCE:BTCUSDT',
  T0 = ymd(2026, 12, 22) * 86400 + 10 * HOUR;
type Price = (t: number) => number;
const minutes = (price: Price, from: number, to: number) => {
  const m = emptyBars();
  for (let t = Math.ceil(from / 60) * 60; t <= to; t += MIN) {
    const S = [0, 15, 30, 45, 59].map((x) => price(Math.min(to, t + x)));
    m.k.push(t);
    m.t.push(t);
    m.o.push(S[0]);
    m.c.push(S.at(-1)!);
    m.h.push(Math.max(...S));
    m.l.push(Math.min(...S));
    m.v.push(1);
  }
  return m;
};
/** 컴퓨터가 보는 시장 */
const market = (price: Price) => ({
  peek: () => null,
  fresh: async (symbol: string, base: string) => {
    const cal = calendars[calOf(symbol)],
      now = Math.floor(Date.now() / 1000),
      all = minutes(price, T0 - 4 * 86400, now),
      keep = all.t.map((t) => cal.segments(cal.dayOf(t), false).some((s) => t >= s.start && t < s.end)),
      m = Object.fromEntries(
        Object.entries(all).map(([k, v]) => [k, (v as number[]).filter((_, i) => keep[i])]),
      ) as unknown as Bars,
      iv = base === '1d' ? '1D' : String(parseInt(base));
    return {
      bars: base === '1m' ? m : aggregate(m, parseInterval(iv), cal, false),
      info: { symbol, base, splits: [], dividends: [], error: null },
    };
  },
});
/** 가짜 구글. 스크립트의 글은 진짜 그대로 쓴다 */
function google(
  price: Price,
  o: { block?: (u: string) => number | null; push?: () => number; noMail?: () => boolean } = {},
) {
  const P = new Map<string, string>(),
    asked: string[] = [],
    phone: { title: string; message: string }[] = [],
    mail: string[] = [];
  let triggers: string[] = [];
  const res = (code: number, body: unknown) => ({
      getResponseCode: () => code,
      getContentText: () => JSON.stringify(body),
    }),
    quote = ({ url }: { url: string }) => {
      asked.push(url);
      const bad = o.block?.(url);
      if (bad) return res(bad, {});
      const u = new URL(url),
        now = Math.floor(Date.now() / 1000);
      if (u.host.includes('yahoo')) {
        const b = minutes(price, +u.searchParams.get('period1')!, now);
        return res(200, {
          chart: {
            result: [{ timestamp: b.t, indicators: { quote: [{ open: b.o, high: b.h, low: b.l, close: b.c }] } }],
          },
        });
      }
      const from = +(u.searchParams.get('startTime') ?? u.searchParams.get('start') ?? (now - 300 * 60) * 1000) / 1000,
        step = { '5m': 300, '1h': 3600 }[u.searchParams.get('interval') ?? ''] ?? 60,
        m = minutes(price, from, now),
        b = step === 60 ? m : aggregate(m, parseInterval(String(step / 60)), calendars['247'], false),
        rows = b.t.map((t, i) => [t * 1000, b.o[i], b.h[i], b.l[i], b.c[i]]).slice(0, 1000);
      return res(200, u.host.includes('okx') ? { data: rows.reverse() } : rows);
    };
  const store = {
    getProperty: (k: string) => P.get(k) ?? null,
    setProperty: (k: string, v: string) => store.setProperties({ [k]: v }),
    setProperties(x: Record<string, string>) {
      for (const [k, v] of Object.entries(x)) {
        assert.ok(Buffer.byteLength(v) <= 9 * 1024, `구글은 한 칸에 9KB까지만 받는다 (${k})`);
        P.set(k, v);
      }
      assert.ok([...P].reduce((a, [k, v]) => a + k.length + v.length, 0) < 500 * 1024);
    },
    getProperties: () => Object.fromEntries(P),
    deleteProperty: (k: string) => P.delete(k),
    deleteAllProperties: () => P.clear(),
  };
  const ctx = vm.createContext({
    get Date() {
      return globalThis.Date;
    },
    Math,
    JSON,
    PropertiesService: { getScriptProperties: () => store },
    LockService: { getScriptLock: () => ({ tryLock: () => true, releaseLock() {} }) },
    ScriptApp: {
      getProjectTriggers: () => triggers.map((f) => ({ getHandlerFunction: () => f })),
      newTrigger: (f: string) => ({
        timeBased: () => ({ everyMinutes: (n: number) => (assert.equal(n, 1), { create: () => triggers.push(f) }) }),
      }),
      deleteTrigger: () => (triggers = []),
    },
    ContentService: { MimeType: { JSON: 1 }, createTextOutput: (s: string) => ({ setMimeType: () => s }) },
    UrlFetchApp: {
      fetchAll: (L: { url: string }[]) => L.map(quote),
      fetch: (_: string, x: { payload: string }) => {
        const c = o.push?.() ?? 200;
        if (c < 300) phone.push(JSON.parse(x.payload));
        return res(c, {});
      },
    },
    MailApp: {
      sendEmail(_: string, t: string, body: string) {
        if (o.noMail?.()) throw new Error('한도');
        mail.push(`${t} ${body}`);
      },
    },
    Session: { getEffectiveUser: () => ({ getEmail: () => 'me' }) },
  });
  vm.runInContext(fs.readFileSync(CODE, 'utf8'), ctx);
  const call = (f: string, ...a: unknown[]) => {
    ctx.__a = a;
    return vm.runInContext(`${f}(...__a)`, ctx);
  };
  return {
    asked,
    phone,
    mail,
    props: P,
    call,
    triggers: () => triggers,
    tick: () => call('tick'),
    wire: async (m: unknown) => JSON.parse(call('doPost', { postData: { contents: JSON.stringify(m) } })),
  };
}
const clock = (t: TestContext, at = T0) => {
  t.mock.timers.enable({ apis: ['Date'], now: at * 1000 });
  return (sec: number) => t.mock.timers.setTime(sec * 1000);
};
const settle = async () => {
  for (let i = 0; i < 80; i++) await new Promise((r) => setImmediate(r));
};
const q = (price: number, symbol = COIN, state = 'open') =>
  ({ symbol, price, prev: price, time: Date.now() / 1000, at: Date.now(), state, source: '' }) as never;
/** 컴퓨터 한 대: 저장소, 알림, 구글 연결. 끄고 다시 켤 수 있다 */
function pc(price: Price, g: ReturnType<typeof google>, dir = tmp()) {
  const file = path.join(dir, 'cloud.json');
  if (!fs.existsSync(file)) fs.writeFileSync(file, JSON.stringify({ url: 'x', key: 'k'.repeat(48), mail: false }));
  const s = closing(new Store(dir)),
    a = new Alerts(s, market(price) as never),
    c = new Cloud(a, file, g.wire as never);
  return {
    s,
    a,
    c,
    dir,
    put: (more: object = {}, id = 'a') =>
      s.apply(
        [
          {
            op: Math.random().toString(36),
            kind: 'alert',
            id,
            base: s.get('alert', id)?.rev ?? 0,
            body: {
              id,
              symbol: COIN,
              name: '',
              kind: 'price',
              op: 'cross',
              price: 100,
              interval: '60',
              scale: 'lin',
              repeat: 'once',
              active: true,
              push: true,
              createdAt: Date.now(),
              ...more,
            },
          },
        ],
        'pc',
      ),
  };
}
const pair = (g: ReturnType<typeof google>) => g.wire({ op: 'pair', key: 'k'.repeat(48) });
const bump =
  (from: number, to: number, v: number, base = 99): Price =>
  (t) =>
    t >= from && t < to ? v : base;
/** 1분마다 구글의 시계가 스크립트를 깨운다 */
const run = (g: ReturnType<typeof google>, go: (s: number) => void, from: number, to: number) => {
  for (let t = from; t <= to; t += MIN) {
    go(t);
    g.tick();
  }
};

test('컴퓨터를 끄면 스크립트가 넘겨받아 한 번 알리고, 다시 켜면 두 번 울리지 않는다', async (t) => {
  const go = clock(t),
    price = bump(T0 + 2 * HOUR + 20, T0 + 2 * HOUR + 80, 103),
    g = google(price);
  await pair(g);
  assert.deepEqual(g.triggers(), ['tick']);
  const A = pc(price, g);
  A.put();
  await A.a.quote(q(99));
  await A.c.beat();
  go(T0 + 100);
  await A.a.quote(q(99));
  await A.c.stop();
  A.a.stop();
  run(g, go, T0 + 120, T0 + 5 * HOUR);
  assert.equal(g.phone.length, 1, JSON.stringify(g.phone));
  assert.match(g.phone[0].title, /^BTCUSDT 100\.00? 위로/);
  sent.length = 0;
  const B = pc(price, g, A.dir),
    fired: string[] = [];
  B.a.onFire = (f) => fired.push(f.detail);
  const up = B.a.catchUp();
  await B.a.quote(q(99));
  await up;
  await settle();
  await B.c.beat();
  assert.equal(fired.length, 1);
  assert.match(fired[0], /구글 스크립트가 알렸습니다/);
  assert.equal(B.s.get('alert', 'a')!.body.active, false);
  assert.deepEqual(sent, [], '휴대폰으로 다시 보내지 않는다');
  B.a.stop();
});
test('컴퓨터가 켜져 있는 동안 스크립트는 시세를 묻지 않는다. 말없이 꺼지면 5분 뒤에 넘겨받아 그사이도 본다', async (t) => {
  const go = clock(t),
    price = bump(T0 + 1230, T0 + 1260, 97, 101),
    g = google(price);
  await pair(g);
  const A = pc(price, g);
  A.put();
  for (let k = 0; k <= 10; k++) {
    go(T0 + k * 120);
    await A.a.quote(q(101));
    await A.c.beat();
    g.tick();
  }
  assert.equal(g.asked.length, 0);
  // T0+1200이 마지막 신호. 30초 뒤 값이 잠깐 내려갔다 온다
  run(g, go, T0 + 1260, T0 + 1200 + 290);
  assert.equal(g.asked.length, 0);
  run(g, go, T0 + 1200 + 310, T0 + 1200 + 600);
  assert.equal(g.phone.length, 1, '꺼진 직후에 지나간 가격도 1분봉에서 찾는다');
  assert.match(g.phone[0].title, /아래로/);
  A.a.stop();
});
test('스크립트가 본 바로 뒤, 같은 1분 안에 튄 가격도 다음 1분에 찾는다', async (t) => {
  const go = clock(t),
    price = bump(T0 + 625, T0 + 640, 103),
    g = google(price);
  await pair(g);
  const A = pc(price, g);
  A.put();
  await A.a.quote(q(99));
  await A.c.beat();
  await A.c.stop();
  A.a.stop();
  run(g, go, T0 + 70, T0 + 610);
  assert.equal(g.phone.length, 0);
  run(g, go, T0 + 670, T0 + 900);
  assert.equal(g.phone.length, 1);
});
test('여러 번 울리는 알림: 같은 봉에서 되풀이하지 않고, 돌아온 컴퓨터도 같은 봉에서 또 울리지 않는다', async (t) => {
  const go = clock(t),
    price: Price = (x) => (x < T0 + 300 ? 99 : Math.floor(x / 300) % 2 ? 101 : 99),
    g = google(price);
  await pair(g);
  const A = pc(price, g);
  A.put({ repeat: 'bar' });
  await A.a.quote(q(99));
  await A.c.beat();
  await A.c.stop();
  A.a.stop();
  run(g, go, T0 + 60, T0 + 3 * HOUR - 60);
  assert.equal(g.phone.length, 3, '1시간봉 셋에서 한 번씩');
  const B = pc(price, g, A.dir),
    n: string[] = [];
  B.a.onFire = (f) => n.push(f.detail);
  sent.length = 0;
  await B.a.catchUp();
  await B.a.quote(q(price(Date.now() / 1000)));
  await settle();
  assert.equal(n.length, 3);
  assert.deepEqual(sent, []);
  B.a.stop();
});
test('거래소가 구글을 막으면 다른 곳의 같은 코인으로 보고, 그렇게 적는다', async (t) => {
  const go = clock(t),
    price = bump(T0 + 600, T0 + 900, 103),
    g = google(price, { block: (u) => (/binance/.test(u) ? 451 : null) });
  await pair(g);
  const A = pc(price, g);
  A.put();
  await A.a.quote(q(99));
  await A.c.beat();
  await A.c.stop();
  A.a.stop();
  run(g, go, T0 + 60, T0 + 1200);
  assert.equal(g.phone.length, 1);
  assert.match(g.phone[0].message, /Binance 대신 OKX 시세로 보았습니다/);
});
test('시세를 끝내 못 받으면 20분 뒤에 그 사실을 알리고, 다시 받게 되면 그동안을 되짚는다', async (t) => {
  let down = true;
  const go = clock(t),
    price = bump(T0 + 1000, T0 + 1100, 103),
    g = google(price, { block: () => (down ? 403 : null) });
  await pair(g);
  const A = pc(price, g);
  A.put();
  await A.a.quote(q(99));
  await A.c.beat();
  await A.c.stop();
  A.a.stop();
  run(g, go, T0 + 60, T0 + 2 * HOUR);
  assert.equal(g.phone.length, 1);
  assert.match(g.phone[0].title, /시세를 받지 못하고 있습니다/);
  down = false;
  run(g, go, T0 + 2 * HOUR + 60, T0 + 2 * HOUR + 120);
  assert.equal(g.phone.length, 2);
  assert.match(g.phone[1].title, /위로/);
});
test('휴대폰으로 보내지 못하면 메일로, 메일도 막히면 될 때까지 다시 보낸다', async (t) => {
  let code = 429;
  let noMail = false;
  const go = clock(t),
    price = bump(T0 + 300, T0 + 600, 103),
    g = google(price, { push: () => code, noMail: () => noMail });
  await pair(g);
  const A = pc(price, g);
  A.put();
  await A.a.quote(q(99));
  await A.c.beat();
  await A.c.stop();
  A.a.stop();
  A.a.stop();
  // 메일로 대신 간다
  run(g, go, T0 + 60, T0 + 360);
  assert.equal(g.phone.length, 0);
  assert.equal(g.mail.length, 1);
  assert.match(g.mail[0], /위로.*메일로 보냅니다 \(응답 429\)/s);
  // 둘 다 막히면 남겨 두었다가 보낸다
  const B = pc(price, g, A.dir);
  await B.c.beat();
  B.put({ price: 101 }, 'b');
  await B.a.quote(q(103));
  B.c.touch();
  await B.c.beat();
  await B.c.stop();
  B.a.stop();
  noMail = true;
  run(g, go, T0 + 420, T0 + 720);
  assert.equal(g.mail.length, 1);
  code = 200;
  run(g, go, T0 + 780, T0 + 840);
  assert.equal(g.phone.length, 1);
  assert.match(g.phone[0].title, /101.* 아래로/);
});
test('미국 주식: 장이 닫혀 있으면 묻지 않고, 장외 가격으로 울리지 않으며, 시가가 선을 뛰어넘으면 울린다', async (t) => {
  const us = calendars.us,
    d = ymd(2026, 12, 22),
    [s] = us.segments(d, false),
    [n] = us.segments(d + 1, false),
    go = clock(t, s.end - 1800),
    // 장외에서 잠깐 95까지 내려갔다가 다음 날 103에서 연다
    price: Price = (x) => (x < s.end ? 99 : x < s.end + 3600 ? 95 : x < n.start ? 99 : 103),
    g = google(price);
  await pair(g);
  const A = pc(price, g);
  A.put({ symbol: 'US:PLTR', interval: '1D' });
  A.put({ symbol: 'US:PLTR', interval: '1D', price: 97, ext: true }, 'b');
  await A.a.quote(q(99, 'US:PLTR'));
  await A.c.beat();
  await A.c.stop();
  A.a.stop();
  run(g, go, s.end - 1740, s.end + 2 * HOUR);
  assert.deepEqual(
    g.phone.map((p) => p.title.replace(/^PLTR /, '')),
    ['97.00 아래로'],
    '장외까지 보기로 한 알림만 울린다',
  );
  const before = g.asked.length;
  run(g, go, n.start - 3 * HOUR, n.start - 60);
  assert.equal(g.asked.length, before, '남은 알림은 정규장만 보므로 묻지 않는다');
  run(g, go, n.start, n.start + 180);
  assert.equal(g.phone.length, 2);
  assert.match(g.phone[1].title, /100\.00 위로/);
});
test('다른 사람의 요청과 두 번째 Fibo는 받지 않는다', async (t) => {
  clock(t);
  const g = google(() => 99);
  assert.ok((await g.wire({ op: 'put', key: 'x' })).unpaired);
  assert.ok((await g.wire({ op: 'pair', key: '짧음' })).error);
  await pair(g);
  for (const op of ['pair', 'pull', 'off', 'put', 'test'])
    assert.ok((await g.wire({ op, key: 'z'.repeat(48) })).badKey, op);
  assert.equal((await g.wire({ op: 'off', key: 'k'.repeat(48) })).ok, true);
  assert.equal(g.props.size, 0);
  assert.deepEqual(g.triggers(), []);
});
test('볼 수 없는 알림은 이유와 함께 알려 준다', async (t) => {
  clock(t);
  const g = google(() => 99);
  await pair(g);
  const A = pc(() => 99, g);
  A.put({ kind: 'condition', expr: 'close > 1' });
  A.put({ symbol: 'US:PLTR/US:QQQ' }, 'b');
  A.put({}, 'c');
  await A.c.beat();
  const s = A.c.status();
  assert.equal(s.covered, 1);
  assert.equal(s.skipped.length, 2);
  assert.match(s.skipped[0].why, /조건식/);
  A.a.stop();
});
test('시세를 받을 곳: 다른 거래소로 대신할 때는 같은 돈으로 거래되는 같은 코인만', () => {
  const alt = (id: string) => (feedsOf(id) as { n: string; alt?: string }[]).filter((f) => f.alt).map((f) => f.n);
  assert.deepEqual(alt('BYBIT:BTCUSDT'), ['OKX', 'Binance']);
  assert.deepEqual(alt('BYBIT:BTCUSDT.P'), ['OKX']);
  assert.deepEqual(alt('BINANCE:BTCUSDT.P'), ['OKX', 'Bybit']);
  assert.deepEqual(alt('UPBIT:BTCKRW'), ['빗썸']);
  assert.deepEqual(alt('COINBASE:BTCUSD'), []);
  assert.deepEqual(alt('US:PLTR'), []);
  assert.equal(typeof feedsOf('FRED:CPIAUCSL'), 'string');
});

// ── 앞날의 선 ──
const drawing = (type: string, points: { t: number; p: number }[], more = {}) =>
  ({
    id: 'd',
    symbol: 'US:PLTR',
    type,
    points,
    style: { color: '#2f74b5', width: 1, dash: 0, extL: true, extR: true, extendLeft: true, extendRight: true },
    z: 1,
    visible: true,
    locked: false,
    splitAt: 2e9,
    createdAt: 1,
    ...more,
  }) as unknown as Drawing;
const script = google(() => 1);
test('미리 계산한 조각의 가격이 그때 컴퓨터가 셈할 값과 같다: 봉 간격, 시장, 로그 눈금', () => {
  const now = T0;
  let compared = 0;
  for (const [id, iv] of [
    ['us', '1D'],
    ['us', '1W'],
    ['us', '60'],
    ['us', '15'],
    ['kr', '1D'],
    ['kr', '30'],
    ['247', '1'],
    ['247', '240'],
    ['247', '1D'],
    ['fut', '60'],
  ] as const)
    for (const scale of ['lin', 'log'] as const) {
      const cal = calendars[id],
        I = parseInterval(iv),
        raw = minutesOf(
          cal,
          now,
          I.kind === 'min' ? (I.n < 5 ? 1 : 12) : 300,
          I.kind === 'min' ? Math.min(60, I.n) : 0,
        ),
        b = aggregate(raw, I, cal, false),
        days = [...new Set(raw.t.map((t) => cal.dayOf(t)))],
        w: World = { axis: new TimeAxis(b.k, b.t, I, cal, false, days), bars: b, scale, splits: [] },
        n = b.t.length,
        d = drawing(
          'fibChannel',
          [
            { t: b.t[n - 30], p: 120 },
            { t: b.t[n - 10], p: 133 },
            { t: b.t[n - 20], p: 100 },
          ],
          { levels: [0, 0.5, 1, 2].map((v) => ({ v, on: true, color: '#fff' })), extL: true, extR: true },
        ),
        until = now + 20 * 86400,
        L = ahead(d, w, null, now, until);
      for (let k = 0; k < 400; k++) {
        const t = Math.floor(now + (((k * 7919) % 400) / 400) * (until - now - 3600)),
          seg = cal.segments(cal.dayOf(t), false).some((s) => t >= s.start && t < s.end);
        if (!seg) continue;
        for (const x of levelsAt(d, w, w.axis.indexOf(t))) {
          const g = L.find((y) => y.k === String(x.level))!.g,
            p = script.call('priceAt', JSON.parse(JSON.stringify(g)), t);
          assert.ok(
            Math.abs(p - x.price) < Math.max(1e-6, Math.abs(x.price) * 1e-7),
            `${id} ${iv} ${scale} ${new Date(t * 1000).toISOString()} 레벨 ${x.level}: ${p} / ${x.price}`,
          );
          compared++;
        }
      }
    }
  assert.ok(compared > 4000, String(compared));
});
/** 그 시장이 열린 때만 있는 봉 */
function minutesOf(cal: (typeof calendars)['us'], now: number, days: number, step: number): Bars {
  const b = emptyBars();
  for (let d = cal.dayOf(now) - days; d <= cal.dayOf(now); d++) {
    if (!cal.isOpen(d)) continue;
    for (const s of cal.segments(d, false))
      for (let t = s.start; t < s.end && t <= now; t += step ? step * 60 : 1e9) {
        const p = 110 + 10 * Math.sin(t / 86400 / 5);
        for (const [k, v] of Object.entries({ k: t, t, o: p, h: p + 1, l: p - 1, c: p, v: 1 })) b[k as 'k'].push(v);
      }
  }
  return b;
}
