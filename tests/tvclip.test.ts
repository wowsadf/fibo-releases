import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { applyPlaced, checkSplit, parseClip, placeItem, planImport } from '../shared/tvclip.ts';
import { Placer } from '../shared/tvplace.ts';
import { build, levelsAt, splitFactor, splitNow, type World, type Drawing } from '../shared/drawing.ts';
import { calendars, ymd } from '../shared/calendar.ts';
import { aggregate, emptyBars, parseInterval, type Bars } from '../shared/bars.ts';
import { TimeAxis } from '../shared/timeaxis.ts';
import { parseYahoo } from '../shared/yahoo.ts';
import { canonical } from '../shared/symbols.ts';

const read = (f: string) => fs.readFileSync(new URL(`./fixtures/${f}`, import.meta.url), 'utf8');
const html = read('tv-sample-channel.html');
const us = calendars.us;
const world = (file: string, step: number, id: string): World => {
  const iv = parseInterval(id),
    b: Bars = aggregate(parseYahoo(JSON.parse(read(file)), step, us, false).bars, iv, us, false);
  return { axis: new TimeAxis(b.k, b.t, iv, us, false), bars: b, scale: 'lin', splits: [] };
};
const weekly = world('sample-1d.json', 86400, '1W');
const one = () => parseClip(html).items[0].drawing!;

test('필수: 피보나치 채널은 주봉에 흰 선 7개만 생기고 양쪽으로 연장되며 레벨 숫자가 없다', () => {
  const r = parseClip(html);
  assert.equal(r.items.length, 1);
  assert.equal(r.items[0].problem, undefined);
  const d = r.items[0].drawing!;
  assert.equal(d.symbol, 'US:PLTR');
  const { prims } = build(d, weekly),
    lines = prims.filter((p) => p.k === 'line');
  assert.equal(prims.length, 7, '선 외에 글자나 채움이 없어야 한다');
  assert.deepEqual(
    lines.map((l) => l.level),
    [0, 0.5, 1, 1.5, 2, 2.5, 3],
  );
  for (const l of lines) {
    assert.ok(l.L && l.R);
    assert.equal(l.color, 'rgba(255, 255, 255, 1)');
    assert.equal(l.width, 1);
    assert.equal(l.dash, 0);
  }
});
test('필수: 주봉에서 점 사이의 봉 수와 레벨 가격이 손으로 셈한 값과 같다', () => {
  // 월요일에서 월요일까지. 거래가 하루도 없던 주는 없다
  const week = (y: number, m: number, d: number) => ymd(y, m, d) / 7,
    [x1, x2, x3, at] = [week(2022, 3, 7), week(2025, 4, 14), week(2025, 4, 28), week(2026, 12, 21)],
    slope = (148.5 - 60.25) / (x2 - x1),
    base = 60.25 + slope * (at - x1),
    width = 90.125 - (60.25 + slope * (x3 - x1)),
    { P } = build(one(), weekly);
  assert.deepEqual([P[1].x - P[0].x, P[2].x - P[1].x], [162, 2]);
  const i = weekly.axis.indexOfKey(ymd(2026, 12, 21)),
    got = new Map(levelsAt(one(), weekly, i).map((l) => [l.level, l.price]));
  for (const v of [0, 0.5, 1, 1.5, 2, 2.5, 3])
    assert.ok(Math.abs(got.get(v)! - (base + width * v)) < 1e-9, `레벨 ${v}`);
});
test('필수: 같은 데이터를 두 번 가져와도 하나만 남는다', () => {
  const a = one(),
    store = planImport([a], []).add;
  const again = planImport([one()], store);
  assert.deepEqual([store.length, again.add.length, again.update.length, again.same], [1, 0, 0, 1]);
  const twice = planImport(
    parseClip(html + html).items.map((i) => i.drawing!),
    [],
  ); // 한 번에 두 번 붙여넣은 경우
  assert.equal(twice.add.length, 1);
  const moved: Drawing = { ...a, style: { ...a.style, width: 3 } }; // 여기서 굵기를 바꾼 뒤 다시 붙여넣어도 유지
  assert.equal(planImport([one()], [moved]).update.length, 0);
});
test('TradingView에서 고친 그림을 다시 붙여넣으면 새로 만들지 않고 갱신한다', () => {
  const b = parseClip(html.replace('60.25', '58.5')).items[0].drawing!;
  const p = planImport([b], [one()]);
  assert.deepEqual([p.add.length, p.update.length, p.update[0].points[0].p], [0, 1, 58.5]);
});
test('4시간봉에서도 같은 채널이 봉 번호 기준 직선이다', () => {
  const w = world('sample-60m.json', 3600, '240'),
    { P, prims } = build(one(), w);
  assert.ok(P[0].x < 0);
  const l = prims[0] as Extract<(typeof prims)[0], { k: 'line' }>;
  assert.equal(levelsAt(one(), w, P[1].x)[0].price, 148.5);
  assert.equal(l.a.x, P[0].x);
});
test('NYSE:PLTR로 그린 옛 그림도 같은 종목으로 모인다', () => {
  assert.equal(canonical('NYSE:PLTR'), 'US:PLTR');
  assert.equal(canonical('NYSE:BRK.B'), 'US:BRK.B');
  assert.equal(canonical('KRX:005930'), 'KR:005930');
  assert.equal(canonical('BINANCE:BTCUSDT'), 'BINANCE:BTCUSDT');
  assert.equal(canonical('SP:SPX'), 'IDX:SPX');
  assert.equal(canonical('<script>'), null);
});
test('주식분할이 나면 그 전에 그린 그림의 가격만 나눠진다', () => {
  const d = one(),
    w: World = {
      ...weekly,
      splits: [
        { t: 1700000000, ratio: 5 },
        { t: 1797000000, ratio: 2 },
      ],
    };
  assert.equal(levelsAt(d, w, build(d, w).P[1].x)[0].price, 148.5 / 2);
  assert.equal(d.points[0].p, 60.25);
});
const clip = (sources: unknown[]) =>
  `<span data-tradingview-clip="${JSON.stringify({ sources }).replace(/&/g, '&amp;').replace(/"/g, '&quot;')}">x</span>`;
