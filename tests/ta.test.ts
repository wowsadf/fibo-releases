import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { calendars } from '../shared/calendar.ts';
import { INDICATORS, compute } from '../shared/indicators.ts';
import { parseYahoo } from '../shared/yahoo.ts';
import * as T from '../shared/ta.ts';

const J = (f: string) => JSON.parse(fs.readFileSync(new URL(`./fixtures/${f}`, import.meta.url), 'utf8'));
const b = parseYahoo(J('sample-1d.json'), 86400, calendars.us, false).bars;
const ref: Record<string, (number | null)[]> = J('ta-reference.json').values;
const mine: Record<string, ArrayLike<number>> = {};
for (const [id, inputs] of Object.entries({
  sma: {},
  ema: {},
  wma: {},
  dema: {},
  tema: {},
  kama: {},
  lsma: {},
  bb: {},
  dc: {},
  psar: {},
  rsi: {},
  macd: {},
  stoch: {},
  cci: {},
  willr: {},
  roc: {},
  mom: {},
  trix: {},
  dmi: {},
  atr: {},
  aroon: {},
  mfi: {},
  ao: {},
  uo: {},
  cho: {},
  ppo: {},
  vortex: {},
  chop: {},
  tsi: {},
  kst: {},
  cop: {},
  fisher: {},
  eri: {},
  mass: {},
  dpo: {},
})) {
  const r = compute({ uid: 'x', id, inputs }, b, calendars.us),
    keys = Object.keys(r);
  for (const k of keys) mine[`${id}.${k}`] = r[k];
  mine[id] = r[keys[0]];
}
mine.obvd = T.change(T.obv(b));
mine.adld = T.change(T.adl(b));
mine.stdev = T.stdev(b.c, 20);
let worst = 0;
for (const [k, want] of Object.entries(ref))
  test(`독립 구현의 기준값과 일치: ${k}`, () => {
    const got = mine[k],
      off = b.c.length - want.length;
    assert.ok(got, '계산 없음');
    let mx = 0,
      at = 0;
    want.forEach((w, i) => {
      if (w === null) return;
      const e = Math.abs(got[off + i] - w) / Math.max(1, Math.abs(w));
      assert.ok(!Number.isNaN(e), `${i}번째가 NaN`);
      if (e > mx) {
        mx = e;
        at = i;
      }
    });
    worst = Math.max(worst, mx);
    assert.ok(mx < 1e-6, `최대 상대 오차 ${mx} (${at}번째: 기준 ${want[at]}, 계산 ${got[off + at]})`);
  });
test('모든 지표가 짧은 자료와 빈 자료에서도 죽지 않는다', () => {
  for (const id of Object.keys(INDICATORS))
    for (const n of [0, 1, 2, 7, 60]) {
      const s = {
        k: b.k.slice(0, n),
        t: b.t.slice(0, n),
        o: b.o.slice(0, n),
        h: b.h.slice(0, n),
        l: b.l.slice(0, n),
        c: b.c.slice(0, n),
        v: b.v.slice(0, n),
      };
      const r = compute({ uid: 'x', id, inputs: {} }, s, calendars.us);
      for (const p of INDICATORS[id].plots) assert.equal(r[p.id]?.length, n, `${id}.${p.id} n=${n}`);
    }
});
test('지표는 과거를 바꾸지 않는다 (미래 참조 없음)', () => {
  const cut = b.c.length - 50,
    s = {
      k: b.k.slice(0, cut),
      t: b.t.slice(0, cut),
      o: b.o.slice(0, cut),
      h: b.h.slice(0, cut),
      l: b.l.slice(0, cut),
      c: b.c.slice(0, cut),
      v: b.v.slice(0, cut),
    };
  for (const id of Object.keys(INDICATORS)) {
    if (id === 'zz') continue; // 지그재그의 마지막 구간은 정의상 바뀐다 (화면 설명에 밝힘)
    const A = compute({ uid: 'x', id, inputs: {} }, b, calendars.us),
      B = compute({ uid: 'x', id, inputs: {} }, s, calendars.us);
    // 프랙탈은 양쪽 2봉이 지나야 정해진다. 그 뒤로는 바뀌지 않아야 한다
    const end = id === 'frac' ? cut - 2 : cut;
    for (const p of INDICATORS[id].plots)
      for (let i = 0; i < end; i++)
        if (A[p.id][i] !== B[p.id][i] && !(Number.isNaN(A[p.id][i]) && Number.isNaN(B[p.id][i])))
          assert.fail(`${id}.${p.id} ${i}번째`);
  }
});
const bars = (L: number[][], t0 = 0, step = 86400) => ({
  k: L.map((_, i) => i),
  t: L.map((_, i) => t0 + i * step),
  o: L.map((x) => x[0]),
  h: L.map((x) => x[1]),
  l: L.map((x) => x[2]),
  c: L.map((x) => x[3]),
  v: L.map((x) => x[4] ?? 1),
});
test('피벗: 고가 110, 저가 100, 종가 108로 손으로 셈한 값과 같다', () => {
  const x = bars([[104, 110, 100, 108]]),
    of = (k: string) =>
      Object.fromEntries(Object.entries(T.pivots(x, k)).map(([n, a]) => [n, Math.round(a[0] * 1e4) / 1e4]));
  assert.deepEqual(of('classic'), { p: 106, r1: 112, s1: 102, r2: 116, s2: 96, r3: 122, s3: 92 });
  assert.deepEqual(of('fib'), { p: 106, r1: 109.82, s1: 102.18, r2: 112.18, s2: 99.82, r3: 116, s3: 96 });
  assert.deepEqual(of('cam'), {
    p: 106,
    r1: 108.9167,
    s1: 107.0833,
    r2: 109.8333,
    s2: 106.1667,
    r3: 110.75,
    s3: 105.25,
  });
});
test('프랙탈: 양쪽 2봉보다 높은 고점만. 같은 고점이 이어지면 앞의 것 하나', () => {
  const x = bars([1, 2, 5, 3, 2, 4, 4, 1, 0].map((h) => [h, h, h - 1, h]));
  assert.deepEqual(
    [...T.fractals(x, 2).up].map((v) => (v > 0 ? v : 0)),
    [0, 0, 5, 0, 0, 4, 0, 0, 0],
  );
});
test('상대 거래량: 같은 시각끼리 견주고, 서머타임이 바뀌어도 어긋나지 않는다', () => {
  // 뉴욕 09:30과 12:00, 2026-03-02부터 열흘(3월 8일에 서머타임 시작). 거래량은 시각마다 다르고, 마지막 날만 두 배
  const L: number[][] = [],
    t: number[] = [];
  for (let d = 0; d < 10; d++)
    for (const [h, q] of [
      [9.5, 900],
      [12, 100],
    ]) {
      const day = Date.UTC(2026, 2, 2 + d) / 1000;
      t.push(day + (h + (d < 6 ? 5 : 4)) * 3600);
      L.push([1, 1, 1, 1, d === 9 ? q * 2 : q]);
    }
  const r = T.relVolume({ ...bars(L), t }, 5, calendars.us);
  assert.deepEqual([...r.slice(-4)], [1, 1, 2, 2]);
  assert.ok(Number.isNaN(r[8]), '다섯 번이 쌓이기 전에는 비워 둔다');
});
test.after?.(() => console.log('최대 상대 오차', worst));
