/**
 * TradingView에서 복사한 것과 같은 모양의 자료(지어낸 그림 10개, reference/make_clips.mjs)와
 * Binance에 실제로 있는 1시간봉의 시각으로 가져오기를 검증한다
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { applyPlaced, isDue, isMoved, parseClip, placeItem, planImport, readClips, seenIn } from '../shared/tvclip.ts';
import { Placer, RULE, byBars, scaleOf, type Axes, type Placed } from '../shared/tvplace.ts';
import { build, indexOfPoint, levelsAt, shiftPoint, type Drawing, type World } from '../shared/drawing.ts';
import { calendars, tvCalendar, ymd } from '../shared/calendar.ts';
import { aggregate, emptyBars, keyOf, parseInterval, type Bars } from '../shared/bars.ts';
import { TimeAxis } from '../shared/timeaxis.ts';
import { parseYahoo } from '../shared/yahoo.ts';
import { fillSupplierGaps, steady } from '../server/place.ts';

const read = (f: string) => fs.readFileSync(new URL(`./fixtures/${f}`, import.meta.url), 'utf8');
const html = read('tv-sample-10-drawings.html'),
  BTC = 'BINANCE:BTCUSDT',
  cal = calendars['247'],
  utc = (s: string) => Date.parse(s + 'Z') / 1000,
  iso = (t: number) => new Date(t * 1000).toISOString().slice(0, 16);
/** Binance에 실제로 있는 1시간봉의 시각 (점검으로 빠진 봉은 없다) */
const H1: number[] = JSON.parse(read('binance-btcusdt-1h-times.json')).runs.flatMap(([a, n]: [number, number]) =>
  Array.from({ length: n }, (_, i) => a + i * 3600),
);
const daily: Bars = emptyBars();
// 일봉의 값은 이 시험에 쓰이지 않는다. 코인은 쉬는 날이 없다
for (let t = utc('2017-08-17T00:00'); t <= utc('2026-12-24T00:00'); t += 86400)
  for (const [k, x] of Object.entries({ k: t, t, o: 100, h: 110, l: 90, c: 105, v: 1 })) daily[k as keyof Bars].push(x);
const days = daily.t.map((t) => cal.dayOf(t));

const axisOf = (times: number[], id: string) => {
  const iv = parseInterval(id),
    k = [...new Set(times.map((t) => keyOf(t, iv, cal, false)))];
  return new TimeAxis(k, iv.kind === 'min' ? k : k.map((d) => d * 86400), iv, cal, false, days);
};
const from = (times: number[]): Axes => {
  const m = new Map<string, TimeAxis>();
  return (iv) => m.get(iv) ?? (m.set(iv, axisOf(times, iv)), m.get(iv)!);
};
const weekly = (): World => {
  const iv = parseInterval('1W'),
    b = aggregate(daily, iv, cal, false);
  return { axis: new TimeAxis(b.k, b.t, iv, cal, false, days), bars: b, scale: 'lin', splits: [] };
};
/** 붙여넣기부터 자리 찾기까지, 앱이 하는 순서 그대로 */
function bring(axes = from(H1), geometry = true, h = html) {
  const r = parseClip(h),
    D = r.items.map((i) => i.drawing!),
    P = new Placer(BTC, geometry ? seenIn(r.clips[0].sources, BTC) : [], axes, days),
    got = new Map<string, Placed>();
  const out = D.map((d) => {
    const it = placeItem(d);
    if (!it) return d;
    const p = P.place(geometry ? it : { id: it.id, points: it.points });
    got.set(d.origin!.id, p);
    return applyPlaced(d, p);
  });
  return { r, D: out, got, of: (id: string) => out.find((d) => d.origin!.id === id)! };
}

