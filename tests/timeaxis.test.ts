import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { calendars, ymd } from '../shared/calendar.ts';
import { aggregate, parseInterval, sanitize, type Bars } from '../shared/bars.ts';
import { TimeAxis } from '../shared/timeaxis.ts';
import { parseYahoo } from '../shared/yahoo.ts';

const us = calendars.us;
const J = (f: string) => JSON.parse(fs.readFileSync(new URL(`./fixtures/${f}`, import.meta.url), 'utf8'));
const daily = parseYahoo(J('sample-1d.json'), 86400, us, false).bars;
const hourly = parseYahoo(J('sample-60m.json'), 3600, us, false).bars;
const P1 = Date.UTC(2022, 2, 9, 18, 30) / 1000,
  P2 = Date.UTC(2025, 3, 16, 17, 30) / 1000;
const axis = (b: Bars, id: string) => {
  const iv = parseInterval(id),
    a = aggregate(b, iv, us, false);
  return new TimeAxis(a.k, a.t, iv, us, false);
};

test('마지막 일봉의 빈 종가를 현재가로 채우고 봉을 잃지 않는다', () => {
  assert.equal(daily.t.length, 1566);
  assert.equal(daily.c.at(-1), J('sample-1d.json').meta.regularMarketPrice);
});
test('정규장 종료 시각에 붙은 가짜 봉을 버린다', () => {
  const [s] = us.segments(ymd(2026, 12, 23), false);
  assert.equal(hourly.t.at(-1), s.end - 1800);
});
test('주봉의 봉 수는 달력의 주 수와 같다', () => {
  const x = axis(daily, '1W');
  assert.equal(x.indexOf(P2) - x.indexOf(P1), 162);
  assert.equal(x.k.at(-1), ymd(2026, 12, 21));
});
test('4시간봉은 하루 2개(단축일 1개)이고 자료 밖 과거도 정확히 센다', () => {
  const x = axis(hourly, '240');
  const i1 = x.indexOf(P1),
    i2 = x.indexOf(P2);
  assert.ok(i1 < 0, '점1은 4시간봉 자료보다 과거여야 한다');
  let n = 0; // 독립 계산: 실제 거래일을 하나씩 센다
  const days = daily.k.map((_, i) => us.dayOf(daily.t[i])).filter((d) => d >= us.dayOf(P1) && d < us.dayOf(P2));
  for (const d of days) {
    const [s] = us.segments(d, false);
    n += Math.ceil((s.end - s.start) / 14400);
  }
  assert.equal(i2 - i1, n); // 두 점 모두 그날의 두 번째 봉(13:30)
  assert.equal(x.timeAt(i1), P1);
});
for (const id of ['1', '5', '30', '60', '240', '1D', '1W', '1M', '3M', '12M'])
  test(`봉 번호 ↔ 시각 왕복 변환 (${id})`, () => {
    const x = axis(
      parseInterval(id).kind === 'min' ? hourly : daily,
      id === '1' || id === '5' || id === '30' ? '60' : id,
    );
    const y =
      id === '1' || id === '5' || id === '30' ? new TimeAxis([x.k[500]], [x.t[500]], parseInterval(id), us, false) : x;
    let prev = -Infinity;
    for (let i = -900; i < y.last + 900; i += 1) {
      const t = y.timeAt(i);
      assert.ok(t > prev, `시각은 항상 증가 (${i})`);
      prev = t;
      assert.equal(y.indexOf(t), i);
    }
  });
test('실제 일봉에서 절반을 숨기고 달력으로 센 봉 번호가 실제와 같다', () => {
  const iv = parseInterval('1D'),
    a = aggregate(daily, iv, us, false),
    cut = 800;
  const past = new TimeAxis(a.k.slice(cut), a.t.slice(cut), iv, us, false),
    fut = new TimeAxis(a.k.slice(0, cut), a.t.slice(0, cut), iv, us, false);
  for (let i = 0; i < a.k.length; i++) {
    assert.equal(past.indexOf(a.t[i]), i - cut);
    assert.equal(fut.indexOf(a.t[i]), i);
  }
  const iv4 = parseInterval('240'),
    b = aggregate(hourly, iv4, us, false);
  const p4 = new TimeAxis(b.k.slice(700), b.t.slice(700), iv4, us, false),
    f4 = new TimeAxis(b.k.slice(0, 700), b.t.slice(0, 700), iv4, us, false);
  const bad: string[] = [];
  for (let i = 0; i < b.k.length; i++) {
    if (p4.indexOf(b.t[i]) !== i - 700) bad.push('p' + i);
    if (f4.indexOf(b.t[i]) !== i) bad.push('f' + i);
  }
  assert.deepEqual(bad.slice(0, 5), []);
});
test('잘못된 자료(순서 뒤섞임·중복·빈 값·뒤집힌 고저가)를 정제한다', () => {
  const r = sanitize({
    t: [3, 1, 2, 2, 4],
    o: [10, 10, 10, 11, NaN],
    h: [9, 12, 12, 13, 1],
    l: [11, 9, 9, 10, 1],
    c: [10, 11, 11, 12, 1],
    v: [1, 1, 1, NaN, 1],
  });
  assert.deepEqual(r.bars.t, [1, 2, 3, 4], '일부만 빈 봉은 살린다');
  assert.deepEqual([r.bars.o[1], r.bars.h[1], r.bars.v[1]], [11, 13, 0]);
  assert.ok(r.bars.h[2] >= 10 && r.bars.l[2] <= 10);
  assert.deepEqual([r.report.dropped, r.report.repaired], [1, 1]);
  assert.equal(r.bars.o[3], 1);
});
test('이웃과 동떨어진 값만 바로잡고, 진짜 급등락은 건드리지 않는다', () => {
  const mk = (c: number[]) => ({
    t: c.map((_, i) => i + 1),
    o: [...c],
    h: c.map((x) => x * 1.01),
    l: c.map((x) => x * 0.99),
    c: [...c],
    v: c.map(() => 1),
  });
  const a = mk([100, 101, 102, 103, 104, 105]);
  a.l[2] = 0.01;
  a.o[3] = 1e12;
  a.c[1] = -5;
  const r = sanitize(a);
  assert.equal(r.bars.t.length, 6, '봉 수가 그대로여야 그림의 봉 번호가 맞는다');
  assert.ok(Math.min(...r.bars.l) > 90 && Math.max(...r.bars.h) < 110, JSON.stringify(r.bars));
  assert.deepEqual(r.report.spikes, [3, 4]);
  const jump = mk([1, 1.1, 9, 8, 7, 7.5]);
  assert.deepEqual(sanitize(jump).report.spikes, [], '8배 급등은 진짜');
});