const src = (
  type: string,
  over: object = {},
  points: unknown[] = [
    { time_t: 1741105800, offset: 0, price: 100, interval: '240' },
    { time_t: 1741969800, offset: 0, price: 120, interval: '240' },
  ],
) => ({
  type: 'drawing',
  source: { type, id: 'q' + type, state: { symbol: 'NASDAQ:PLTR', interval: '240', ...over }, points },
});
test('여러 개를 한꺼번에 가져오고 모르는 종류는 이유와 함께 알려 준다', () => {
  const r = parseClip(
    clip([
      src('LineToolTrendLine'),
      src('LineToolRectangle'),
      src('LineToolSomethingNew'),
      { type: 'study', source: { type: 'Study' } },
    ]),
  );
  assert.deepEqual(
    r.items.map((i) => !!i.drawing),
    [true, true, false, false],
  );
  assert.match(r.items[2].problem!, /지원하지 않는/);
  assert.deepEqual(r.items[0].warnings, [], '추세선은 실제 자료로 확인했다');
  assert.match(r.items[1].warnings.join(), /확인하기 전/);
});
test('미래 점(offset)은 원본 간격의 거래 달력으로 옮긴다', () => {
  const t0 = Date.UTC(2026, 11, 23, 18, 30) / 1000; // 12/23 13:30 ET, 하루의 두 번째 4시간봉
  const d = parseClip(
      clip([
        src('LineToolTrendLine', {}, [
          { time_t: 1741105800, offset: 0, price: 1 },
          { time_t: t0, offset: 3, price: 2, interval: '240' },
        ]),
      ]),
    ).items[0].drawing!,
    k = [Date.UTC(2026, 11, 23, 14, 30) / 1000, t0],
    ax = new TimeAxis(k, k, parseInterval('240'), us, false);
  assert.equal(d.wait!.k, 'check', '봉을 세기 전에는 그리지 않는다');
  const done = applyPlaced(d, new Placer('US:PLTR', [], () => ax).place(placeItem(d)!));
  // 12/24 단축일 1봉, 12/25 휴장, 12/28 2봉 → 세 번째 봉은 12/28 13:30 ET
  assert.equal(done.points[1].t, Date.UTC(2026, 11, 28, 18, 30) / 1000);
  assert.equal(done.wait, undefined);
});
test('적대적인 붙여넣기: 손상, 프로토타입 오염, 스크립트, 이상한 값', () => {
  assert.throws(() => parseClip('<span data-tradingview-clip="{&#34;sources&#34;:[{">'), /다시 복사/);
  assert.equal(parseClip('<b>그냥 글</b>').found, false);
  const bad = [
    src('__proto__'),
    src('constructor'),
    src('LineToolTrendLine', { symbol: '<img src=x onerror=alert(1)>' }),
    src('LineToolTrendLine', {}, [{ time_t: 'x', price: 1 }]),
    src('LineToolTrendLine', {}, [
      { time_t: 1e300, price: 1 },
      { time_t: 1, price: null },
    ]),
    src('LineToolTrendLine', {}, []),
    null,
    5,
    { source: { type: 'LineToolRay' } },
  ];
  for (const i of parseClip(clip(bad)).items) assert.ok(i.problem && !i.drawing, i.tvType);
  const c = parseClip(
    clip([
      src('LineToolTrendLine', {
        linecolor: 'red;background:url(//evil)',
        linewidth: 1e9,
        text: '<script>alert(1)</script>',
      }),
    ]),
  ).items[0].drawing!;
  assert.ok(!c.style.color.includes('evil') && c.style.width === 40);
  assert.equal(c.text, '<script>alert(1)</script>', '글은 글자 그대로 보관하고 화면에는 캔버스 글자로만 그린다');
});