test('필수: 피보나치 채널 2개와 추세선 8개가 모두 들어온다', () => {
  const { r, D } = bring();
  assert.equal(r.items.length, 10);
  assert.deepEqual(
    r.items.filter((i) => i.problem),
    [],
  );
  assert.equal(D.filter((d) => d.type === 'fibChannel').length, 2);
  assert.equal(D.filter((d) => d.type === 'trend').length, 8);
  assert.ok(D.every((d) => d.symbol === BTC && !d.wait && d.origin!.verified));
});
test('필수: 두 번 가져와도 10개다', () => {
  const store = planImport(bring().D, []).add;
  assert.equal(store.length, 10);
  const again = planImport(
    parseClip(html).items.map((i) => i.drawing!),
    store,
  );
  assert.deepEqual([again.add.length, again.update.length, again.refresh.length, again.same], [0, 0, 0, 10]);
  const both = planImport(
    parseClip(html + html).items.map((i) => i.drawing!),
    [],
  );
  assert.equal(both.add.length, 10);
});
test('필수: 6만 봉 앞의 점까지 세 점이 서로 다른 시점에 놓이고, 화면에 있던 주를 지킨다', () => {
  const { of, got } = bring(),
    t = of('smpA01').points.map((p) => p.t);
  assert.equal(new Set(t).size, 3);
  // 2026-03-10 09:00에서 60,000 / 35,000 / 12,000시간 앞
  assert.deepEqual(t.map(iso), ['2019-05-06T09:00', '2022-03-13T01:00', '2024-10-26T09:00']);
  // 있는 봉만 세면 거래소 점검으로 빠진 봉만큼 앞으로 밀려 한 주 앞의 봉이 된다
  const bars = got.get('smpA01')!.bars!,
    w = parseInterval('1W');
  assert.equal(iso(bars[0]).slice(0, 10), '2019-05-04');
  assert.notEqual(keyOf(bars[0], w, cal, false), keyOf(t[0], w, cal, false));
  assert.equal(of('smpA01').points[0].p, 3950.5);
});
test('복사 당시 TradingView 화면을 재현한다: 22개 점의 가로·세로 위치가 모두 한 직선 눈금에 맞는다', () => {
  const { D } = bring(),
    w = weekly(),
    raw = readClips(html)[0] as any,
    A: [number, number][] = [],
    B: [number, number][] = [];
  D.forEach((d, i) =>
    build(d, w).P.forEach((p, j) => {
      A.push([p.x, raw.sources[i].geometry[j].x]);
      B.push([p.y, raw.sources[i].geometry[j].y]);
    }),
  );
  assert.equal(A.length, 22);
  for (const [name, L] of [
    ['가로', A],
    ['세로', B],
  ] as const) {
    const lo = L.reduce((a, b) => (b[0] < a[0] ? b : a)),
      hi = L.reduce((a, b) => (b[0] > a[0] ? b : a)),
      k = (hi[1] - lo[1]) / (hi[0] - lo[0]),
      err = Math.max(...L.map(([x, y]) => Math.abs(lo[1] + k * (x - lo[0]) - y)));
    console.log(`  ${name} 최대 어긋남: 화면 크기의 ${err.toExponential(2)}배`);
    assert.ok(err < 1e-9, `${name} ${err}`);
  }
});
test('봉 세기: 음수와 양수 offset이 실제 봉 배열에서 바로 센 값과 같다', () => {
  const ax = axisOf(H1, '60'),
    t0 = utc('2026-03-10T09:00'),
    i = H1.indexOf(t0);
  assert.ok(i > 60000);
  for (const n of [-60000, -35000, -12000, -1, 1, 500])
    assert.deepEqual(byBars({ t: t0, n, iv: '60' }, ax), { t: H1[i + n] });
  // 빠진 봉을 건너뛰므로 시간으로 뺀 값과 다르다
  assert.ok((t0 - 60000 * 3600 - H1[i - 60000]) / 3600 > 40);
  // 2시간봉 31개 뒤
  assert.equal(iso(bring().of('smpJ10').points[1].t), '2026-10-26T22:00');
});
test('화면 위치가 없는 원본이면 실제 봉을 센 값을 그대로 쓴다', () => {
  const { got } = bring(from(H1), false),
    p = got.get('smpA01')!,
    i = H1.indexOf(utc('2026-03-10T09:00'));
  assert.equal(p.how, 'bars');
  assert.deepEqual(p.t, [H1[i - 60000], H1[i - 35000], H1[i - 12000]]);
});
test('두 방법이 모두 화면과 어긋나면 화면이 가리키는 봉 안에 놓는다', () => {
  const r = parseClip(html),
    it = placeItem(r.items[0].drawing!)!,
    known = seenIn(r.clips[0].sources, BTC),
    g = known.filter((k) => k.t === utc('2018-12-10T00:00') || k.t === utc('2020-03-09T00:00')), // 65주 떨어진 두 점
    wk = Math.abs(g[1].x - g[0].x) / 65,
    P = new Placer(BTC, known, from(H1), days),
    p = P.place({ ...it, x: it.x!.map((x, i) => x + (i ? 0 : 3 * wk)) }); // 첫 점이 3주 뒤에 있었다고 치면
  assert.equal(p.how, 'view');
  assert.equal(iso(p.t[0]), '2019-05-27T00:00');
});
test('과거 봉이 모자라면 버리거나 비틀지 않고, 보관한 채 무엇이 모자라는지 알려 준다', () => {
  const late = H1.filter((t) => t >= utc('2024-09-14T00:00')),
    { of } = bring(from(late), false),
    d = of('smpA01');
  assert.equal(d.wait!.k, 'short');
  assert.equal(d.wait!.iv, '60');
  assert.equal(iso(d.wait!.since!), '2024-09-14T00:00');
  assert.equal(d.wait!.need, 60000 - late.indexOf(utc('2026-03-10T09:00')));
  assert.ok(!d.points.some((p) => p.a), '정하지 못한 점은 자리를 주장하지 않는다');
  assert.equal((d.origin!.raw as any).source.points[0].offset, -60000);
  // 봉이 채워지면 보관한 원본에서 그대로 자리를 찾는다
  const again = applyPlaced(d, new Placer(BTC, [], from(H1), days).place(placeItem(d)!));
  assert.equal(again.wait, undefined);
  assert.equal(iso(again.points[2].t), '2024-10-26T09:00');
});
test('과거 봉이 모자라도 달력으로 센 자리가 화면 위치와 맞으면 그리고, 모자란 사실은 남긴다', () => {
  const late = H1.filter((t) => t >= utc('2024-09-14T00:00')),
    d = bring(from(late)).of('smpA01');
  assert.equal(d.wait, undefined);
  assert.equal(d.origin!.how, 'calendar');
  assert.equal(d.origin!.lack!.k, 'short');
  assert.equal(iso(d.points[0].t), '2019-05-06T09:00');
});
test('60분봉 차트에서는 원본의 봉 수가 그대로 유지된다', () => {
  const late = H1.filter((t) => t >= utc('2024-09-14T00:00')),
    ax = axisOf(late, '60'),
    w: World = { axis: ax, bars: emptyBars(), scale: 'lin', splits: [] };
  for (const g of [true, false]) {
    const { P } = build(bring(from(H1), g).of('smpA01'), w),
      i = ax.indexOf(utc('2026-03-10T09:00'));
    assert.deepEqual(
      P.map((p) => p.x - i),
      [-60000, -35000, -12000],
    );
  }
});
test('색과 모양: rgba와 #hex, 레벨마다 다른 색, 채움의 투명도', () => {
  const { of } = bring(),
    white = of('smpA01'),
    many = of('smpD04'),
    line = of('smpB02');
  const on = (d: Drawing) => d.levels!.filter((l) => l.on).map((l) => [l.v, l.color]);
  assert.deepEqual(
    on(white),
    [0, 0.5, 1, 1.5, 2, 2.5, 3].map((v) => [v, 'rgba(255, 255, 255, 1)']),
  );
  assert.equal(white.style.fillOn, false);
  assert.deepEqual(on(many), [
    [0, '#808080'],
    [0.5, '#F23645'],
    [1, '#FF9800'],
    [1.5, '#4caf50'],
    [2, '#089981'],
    [2.5, '#00bcd4'],
    [3, '#808080'],
  ]);
  const { prims } = build(many, weekly());
  assert.equal(prims.filter((p) => p.k === 'line').length, 7);
  assert.ok(prims.every((p) => p.k !== 'line' || (p.width === 2 && p.L && p.R)));
  const bands = prims.filter((p) => p.k === 'band');
  assert.equal(bands.length, 6);
  assert.match(bands[0].fill, /rgba\(242, 54, 69, 0\.2/);
  assert.equal(prims.filter((p) => p.k === 'text').length, 0);
  assert.ok(white.locked && many.locked && !line.locked);
  assert.deepEqual(
    [line.style.color, line.style.width, line.style.dash, line.style.extL, line.style.extR, line.style.arrowR],
    ['#2962FF', 1, 0, true, true, false],
  );
});
test('선형이 기본이고 로그로 바꿔도 점은 제자리에 있다', () => {
  assert.deepEqual(parseClip(html).scale, { [BTC]: 'lin' });
  assert.equal(scaleOf([1, 10, 1000].map((p) => ({ p, y: Math.log10(p) }))), 'log');
  assert.equal(
    scaleOf([
      { p: 1, y: 0 },
      { p: 2, y: 1 },
    ]),
    null,
  );
  const d = bring().of('smpE05'),
    w = weekly(),
    [a, b] = build(d, w).P.map((p) => p.x),
    at = (scale: 'lin' | 'log', i: number) => levelsAt(d, { ...w, scale }, i)[0].price;
  for (const s of ['lin', 'log'] as const) {
    assert.ok(Math.abs(at(s, a) - d.points[0].p) < 1e-6);
    assert.ok(Math.abs(at(s, b) - d.points[1].p) < 1e-6);
  }
  const m = (a + b) / 2;
  assert.ok(Math.abs(at('lin', m) - (d.points[0].p + d.points[1].p) / 2) < 1e-6);
  assert.ok(Math.abs(at('log', m) - Math.sqrt(d.points[0].p * d.points[1].p)) < 1e-6);
});
test('원본 JSON을 그림마다 빠짐없이 보관하고, 지원하지 않는 그림도 묶음에 남는다', () => {
  const { D, r } = bring(),
    raw = readClips(html)[0] as any;
  D.forEach((d, i) => assert.deepEqual(d.origin!.raw, raw.sources[i]));
  assert.deepEqual(r.clips[0].sources, raw.sources);
  assert.ok(D.every((d) => d.origin!.clip === r.clips[0].id));
  const odd = parseClip(html.replaceAll('LineToolTrendLine', 'LineToolSomethingNew'));
  assert.equal(odd.items.filter((i) => i.problem).length, 8);
  assert.equal(odd.clips[0].sources.length, 10);
});
test('예전 해석으로 저장된 그림은 다시 계산하고, 사용자가 옮긴 그림은 건드리지 않는다', () => {
  const now = bring().of('smpJ10'),
    src = (now.origin!.raw as any).source;
  // 예전 저장 모양: 원본에 화면 위치가 없고 규칙 번호도 없다. 큰 음수 offset은 아예 못 들어왔다
  const old: Drawing = {
    ...now,
    style: { ...now.style, width: 3 },
    points: [
      { t: src.points[0].time_t, p: src.points[0].price },
      { t: src.points[1].time_t + 31 * 7200, p: src.points[1].price },
    ],
    origin: { src: 'tv', id: now.origin!.id, symbol: BTC, hash: now.origin!.hash, verified: false, raw: src },
  };
  assert.ok(isDue(old) && !isMoved(old));
  const P = new Placer(BTC, [], from(H1), days),
    fixed = applyPlaced(old, P.place(placeItem(old)!));
  assert.ok(!isDue(fixed) && fixed.origin!.rule === RULE);
  assert.deepEqual(fixed.points[1].a, { t: utc('2026-10-24T08:00'), n: 31, iv: '120' });
  assert.equal(fixed.style.width, 3, '고친 모양은 그대로');
  const user: Drawing = { ...old, points: [old.points[0], { ...old.points[1], t: old.points[1].t + 7200 }] };
  assert.ok(isMoved(user));
  const kept = applyPlaced(user, P.place(placeItem(user)!));
  assert.deepEqual(kept.points, user.points);
  assert.ok(!isDue(kept) && isMoved(kept), '다음에 규칙이 또 바뀌어도 사용자가 옮긴 것으로 안다');
  // 같은 원본을 다시 붙여넣으면 화면 위치까지 든 원본으로 바꿔 둔다
  const again = planImport([parseClip(html).items[9].drawing!], [fixed]);
  assert.deepEqual([again.add.length, again.update.length, again.same, again.refresh.length], [0, 0, 1, 1]);
  assert.equal(again.refresh[0].style.width, 3);
  assert.ok((again.refresh[0].origin!.raw as any).geometry);
});
test('점을 옮기면 원래 봉 수 표기를 버리고, 가격만 옮기면 지킨다', () => {
  const d = bring().of('smpA01'),
    ax = axisOf(H1, '60');
  const p = d.points[0],
    q = shiftPoint(ax, p, 5);
  assert.equal(q.a, undefined);
  assert.equal(ax.indexOf(q.t), indexOfPoint(ax, p) + 5);
  assert.deepEqual(shiftPoint(ax, p, 0), p);
});

// ── 장이 열리고 닫히는 주식 ──
const us = calendars.us,
  h1 = parseYahoo(JSON.parse(read('sample-60m.json')), 3600, us, false).bars,
  d1 = parseYahoo(JSON.parse(read('sample-1d.json')), 86400, us, false).bars,
  usDays = d1.t.map((t) => us.dayOf(t)),
  usAxis = (id: string) => {
    const iv = parseInterval(id),
      b = aggregate(iv.kind === 'min' ? h1 : d1, iv, us, false);
    return new TimeAxis(b.k, b.t, iv, us, false, usDays);
  };
test('주식: 4시간봉 음수 offset은 휴장일과 밤을 건너뛰어 실제 봉으로 센다', () => {
  const ax = usAxis('240'),
    i = ax.last - 10,
    P = new Placer('US:PLTR', [], (iv) => (iv === '240' ? ax : null), usDays);
  for (const n of [-1, -7, -300]) {
    const r = P.place({ id: 'x', points: [{ t: ax.t[i], n, iv: '240' }] });
    assert.deepEqual([r.how, r.t[0], r.wait], ['bars', ax.t[i + n], undefined]);
  }
  const far = P.place({ id: 'x', points: [{ t: ax.t[5], n: -20, iv: '240' }] });
  assert.deepEqual([far.wait!.k, far.wait!.need], ['short', 15]);
});
test('주식: 상장 뒤 일봉이 모두 있으므로 일봉·주봉의 음수 offset은 항상 실제로 센다', () => {
  for (const id of ['1D', '1W']) {
    const ax = usAxis(id),
      P = new Placer('US:PLTR', [], () => ax, usDays),
      r = P.place({ id: 'x', points: [{ t: ax.t[ax.last], n: -ax.last, iv: id }] });
    assert.deepEqual([r.how, r.t[0], r.wait], ['bars', ax.t[0], undefined]);
  }
});
test('모르는 봉 간격과 시세가 없는 거래소도 버리지 않는다', () => {
  const P = new Placer('US:PLTR', [], () => null, usDays);
  assert.equal(P.place({ id: 'x', points: [{ t: 1741105800, n: -3, iv: '10S' }] }).wait!.k, 'interval');
  assert.equal(P.place({ id: 'x', points: [{ t: 1741105800, n: -3, iv: '60' }] }).wait!.k, 'source');
  assert.equal(P.place({ id: 'x', points: [{ t: 1741105800, n: 0, iv: '10S' }] }).wait, undefined);
});

test('공급원이 빠뜨린 봉은 채워 센다: 삼성전자 1시간봉의 15시 봉', () => {
  const kr = calendars.kr,
    D: number[] = JSON.parse(read('kr-trading-days.json')).slice(-300),
    full = D.flatMap((d) => {
      const [g] = kr.segments(d, false);
      return Array.from({ length: Math.ceil((g.end - g.start) / 3600) }, (_, i) => g.start + i * 3600);
    }),
    late = (t: number) => new Date((t + 32400) * 1000).toISOString().slice(11, 13) >= '15',
    yahoo = full.filter((t) => !late(t) || kr.dayOf(t) === D.at(-1));
  assert.ok(full.length - yahoo.length > 290);
  // 가진 자료의 첫날은 중간부터 시작했을 수 있어 채우지 않는다
  const rest = (a: number[]) => a.filter((t) => kr.dayOf(t) > D[0]);
  assert.deepEqual(rest(fillSupplierGaps(yahoo, 3600, 'KR:005930', D)), rest(full));
});
test('거래가 뜸해 원래 빈 봉이 많은 종목은 채우지 않고, 활발한 종목의 빈 봉 하나는 채운다', () => {
  const T = h1.t.filter((t) => {
      const [g] = us.segments(us.dayOf(t), false);
      return t >= g.start && t < g.end;
    }),
    thin = T.filter((_, i) => i % 5);
  assert.ok(fillSupplierGaps(thin, 3600, 'US:PLTR', usDays).length < thin.length * 1.01);
  const hole = T.filter((_, i) => i !== 1000);
  assert.ok(fillSupplierGaps(hole, 3600, 'US:PLTR', usDays).includes(T[1000]));
});

test('미국 주식: 봉이 달력과 같다고 확인되면 모자란 과거도 그리고, 아니면 기다린다', () => {
  const ax = usAxis('240'),
    item = { id: 'x', points: [{ t: ax.t[5], n: -20, iv: '240' }] },
    r = new Placer(
      'US:PLTR',
      [],
      () => ax,
      usDays,
      () => 1500,
    ).place(item);
  assert.deepEqual([r.wait, r.sure, r.lack!.need, r.how], [undefined, 1500, 15, 'calendar']);
  assert.equal(
    new Placer(
      'US:PLTR',
      [],
      () => ax,
      usDays,
      () => 0,
    ).place(item).wait!.k,
    'short',
  );

  const T = h1.t,
    since = T[0] - 60 * 86400;
  assert.ok(steady(T, 3600, 'US:PLTR', d1, since) > 500);
  assert.equal(
    steady(
      T.filter((_, i) => i % 50),
      3600,
      'US:PLTR',
      d1,
      since,
    ),
    0,
    '빈 봉이 있는 종목',
  );
  const thin = { ...d1, v: d1.v.map(() => 10) };
  assert.equal(steady(T, 3600, 'US:PLTR', thin, since), 0, '거래가 뜸하던 때');
  assert.equal(steady(T, 3600, 'US:PLTR', d1, d1.t[0] - 90 * 86400), 0, '상장하기 전');
  assert.equal(steady(T, 3600, 'HKEX:700', d1, since), 0, '확인하지 못한 시장');
});

// ── 한국·일본: TradingView가 봉을 자르는 규칙 ──
const clockOf = (t: number) => new Date((t + 32400) * 1000).toISOString().slice(11, 16),
  slotsOf = (id: 'kr' | 'jp', day: number, iv: string) => {
    const cal = tvCalendar(id),
      I = parseInterval(iv),
      t0 = cal.segments(day, false)[0].start,
      ax = new TimeAxis([t0], [t0], I, cal, false),
      out = [t0];
    for (let i = 1; cal.dayOf(ax.timeAt(i)) === day; i++) out.push(ax.timeAt(i));
    return out.map(clockOf);
  };
test('한국·일본의 하루 봉 수가 실제로 받은 봉 수와 같다', () => {
  const kr = ymd(2026, 12, 22),
    jp = ymd(2026, 12, 22);
  // 1분봉: 2026년 12월에 네이버와 Yahoo에서 받은 하루의 봉 수
  assert.equal(slotsOf('kr', kr, '1').length, 381);
  assert.equal(slotsOf('jp', jp, '1').length, 326);
  assert.deepEqual(slotsOf('kr', kr, '1').slice(-3), ['15:18', '15:19', '15:29']);
  assert.deepEqual(slotsOf('kr', kr, '5').slice(-2), ['15:15', '15:25']);
  assert.deepEqual(slotsOf('kr', kr, '60'), ['09:00', '10:00', '11:00', '12:00', '13:00', '14:00', '15:00']);
  // 점심 뒤에는 봉을 새로 센다
  assert.deepEqual(slotsOf('jp', jp, '60'), ['09:00', '10:00', '11:00', '12:30', '13:30', '14:30']);
  assert.deepEqual(slotsOf('jp', jp, '240'), ['09:00', '12:30']);
  // 장이 30분 짧던 때
  assert.equal(slotsOf('kr', ymd(2016, 7, 29), '60').at(-1), '14:00');
  assert.equal(slotsOf('kr', ymd(2016, 8, 1), '60').at(-1), '15:00');
  assert.equal(slotsOf('jp', ymd(2024, 11, 1), '5').at(-1), '14:55');
  assert.equal(slotsOf('jp', ymd(2024, 11, 5), '5').at(-1), '15:25');
  // 수능일은 10시부터 16시 30분까지, 새해 첫날은 10시부터
  assert.deepEqual([slotsOf('kr', ymd(2026, 11, 19), '60')[0], slotsOf('kr', ymd(2026, 11, 19), '60').at(-1)], ['10:00', '16:00']); // prettier-ignore
  assert.equal(slotsOf('kr', ymd(2026, 1, 2), '60').length, 6);
});
test('한국·일본: 믿을 수 있으면 공급원의 봉이 있어도 규칙대로 세고, 규칙과 다른 자리의 점이 있으면 세지 않는다', () => {
  const at = (h: number, m: number, d = ymd(2026, 12, 22)) => d * 86400 + (h - 9) * 3600 + m * 60,
    P = (sure: number) => new Placer('TSE:7203', [], () => null, undefined, () => sure),
    item = (t: number, n: number) => ({ id: 'x', points: [{ t, n, iv: '60' }, { t, n: 0, iv: '60' }] }); // prettier-ignore
  const r = P(900).place(item(at(12, 30), -6));
  assert.deepEqual([r.wait, r.lack, r.sure, r.t[0]], [undefined, undefined, 900, at(12, 30, ymd(2026, 12, 21))]);
  assert.ok(P(0).place(item(at(12, 30), -6)).wait);
  assert.ok(P(900).place(item(at(13, 0), -6)).wait, '정각에 여는 봉이면 규칙이 다르다');
});
