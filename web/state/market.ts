import { signal, type Signal } from '@preact/signals';
import { aggregate, emptyBars, keyOf, parseInterval, type Bars } from '../../shared/bars.ts';
import { calendars } from '../../shared/calendar.ts';
import type { Split } from '../../shared/drawing.ts';
import { calOf } from '../../shared/symbols.ts';
import { TimeAxis } from '../../shared/timeaxis.ts';
import type { Quote } from '../../server/live.ts';
import { api, on } from './net.ts';

export interface Info {
  symbol: string;
  base: string;
  archive?: string;
  fetchedAt: number;
  fixed?: number[];
  mended?: number[];
  source: string;
  error: string | null;
  splits: Split[];
  dividends: { t: number; amount: number }[];
  name?: string;
  currency?: string;
  exchange?: string;
  depth: string;
  note?: string;
}
export interface Raw {
  bars: Bars;
  info: Info;
  days?: number[];
  at: number;
}
export interface Series {
  bars: Bars;
  axis: TimeAxis;
  info: Info;
  raw: Raw;
}
export type { Quote };
const raws = new Map<string, Raw>(),
  jobs = new Map<string, Promise<Raw>>(),
  aggs = new Map<string, Series>(),
  quotes = new Map<string, Signal<Quote | null>>();
export const baseKey = (interval: string) => {
  const i = parseInterval(interval);
  return i.kind !== 'min'
    ? '1D'
    : i.n % 60 === 0
      ? '60'
      : i.n % 30 === 0
        ? '30'
        : i.n % 15 === 0
          ? '15'
          : i.n % 5 === 0
            ? '5'
            : '1';
};
const BASE: Record<string, string> = { '1d': '1D', '60m': '60', '30m': '30', '15m': '15', '5m': '5', '1m': '1' };
export function quoteOf(s: string): Signal<Quote | null> {
  let q = quotes.get(s);
  if (!q) quotes.set(s, (q = signal(null)));
  return q;
}
export const live = new Set<(q: Quote) => void>(),
  changed = new Set<(symbol: string, base: string) => void>();
