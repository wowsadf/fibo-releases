/** 자동 패턴, 매물대, 상위 봉 지표 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { aggregate, emptyBars, parseInterval, type Bars } from '../shared/bars.ts';
import { calendars, ymd } from '../shared/calendar.ts';
import { closedBefore, spread } from '../shared/higher.ts';
import { INDICATORS, canTf, compute } from '../shared/indicators.ts';
import { candles, pivots, record, shapes } from '../shared/patterns.ts';
import { volumeProfile } from '../shared/profile.ts';
import * as T from '../shared/ta.ts';
import { TimeAxis, barEnd } from '../shared/timeaxis.ts';

type R = [o: number, h: number, l: number, c: number, v?: number];
const make = (L: R[], t0 = 0, step = 86400): Bars => {
  const b = emptyBars();
  L.forEach(([o, h, l, c, v = 1], i) => {
    b.k.push(t0 + i * step);
    b.t.push(t0 + i * step);
    b.o.push(o);
    b.h.push(h);
    b.l.push(l);
    b.c.push(c);
    b.v.push(v);
  });
  return b;
};
/** 꼭짓점을 잇는 길을 따라가는 봉. 한 봉의 폭은 1 */
const path = (...P: [number, number][]) => {
  const L: R[] = [];
  let was = P[0][1];
  for (let k = 1; k < P.length; k++)
    for (let i = P[k - 1][0] + (k > 1 ? 1 : 0); i <= P[k][0]; i++) {
      const p = P[k - 1][1] + ((P[k][1] - P[k - 1][1]) * (i - P[k - 1][0])) / (P[k][0] - P[k - 1][0]);
      L.push([was, Math.max(was, p) + 0.2, Math.min(was, p) - 0.2, p]);
      was = p;
    }
  return make(L);
};

