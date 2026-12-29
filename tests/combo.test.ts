import { test } from 'node:test';
import assert from 'node:assert/strict';
import { emptyBars, type Bars } from '../shared/bars.ts';
import { calendars, ymd } from '../shared/calendar.ts';
import { calc, combine, comboSplits, follow } from '../shared/combo.ts';
import { splitFactor } from '../shared/drawing.ts';
import { BUNDLES, COMBOS } from '../shared/instruments.ts';
import {
  calOf,
  canonical,
  codeOf,
  comboName,
  digitsOf,
  hasExt,
  hasQuotes,
  insteadOf,
  isCrypto,
  legsOf,
  marketOf,
  ratioOf,
} from '../shared/symbols.ts';

type R = [t: number, o: number, h: number, l: number, c: number];
const bars = (L: R[]): Bars => {
    const b = emptyBars();
    for (const [t, o, h, l, c] of L) {
      b.k.push(t);
      b.t.push(t);
      b.o.push(o);
      b.h.push(h);
      b.l.push(l);
      b.c.push(c);
      b.v.push(1);
    }
    return b;
  },
  leg = (L: R[], step: number) => ({ bars: bars(L), step: () => step }),
  us = calendars.us,
  open = (d: number) => us.segments(d, false)[0].start;

test('식을 읽는다: 거래소 이름이 뒤따르는 기호에서만 자른다', () => {
  assert.equal(canonical('NASDAQ:PLTR/NASDAQ:QQQ'), 'US:PLTR/US:QQQ');
  assert.equal(canonical('NYSE:BRK/B'), 'US:BRK.B');
  assert.equal(canonical('NYSE:BRK.B - NYSE:KO'), 'US:BRK.B-US:KO');
  assert.equal(canonical('UPBIT:BTCKRW/BINANCE:BTCUSDT/FX_IDC:USDKRW'), 'UPBIT:BTCKRW/BINANCE:BTCUSDT/FX:USDKRW');
  assert.deepEqual(legsOf('US:A*US:B-US:C'), { ids: ['US:A', 'US:B', 'US:C'], ops: ['*', '-'] });
  assert.equal(canonical('US:A/US:B/US:C/US:D/US:E'), null);
  assert.equal(canonical('US:PLTR/<img>:X'), null);
});
test('계산한 차트는 어느 한 시장의 종목으로 다뤄지지 않는다', () => {
  const id = 'US:PLTR/BINANCE:BTCUSDT';
  assert.equal(marketOf(id), '=');
  assert.equal(codeOf(id), 'PLTR/BTCUSDT');
  assert.ok(!hasExt(id) && !isCrypto(id) && hasQuotes(id));
  assert.ok(!hasQuotes('US:PLTR/OANDA:XAUUSD'));
  assert.equal(comboName(id, codeOf), 'PLTR ÷ BTCUSDT');
  assert.equal(calOf(id), 'us', '거래 시간이 짧은 쪽');
  assert.equal(calOf('BINANCE:BTCUSDT/US:PLTR'), 'us');
  assert.equal(calOf('UPBIT:BTCKRW/BINANCE:BTCUSDT/FX:USDKRW'), '247', '환율은 단위만 바꾸므로 주말에도 멈추지 않는다');
  assert.equal(calOf('IDX:KOSPI/FX:USDKRW'), 'kr');
  assert.equal(calOf('FX:USDKRW/FX:USDCNY'), 'fx');
  assert.equal(digitsOf('US:PLTR/US:SPY', 0.305), 4);
  assert.equal(digitsOf('US:PLTR/US:SPY', 0.00123), 6);
});
test('셈의 차례: 나누기와 곱하기가 먼저다', () => {
  assert.equal(calc([10, 2, 3, 6], ['/', '-', '/']), 4.5);
  assert.equal(calc([5, 2], ['-']), 3);
  assert.equal(calc([100, 4, 5], ['/', '/']), 5);
});
test('일봉: 같은 날끼리 계산하고, 쉬는 시장은 마지막 종가를 쓴다', () => {
  const [a, b, c] = [ymd(2026, 12, 21), ymd(2026, 12, 22), ymd(2026, 12, 23)],
    kr = calendars.kr,
    A = leg(
      [a, b, c].map((d, i): R => [open(d), 100 + i, 110 + i, 90 + i, 105 + i]),
      86400,
    ),
    // 코스피는 22일에 쉬었다고 치면 21일 종가를 이어 쓴다
    B = leg(
      [a, c].map((d): R => [kr.segments(d, false)[0].start, 10, 11, 9, 10]),
      86400,
    ),
    r = combine('US:X/KR:005930', [A, B], 86400);
  assert.equal(r.t.length, 3);
  assert.deepEqual([r.o[0], r.c[0]], [10, 10.5]);
  assert.equal(r.c[1], 10.6);
  for (let i = 0; i < 3; i++) assert.ok(r.h[i] >= Math.max(r.o[i], r.c[i]) && r.l[i] <= Math.min(r.o[i], r.c[i]));
});
test('일봉: 한쪽이 상장하기 전과 너무 오래 끊긴 때는 만들지 않는다', () => {
  const D = Array.from({ length: 40 }, (_, i) => ymd(2026, 9, 1) + i).filter(us.isOpen),
    A = leg(
      D.map((d): R => [open(d), 1, 1, 1, 1]),
      86400,
    ),
    B = leg(
      D.slice(5, 8).map((d): R => [open(d), 2, 2, 2, 2]),
      86400,
    ),
    r = combine('US:X/US:Y', [A, B], 86400);
  assert.equal(us.dayOf(r.t[0]), D[5]);
  assert.ok(us.dayOf(r.t.at(-1)!) - D[7] <= 12);
});
test('1시간봉: 9시 30분에 여는 미국 봉에 코인의 30분봉을 맞춰 같은 시각의 값을 쓴다', () => {
  const t = open(ymd(2026, 12, 22)), // 14:30 UTC
    A = leg([[t, 200, 210, 190, 204], [t + 3600, 204, 208, 200, 202]], 3600), // prettier-ignore
    B = leg(
      Array.from({ length: 8 }, (_, i): R => [t - 3600 + i * 1800, 100 + i, 101 + i, 99 + i, 100.5 + i]),
      1800,
    ),
    r = combine('US:X/BINANCE:BTCUSDT', [A, B], 3600);
  // 14:30에 열린 봉의 시가는 14:30에 시작한 30분봉의 시가, 종가는 15:30에 끝난 30분봉의 종가
  assert.equal(r.o[0], 200 / 102);
  assert.equal(r.c[0], 204 / 103.5);
  assert.equal(r.o[1], 204 / 104);
  assert.equal(r.c[1], 202 / 105.5);
});
test('1시간봉: 눈금이 어긋난 자료만 있으면 아직 오지 않은 값을 미리 쓰지 않는다', () => {
  const t = open(ymd(2026, 12, 22)),
    A = leg([[t, 200, 200, 200, 200], [t + 3600, 200, 200, 200, 200]], 3600), // prettier-ignore
    // 14:00, 15:00, 16:00에 시작하는 1시간봉
    B = leg(
      [0, 1, 2, 3].map((i): R => [t - 1800 + i * 3600, 10 + i, 10 + i, 10 + i, 10.5 + i]),
      3600,
    ),
    r = combine('US:X/BINANCE:BTCUSDT', [A, B], 3600);
  // 15:30에 닫힌 봉은 15:00에 끝난 14시 봉까지만 안다
  assert.equal(r.c[0], 200 / 10.5);
});
test('차이는 0이나 음수여도 그대로 둔다', () => {
  const t = open(ymd(2026, 12, 22)),
    r = combine('US:X-US:Y', [leg([[t, 5, 6, 4, 5]], 86400), leg([[t, 7, 8, 6, 5]], 86400)], 86400);
  assert.deepEqual([r.o[0], r.c[0]], [-2, 0]);
});
test('이름을 붙인 비율은 모두 바른 표기이고 묶음에 들어 있다', () => {
  const B = new Set(BUNDLES.at(-1)!.items);
  for (const id of Object.keys(COMBOS)) {
    assert.equal(canonical(id), id, id);
    assert.ok(hasQuotes(id) && calendars[calOf(id)] && B.has(id), id);
  }
});
test('안의 종목이 분할돼도 전에 그린 그림이 제자리에 있도록 비율의 배수를 구한다', () => {
  const a = [{ t: 100, ratio: 4 }],
    b = [{ t: 200, ratio: 2 }];
  // 나눠지는 쪽이 4:1이면 비율은 1/4, 나누는 쪽이 2:1이면 비율은 2배
  assert.deepEqual(comboSplits('US:A/US:B', [a, b]), [{ t: 100, ratio: 4 }, { t: 200, ratio: 0.5 }]); // prettier-ignore
  assert.equal(splitFactor(50, comboSplits('US:A/US:B', [a, b])!), 0.5);
  assert.equal(splitFactor(150, comboSplits('US:A/US:B', [a, b])!), 2);
  assert.equal(comboSplits('US:A-US:B', [a, []]), null, '차이는 한 배수로 나타낼 수 없다');
  assert.deepEqual(comboSplits('US:A-US:B', [[], []]), []);
});
test('비교하던 두 차트를 나눈 식으로 바꾼다', () => {
  assert.equal(ratioOf('US:A', 'US:B'), 'US:A/US:B');
  assert.equal(ratioOf('US:A/US:B', 'US:C'), 'US:A/US:B/US:C');
  assert.equal(ratioOf('US:A', 'US:B/US:C'), 'US:A/US:B*US:C');
  assert.equal(ratioOf('US:A', 'US:B*US:C'), 'US:A/US:B/US:C');
  assert.equal(ratioOf('US:A-US:B', 'US:C'), null);
  assert.equal(ratioOf('US:A/US:B', 'US:C/US:D/US:E'), null);
});
test('받을 수 없는 종목이 식에 있으면 그 종목만 바꿔 권한다', () => {
  assert.deepEqual(insteadOf('OANDA:XAUUSD/US:SPY')?.ids[0], 'FUT:GC/US:SPY');
  assert.equal(insteadOf('US:PLTR/US:QQQ'), null);
  assert.equal(canonical('NASDAQ:PLTR/2'), null, '숫자로 나눈 식을 없는 종목으로 읽지 않는다');
});
test('USD/KRW, BTC/USDT, BRK/B는 나눗셈이 아니라 원래 한 종목이다', async () => {
  process.env.FIBO_OFFLINE = '1';
  const { Directory } = await import('../server/directory.ts'),
    us = ['WTI', 'BRK.B', 'BRK.A', 'B', 'PLTR', 'QQQ', 'GOLD', 'CORN', 'DOW'].map((c) => ({
      id: `US:${c}`,
      code: c,
      name: c,
      ex: '',
      type: '주식',
      w: 10,
    })),
    store = {
      blob: (k: string) => (k.endsWith('us') ? us : [{ ...us[0], id: 'KR:000001', code: '000001' }]),
      setBlob() {},
    },
    d = new Directory(store as never),
    top = (q: string) => d.search(q)[0]?.id;
  assert.equal(top('USD/KRW'), 'FX:USDKRW');
  await d.ready;
  assert.equal(top('EUR/USD'), 'FX:EURUSD');
  assert.equal(top('BRK/B'), 'US:BRK.B');
  assert.equal(top('PLTR/QQQ'), 'US:PLTR/US:QQQ');
  assert.equal(top('NASDAQ:PLTR/NASDAQ:QQQ'), 'US:PLTR/US:QQQ');
  assert.equal(top('금/은'), 'FUT:GC/FUT:SI');
  assert.equal(top('금 ÷ 은'), 'FUT:GC/FUT:SI');
  assert.equal(top('브렌트 - WTI'), 'FUT:BZ-FUT:CL');
  assert.equal(top('WTI'), 'FUT:CL', '코드가 WTI인 작은 회사보다 원유가 먼저');
  assert.equal(top('IDX:KOSPI/FX:USDKRW'), 'IDX:KOSPI/FX:USDKRW');
  // 영어 이름. 이름이 같은 회사(GOLD, DOW)보다 원자재와 지수가 먼저다
  for (const [q, id] of Object.entries({
    gold: 'FUT:GC',
    Silver: 'FUT:SI',
    copper: 'FUT:HG',
    'natural gas': 'FUT:NG',
    oil: 'FUT:CL',
    brent: 'FUT:BZ',
    corn: 'FUT:ZC',
    'orange juice': 'FUT:OJ',
    nikkei: 'IDX:NI225',
    'dow jones': 'IDX:DJI',
    'dollar index': 'IDX:DXY',
  }))
    // prettier-ignore
    assert.equal(top(q), id, q);
  assert.equal(top('gold/silver'), 'FUT:GC/FUT:SI');
  assert.equal(top('Brent - WTI'), 'FUT:BZ-FUT:CL');
  assert.equal(top('US:GOLD'), 'US:GOLD', '거래소를 적으면 그 회사다');
  assert.ok(d.search('gold').some((e) => e.id === 'US:GOLD'));
  assert.ok(d.search('김치').some((e) => e.id === 'UPBIT:BTCKRW/BINANCE:BTCUSDT/FX:USDKRW'));
});
test('비교선은 내 봉이 닫힌 뒤의 값을 미리 보여 주지 않는다', () => {
  const t = open(ymd(2026, 12, 22)), // 미국 9시 30분
    me = bars([[t, 1, 1, 1, 1], [t + 3600, 1, 1, 1, 1]]), // prettier-ignore
    // 정각마다 시작하는 코인 1시간봉 30개. 종가에 끝나는 시각을 적어 둔다
    coin = bars(
      Array.from({ length: 30 }, (_, i): R => [t - 1800 + (i - 3) * 3600, 0, 0, 0, t - 1800 + (i - 2) * 3600]),
    ),
    v = follow(me, coin, { me: (i) => me.k[i] + 3600, o: (i) => coin.k[i] + 3600 });
  assert.deepEqual([...v], [t + 1800, t + 5400], '10시 30분에 닫힌 봉은 10시에 끝난 값까지만 안다');
});
test('비교선: 일봉은 같은 날짜끼리 맞추고, 아직 진행 중인 마지막 봉은 지금 값을 쓴다', () => {
  const D = [21, 22, 23].map((d) => ymd(2026, 12, d)),
    day = (cal: typeof us, L: number[]) => {
      const b = bars(L.map((d): R => [cal.segments(d, false)[0].start, d, d, d, d]));
      b.k = [...L];
      return b;
    };
  // 한국의 23일 장은 미국의 22일 장이 끝나고 몇 시간 뒤에 열린다. 22일 봉에 23일 값이 들어가면 안 된다
  assert.deepEqual([...follow(day(us, D), day(calendars.kr, D))], D);
  const t = open(D[1]),
    me = bars([[t, 1, 1, 1, 1]]),
    o = bars([[t - 1800, 1, 1, 1, 5], [t + 1800, 1, 1, 1, 7]]), // prettier-ignore
    ends = { me: () => t + 3600, o: (i: number) => o.k[i] + 3600 };
  assert.equal(follow(me, o, ends)[0], 7);
});
test('비교선: 거래가 오래 끊긴 종목은 선을 잇지 않는다', () => {
  const D = Array.from({ length: 40 }, (_, i) => ymd(2026, 9, 1) + i).filter(us.isOpen),
    mk = (L: number[]) => {
      const b = bars(L.map((d): R => [open(d), 1, 1, 1, 1]));
      b.k = [...L];
      return b;
    },
    v = follow(mk(D), mk(D.slice(0, 3)));
  assert.equal(v[2], 1);
  assert.ok(Number.isNaN(v.at(-1)!));
});