// ── 분할이 여러 번 있었던 종목 (MNST) ──
const MNST_SPLITS = [
  { t: 1478788200, ratio: 3 },
  { t: 1680010200, ratio: 2 },
  { t: 1786455000, ratio: 2 },
];
/** 하루 한 봉, 지금(분할 뒤) 기준 가격 40~41 */
const flatDaily = () => {
  const b = emptyBars();
  for (let t = 1467379800; t < 1798000000; t += 86400)
    for (const [k, v] of Object.entries({ k: t, t, o: 40, h: 41, l: 40, c: 41, v: 1e7 })) b[k as 't'].push(v);
  return b;
};
const drawn = (price: number, adj?: number, at = [1767364200, 1778247000]) => {
  const h = clip([
    src(
      'LineToolTrendLine',
      { symbol: 'NASDAQ:MNST', interval: '1D', ...(adj ? { adjustedToSplitTime: adj } : {}) },
      at.map((time_t, i) => ({ time_t, offset: 0, price: price * (1 + i / 100), interval: '1D' })),
    ),
  ]);
  return parseClip(h, 1798500000).items[0].drawing!;
};
const shown = (d: Drawing) => d.points[0].p * splitFactor(d.splitAt, MNST_SPLITS);
test('분할 기준: 적힌 시각과 가격이 맞으면 그대로, 어긋나면 실제 봉에 닿는 기준으로 바로잡는다', () => {
  const day = flatDaily(),
    fix = (d: Drawing) => checkSplit(d, MNST_SPLITS, day);
  // 분할 전에 그렸고 가격도 분할 전 값: 저장된 대로 한 번만 나눈다
  const a = drawn(80, 1780000000);
  assert.equal(fix(a), a);
  assert.equal(shown(a), 40);
  // 분할 전에 그렸지만 복사한 가격은 이미 분할 뒤의 값: 두 번 나누지 않는다
  const b = drawn(40, 1780000000);
  assert.equal(shown(b), 20);
  assert.equal(shown(fix(b)), 40);
  assert.equal(fix(b).origin!.split, true);
  // 시각이 적혀 있지 않은 옛 그림: 분할 두 번을 거슬러 간다
  assert.equal(shown(fix(drawn(160))), 40);
  assert.equal(shown(fix(drawn(480))), 40);
  assert.equal(shown(fix(drawn(40))), 40);
  // 봉에서 떨어진 곳에 그린 선은 어느 쪽인지 알 수 없으므로 건드리지 않는다
  const c = drawn(60, 1780000000);
  assert.equal(fix(c), c);
  // 여기서 가격을 고친 그림도 건드리지 않는다
  const e = { ...b, points: b.points.map((p) => ({ ...p, p: p.p + 1 })) };
  assert.equal(fix(e), e);
});
test('TradingView의 여러 종목 표기가 모두 같은 종목으로 모인다', () => {
  for (const s of [
    'NASDAQ:MNST',
    'BATS:MNST',
    'NASDAQ_DLY:MNST',
    'BOATS:MNST',
    'CBOE:MNST',
    '={"symbol":"NASDAQ:MNST","adjustment":"splits","session":"extended"}',
    '={"adjustment":"dividends","backadjustment":"default","currency-id":"USD","session":"extended","symbol":"NASDAQ:MNST"}',
  ])
    assert.equal(canonical(s), 'US:MNST', s);
  assert.equal(canonical('CBOE:VIX'), 'IDX:VIX');
  for (const s of ['={', '={"symbol":1}', '={"symbol":"={\\"symbol\\":1}"}']) assert.equal(canonical(s), null, s);
  const d = parseClip(
    clip([
      src('LineToolTrendLine', {
        symbol: '={"adjustment":"dividends","currency-id":"USD","session":"extended","symbol":"NASDAQ:MNST"}',
      }),
    ]),
  ).items[0].drawing!;
  assert.equal(d.symbol, 'US:MNST');
});
test('분할 당일 장 시작 전에 그린 그림은 이미 바뀐 가격이므로 다시 나누지 않는다', () => {
  const open = 1786455000,
    S = [{ t: open, ratio: 2 }];
  assert.equal(splitFactor(splitNow(S, open - 3600), S), 1);
  assert.equal(splitFactor(splitNow([], open - 3600), S), 0.5);
  assert.equal(splitNow([], 5), 5);
  assert.equal(splitNow([{ t: open + 90 * 86400, ratio: 2 }], open), open); // 먼 앞날의 분할은 아직이다
});