test('꼭짓점: 고점과 저점이 번갈아 나오고, 좌우 k봉이 지나야 생긴다', () => {
  const b = path([0, 100], [20, 120], [40, 105], [60, 130], [70, 122]),
    P = pivots(b, 5);
  assert.deepEqual(
    P.map((p) => [p.i, p.d]),
    [
      [20, 1],
      [40, -1],
      [60, 1],
    ].map(([i, d]) => [P.find((p) => Math.abs(p.i - i) <= 1)!.i, d]),
  );
  // 마지막 고점은 5봉이 지나기 전에는 알 수 없다
  const cut = Object.fromEntries(Object.entries(b).map(([k, v]) => [k, v.slice(0, 64)])) as unknown as Bars;
  assert.equal(pivots(cut, 5).length, 2);
});
test('이중 천장: 목선을 깬 봉, 목표가, 목표에 닿은 봉', () => {
  const b = path([0, 106], [10, 100], [40, 130], [55, 118], [70, 130], [105, 95]),
    [s] = shapes(b, 5);
  assert.equal(s.name, '이중 천장');
  assert.equal(s.dir, -1);
  const neck = b.l[55],
    top = b.h[40];
  assert.ok(b.c[s.out!] < neck && b.c[s.out! - 1] >= neck, '종가가 목선 아래로 처음 내려간 봉');
  assert.ok(Math.abs(s.target! - (neck - (top - neck))) < 0.5, `목표 ${s.target}`);
  assert.equal(s.fate, 'hit');
  assert.ok(b.l[s.end!] <= s.target! && b.l[s.end! - 1] > s.target!);
});
test('이중 바닥이 목선을 넘은 뒤 되돌아오면 실패로 적는다', () => {
  const b = path([0, 124], [10, 130], [40, 100], [55, 112], [70, 100], [86, 115], [120, 90]),
    s = shapes(b, 5).find((x) => x.name === '이중 바닥')!;
  assert.equal(s.dir, 1);
  assert.equal(s.fate, 'miss');
  assert.deepEqual(record([s]), { hit: 0, all: 1 });
});
test('삼각형과 채널의 이름, 아직 벗어나지 않은 것은 만드는 중', () => {
  const tri = path([0, 90], [15, 120], [30, 100], [45, 120], [60, 107], [75, 120], [82, 116]),
    a = shapes(tri, 5).at(-1)!;
  assert.equal(a.name, '상승 삼각형');
  assert.equal(a.fate, 'open');
  assert.equal(a.target, undefined);
  const ch = path([0, 95], [15, 112], [30, 104], [45, 122], [60, 114], [75, 132], [90, 124], [98, 128]),
    c = shapes(ch, 5).at(-1)!;
  assert.equal(c.name, '상승 채널');
});
test('머리어깨', () => {
  const b = path([0, 96], [10, 90], [35, 115], [48, 105], [65, 130], [82, 105], [95, 115], [125, 80]),
    s = shapes(b, 5).find((x) => x.name === '머리어깨')!;
  assert.ok(s);
  assert.equal(s.dir, -1);
  assert.ok(Math.abs(s.target! - 80) < 2, `목 105, 높이 25이므로 목표는 80 부근 (${s.target})`);
});
test('패턴은 뒤에 올 봉을 보고 바뀌지 않는다: 벗어난 자리는 잘라 보아도 같다', () => {
  let x = 100,
    seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647 - 0.5) * 2,
    L: R[] = [];
  for (let i = 0; i < 1500; i++) {
    const o = x,
      c = (x *= 1 + rnd() * 0.02);
    L.push([o, Math.max(o, c) * (1 + Math.abs(rnd()) * 0.006), Math.min(o, c) * (1 - Math.abs(rnd()) * 0.006), c]);
  }
  const b = make(L),
    all = shapes(b, 5).filter((s) => s.out !== undefined);
  assert.ok(all.length > 5);
  let same = 0;
  for (const s of all) {
    const n = Math.max(s.out!, s.to + 5) + 1,
      cut = Object.fromEntries(Object.entries(b).map(([k, v]) => [k, v.slice(0, n)])) as unknown as Bars,
      hit = shapes(cut, 5).find((q) => q.from === s.from && q.to === s.to && q.name === s.name);
    if (hit) {
      assert.equal(hit.out, s.out);
      assert.equal(hit.target, s.target);
      same++;
    }
  }
  assert.ok(same / all.length > 0.8, `그때에도 같은 모양이 보여야 한다 (${same}/${all.length})`);
});
test('캔들 패턴: 앞의 흐름까지 맞아야 표시한다', () => {
  const down = (n: number, p = 200): R[] =>
      Array.from({ length: n }, (_, i) => [p - i, p - i + 0.3, p - i - 1.3, p - i - 1]),
    up = (n: number, p = 100): R[] => Array.from({ length: n }, (_, i) => [p + i, p + i + 1.3, p + i - 0.3, p + i + 1]),
    name = (L: R[]) => {
      const b = make(L),
        m = candles(b, true).filter((x) => x.i === L.length - 1);
      return m.map((x) => [x.name, x.dir]);
    };
  assert.deepEqual(name([...down(40), [160, 160.6, 156, 160.5]]), [['망치형', 1]]);
  assert.deepEqual(name([...up(40), [140, 140.6, 136, 140.5]]), [['교수형', -1]]);
  assert.deepEqual(
    name([...down(40), [160.5, 163, 160.3, 162.5]]),
    [['상승 장악형', 1]].slice(1),
    '앞 봉을 덮지 않으면 아니다',
  );
  assert.deepEqual(name([...down(40), [159.9, 163, 159.5, 162.5]]), [['상승 장악형', 1]]);
  assert.deepEqual(name([...up(40), [140.1, 140.4, 136.8, 137]]), [['하락 장악형', -1]]);
  assert.deepEqual(name([...up(40), [140, 141.5, 138.5, 140]]), [['도지', 0]]);
});
test('매물대: 거래량이 빠짐없이 나뉘고, 가장 많은 칸과 70% 구간이 맞다', () => {
  const b = make([
      [10, 20, 10, 15, 100],
      [15, 20, 15, 16, 500],
      [16, 30, 10, 12, 40],
    ]),
    f = volumeProfile(b, 0, 2, 20)!;
  const sum = [...f.up, ...f.down].reduce((a, x) => a + x, 0);
  assert.ok(Math.abs(sum - 640) < 1e-9);
  assert.ok(Math.abs([...f.down].reduce((a, x) => a + x, 0) - 40) < 1e-9, '내린 봉의 거래량');
  const at = f.lo + (f.poc + 0.5) * f.step;
  assert.ok(at > 15 && at < 20);
  let inn = 0;
  for (let j = f.va[0]; j <= f.va[1]; j++) inn += f.up[j] + f.down[j];
  assert.ok(inn >= 640 * 0.7);
  assert.equal(volumeProfile(make([[5, 5, 5, 5, 0]]), 0, 0, 10), null);
});

