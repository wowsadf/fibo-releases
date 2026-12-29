import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { calendars, dateOf, ymd, offsetAt, isUsHalf, localToUtc, sessionState } from '../shared/calendar.ts';

const load = (f: string): number[] => JSON.parse(fs.readFileSync(new URL(`./fixtures/${f}`, import.meta.url), 'utf8'));
const iso = (d: number) => new Date(d * 864e5).toISOString().slice(0, 10);
function diff(actual: number[], isOpen: (d: number) => boolean, from: number) {
  const s = new Set(actual),
    z = actual.at(-1)!,
    miss: string[] = [],
    extra: string[] = [];
  for (let d = Math.max(from, actual[0]); d <= z; d++) {
    if (s.has(d) && !isOpen(d)) miss.push(iso(d));
    if (!s.has(d) && isOpen(d)) extra.push(iso(d));
  }
  return { miss, extra };
}
test('미국 휴장 규칙이 1981년 이후 실제 거래일과 완전히 일치한다', () => {
  const r = diff(load('us-trading-days.json'), calendars.us.isOpen, ymd(1981, 1, 1));
  assert.deepEqual(r, { miss: [], extra: [] });
});
test('한국 휴장 규칙이 2021년 이후 실제 거래일과 일치한다 (선거일·임시공휴일 제외)', () => {
  const r = diff(load('kr-trading-days.json'), calendars.kr.isOpen, ymd(2021, 1, 1));
  // 규칙으로 알 수 없는 날: 선거일과 정부 지정 임시공휴일. 과거 구간은 실제 일봉 날짜가 우선한다.
  console.log('한국 달력 차이', JSON.stringify(r));
  assert.deepEqual(r.miss, []);
  assert.ok(r.extra.length <= 12);
});
test('서머타임 전환과 단축 거래일', () => {
  assert.equal(offsetAt('America/New_York', Date.UTC(2026, 2, 8, 6, 59) / 1000), -18000);
  assert.equal(offsetAt('America/New_York', Date.UTC(2026, 2, 8, 7, 0) / 1000), -14400);
  assert.equal(offsetAt('America/New_York', Date.UTC(2026, 10, 1, 6, 0) / 1000), -18000);
  for (let t = Date.UTC(2007, 0, 1) / 1000; t < Date.UTC(2030, 0, 1) / 1000; t += 6 * 3600 * 5) {
    const p = new Intl.DateTimeFormat('en-US', {
      timeZone: 'America/New_York',
      hourCycle: 'h23',
      hour: 'numeric',
    }).format(t * 1000);
    assert.equal((((t + offsetAt('America/New_York', t)) / 3600) % 24) | 0, +p);
  }
  assert.ok(isUsHalf(ymd(2025, 7, 3)) && isUsHalf(ymd(2026, 11, 27)) && isUsHalf(ymd(2026, 12, 24)));
  assert.ok(!isUsHalf(ymd(2026, 7, 2)));
  const [s] = calendars.us.segments(ymd(2026, 12, 24), false);
  assert.equal(s.end - s.start, 3.5 * 3600);
  assert.equal(localToUtc('America/New_York', ymd(2026, 12, 23), 9.5 * 3600), Date.UTC(2026, 11, 23, 14, 30) / 1000);
  assert.equal(sessionState(calendars.us, Date.UTC(2026, 11, 23, 22, 0) / 1000), 'post');
  assert.equal(sessionState(calendars.us, Date.UTC(2026, 11, 25, 15, 0) / 1000), 'closed');
  assert.equal(dateOf(ymd(2026, 12, 21)).d, 21);
});

test('한국: 새해 첫 거래일은 10시에 열고, 수능일은 10시부터 16시 30분까지다', () => {
  const at = (y: number, m: number, d: number) =>
    calendars.kr
      .segments(ymd(y, m, d), false)
      .map((g) => [g.start, g.end].map((t) => new Date((t + 32400) * 1000).toISOString().slice(11, 16)));
  for (const y of [2024, 2025, 2026]) assert.deepEqual(at(y, 1, 2), [['10:00', '15:30']]);
  assert.deepEqual(at(2026, 11, 19), [['10:00', '16:30']]);
  assert.deepEqual(at(2026, 11, 20), [['09:00', '15:30']]);
});