on('q', (m) => {
  for (const q of m.q as Quote[]) {
    quoteOf(q.symbol).value = q;
    for (const f of live) f(q);
  }
});
const later = new Map<string, number>();
on('bars', (m) => {
  const k = `${m.symbol}|${BASE[m.base]}`;
  if (!raws.has(k)) return;
  clearTimeout(later.get(k));
  later.set(
    k,
    window.setTimeout(() => {
      later.delete(k);
      void load(m.symbol, BASE[m.base], true)
        .then(() => {
          for (const f of changed) f(m.symbol, BASE[m.base]);
        })
        .catch(() => {});
    }, 60),
  );
});
const extending = new Map<string, Promise<number>>();
export function extendHours(symbol: string) {
  const hit = extending.get(symbol);
  if (hit) return hit;
  const p = api('older?s=' + encodeURIComponent(symbol), { body: {}, timeout: 300000 })
    .then(async ({ added }) => {
      if (added) {
        const key = symbol + '|60';
        clearTimeout(later.get(key));
        later.delete(key);
        await jobs.get(key)?.catch(() => {});
        await load(symbol, '60', true);
        for (const f of changed) f(symbol, '60');
      }
      return Number(added);
    })
    .finally(() => extending.delete(symbol));
  extending.set(symbol, p);
  return p;
}
/** 봉 원본을 받는다. 같은 요청이 겹치면 하나로 합친다. */
export function load(symbol: string, base: string, force = false): Promise<Raw> {
  const k = `${symbol}|${base}`,
    hit = raws.get(k);
  if (hit && !force) return Promise.resolve(hit);
  const j = jobs.get(k);
  if (j) return j;
  const p = api(`bars?s=${encodeURIComponent(symbol)}&i=${base}`)
    .then((r) => {
      const bars: Bars = { k: r.t, t: r.t, o: r.o, h: r.h, l: r.l, c: r.c, v: r.v },
        x: Raw = { bars, info: r.info, days: r.days, at: Date.now() };
      raws.set(k, x);
      if (raws.size > 160) {
        const o = raws.keys().next().value!;
        raws.delete(o);
      }
      for (const q of [...aggs.keys()])
        if (q.startsWith(`${symbol}|`) && baseKey(q.split('|')[1]) === base) aggs.delete(q);
      if (r.quote) quoteOf(symbol).value ??= r.quote;
      return x;
    })
    .finally(() => jobs.delete(k));
  jobs.set(k, p);
  return p;
}
export function series(symbol: string, interval: string, ext: boolean): Series | null {
  const k = `${symbol}|${interval}|${ext}`,
    hit = aggs.get(k);
  if (hit) return hit;
  const raw = raws.get(`${symbol}|${baseKey(interval)}`);
  if (!raw) return null;
  const cal = calendars[calOf(symbol)],
    iv = parseInterval(interval),
    bars = raw.bars.t.length ? aggregate(raw.bars, iv, cal, ext) : emptyBars();
  const days = raw.days ?? (iv.kind !== 'min' ? raw.bars.t.map((t) => cal.dayOf(t)) : undefined),
    s: Series = { bars, axis: new TimeAxis(bars.k, bars.t, iv, cal, ext, days), info: raw.info, raw };
  aggs.set(k, s);
  if (aggs.size > 60) aggs.delete(aggs.keys().next().value!);
  return s;
}
/** 실시간 체결가를 마지막 봉에 반영한다. 새 봉이 시작됐으면 추가한다. 반환: 'none' 변화 없음, 'tick' 마지막 봉, 'new' 새 봉 */
export function applyQuote(s: Series, q: Quote, ext: boolean, volRef: { v: number }): 'none' | 'tick' | 'new' {
  const b = s.bars,
    n = b.c.length - 1,
    { iv, cal } = s.axis;
  if (n < 0) return 'none';
  const min = iv.kind === 'min',
    out = q.state !== 'open';
  if (min && out && !(ext && q.ext)) return 'none';
  const price = min && out && q.ext ? q.ext.price : q.price,
    time = min && out && q.ext ? Math.floor(q.at / 1000) : q.time,
    k = keyOf(time, iv, cal, ext);
  if (!Number.isFinite(price) || !Number.isFinite(k) || k < b.k[n]) return 'none';
  if (min && !cal.segments(cal.dayOf(time), ext).some((s) => time >= s.start && time < s.end)) return 'none';
  const dv = q.vol && volRef.v && q.vol > volRef.v ? q.vol - volRef.v : 0;
  if (q.vol) volRef.v = q.vol;
  if (k > b.k[n]) {
    if (min && Math.abs(price / b.c[n] - 1) > 0.5) return 'none';
    const o = iv.kind === 'day' && q.open ? q.open : price;
    b.k.push(k);
    b.t.push(min ? k : cal.segments(cal.dayOf(time), false)[0].start);
    b.o.push(o);
    b.h.push(Math.max(o, price, iv.kind === 'day' ? (q.high ?? price) : price));
    b.l.push(Math.min(o, price, iv.kind === 'day' ? (q.low ?? price) : price));
    b.c.push(price);
    b.v.push(min ? dv : (q.vol ?? 0));
    return 'new';
  }
  const h = Math.max(b.h[n], price, iv.kind === 'day' ? (q.high ?? price) : price),
    l = Math.min(b.l[n], price, iv.kind === 'day' ? (q.low ?? price) : price);
  if (b.c[n] === price && b.h[n] === h && b.l[n] === l && !dv && !(iv.kind === 'day' && q.vol && q.vol > b.v[n]))
    return 'none';
  b.c[n] = price;
  b.h[n] = h;
  b.l[n] = l;
  if (min || iv.kind !== 'day') b.v[n] += dv;
  else if (q.vol) b.v[n] = Math.max(b.v[n], q.vol);
  return 'tick';
}
/** 앞선 종가에서 얼마나 움직였나(%). 금리차처럼 음수인 값에서도 방향이 맞게 절댓값으로 나눈다 */
export const moved = (q: Quote) => (q.prev ? ((q.price - q.prev) / Math.abs(q.prev)) * 100 : 0);
export type Fresh = { text: string; tone: 'ok' | 'warn' | 'mute' };
/** 시세가 얼마나 최신인지 실제 시각으로 계산한다. 공급원의 말이 아니라 잰 값이다. */
export function freshness(
  q: Quote | null,
  info: Info | null,
  now: number,
  linked: boolean,
  /** 차트를 열지 못한 종목인가 */
  dead = false,
  cal = q ? calendars[calOf(q.symbol)] : null,
): Fresh {
  if (!linked) return { text: q ? `연결 끊김, ${ago(now - q.at)} 가격` : '연결 끊김', tone: 'warn' };
  if (!q && dead) return { text: '시세 없음', tone: 'warn' };
  if (!q) return info?.error ? { text: '갱신 실패', tone: 'warn' } : { text: '시세 확인 중', tone: 'mute' };
  if (q.error) return { text: `갱신 실패, ${ago(now - q.at)} 가격`, tone: 'warn' };
  const lag = now / 1000 - (q.oldest ?? q.time);
  if (q.state === 'open')
    return lag < 75
      ? { text: '실시간', tone: 'ok' }
      : lag < 5400
        ? { text: `${Math.round(lag / 60)}분 지연`, tone: 'warn' }
        : { text: `${ago(lag * 1000)} 가격`, tone: 'warn' };
  const d = cal ? cal.dayOf(q.time) : 0,
    x = new Date(d * 864e5),
    day = `${x.getUTCMonth() + 1}월 ${x.getUTCDate()}일 종가`;
  return {
    text:
      cal?.id === 'data'
        ? `${day.replace(' 종가', '')} 발표`
        : q.state === 'pre'
          ? `프리마켓, ${day}`
          : q.state === 'post'
            ? `${cal?.id === 'kr' ? '시간외 거래' : '애프터마켓'}, ${day}`
            : day,
    tone: 'mute',
  };
}
export const ago = (ms: number) => {
  const s = Math.max(0, ms / 1000);
  return s < 60
    ? '방금 전'
    : s < 3600
      ? `${Math.floor(s / 60)}분 전`
      : s < 86400
        ? `${Math.floor(s / 3600)}시간 전`
        : `${Math.floor(s / 86400)}일 전`;
};