// ── 상위 봉 ──
const cal = calendars['247'],
  axis = (b: Bars, id: string, c = cal, ext = false) =>
    new TimeAxis(b.k, b.t, parseInterval(id), c, ext, id.endsWith('D') ? b.k : undefined);
test('상위 봉 지표: 마감된 상위 봉의 값만, 마감된 바로 그 봉부터 쓴다', () => {
  const t0 = ymd(2026, 12, 1) * 86400,
    m = make(
      Array.from({ length: 4 * 24 * 5 }, (_, i) => {
        const p = 100 + 10 * Math.sin(i / 9) + i / 20;
        return [p, p + 1, p - 1, p + 0.3];
      }),
      t0,
      900,
    ),
    h = aggregate(m, parseInterval('60'), cal, false),
    ax = axis(m, '15'),
    hx = axis(h, '60'),
    at = closedBefore(ax, m.t.length, hx, h.t.length);
  assert.deepEqual([...at.slice(0, 8)], [-1, -1, -1, 0, 0, 0, 0, 1], '15분봉 넷이 끝나는 순간에 1시간봉이 마감된다');
  for (let i = 0; i < m.t.length; i++) if (at[i] >= 0) assert.ok(barEnd(hx, at[i]) <= barEnd(ax, i));
  const v = spread(compute({ uid: 'x', id: 'ema', inputs: { n: 5 } }, h, cal), at).ma,
    e = T.ema(h.c, 5);
  for (let i = 0; i < v.length; i++)
    assert.ok(at[i] < 0 || Number.isNaN(e[at[i]]) ? Number.isNaN(v[i]) : v[i] === e[at[i]]);
});
test('상위 봉 지표: 미국 1시간봉에 일봉을 겹치면 그날 마지막 봉부터 그날 값이다', () => {
  const us = calendars.us,
    k: number[] = [],
    d: number[] = [];
  for (let x = ymd(2026, 12, 14); x <= ymd(2026, 12, 18); x++) {
    d.push(x);
    const s = us.segments(x, false)[0];
    for (let t = s.start; t < s.end; t += 3600) k.push(t);
  }
  const hx = new TimeAxis(
      d,
      d.map((x) => us.segments(x, false)[0].start),
      parseInterval('1D'),
      us,
      false,
      d,
    ),
    ax = new TimeAxis(k, k, parseInterval('60'), us, false, d),
    at = [...closedBefore(ax, k.length, hx, d.length)];
  assert.equal(k.length, 35);
  assert.deepEqual(at.slice(0, 8), [-1, -1, -1, -1, -1, -1, 0, 0]);
  assert.equal(at[34], 4);
});
test('상위 봉을 고를 수 있는 지표와 없는 지표', () => {
  for (const id of ['ema', 'rsi', 'macd', 'bb', 'st']) assert.equal(canTf(id), true, id);
  for (const id of ['vol', 'zz', 'ichi', 'vwap', 'vpvr', 'svp', 'shape', 'candle', '없음'])
    assert.equal(canTf(id), false, id);
  for (const id of Object.keys(INDICATORS)) assert.equal(typeof canTf(id), 'boolean');
});
