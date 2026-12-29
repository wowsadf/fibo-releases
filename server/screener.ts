import { type Bars } from '../shared/bars.ts';
import { calendars, sessionState } from '../shared/calendar.ts';
import { runCondition } from '../shared/script.ts';
import * as T from '../shared/ta.ts';
import { calOf, isCrypto } from '../shared/symbols.ts';
import { parseYahoo } from '../shared/yahoo.ts';
import type { Info } from './info.ts';
import type { Market } from './market.ts';
import { src } from './net.ts';
import { fetchBars, onYahoo, yahooSymbol } from './providers.ts';

export interface Row {
  id: string;
  name: string;
  sector?: string;
  price: number;
  d1: number;
  w1: number;
  m1: number;
  m3: number;
  m6: number;
  y1: number;
  vol: number;
  value: number;
  rvol: number;
  rsi: number;
  atr: number;
  s50: number;
  s200: number;
  hi52: number;
  lo52: number;
  at: number;
}
/** 일봉으로 계산하는 스크리너. 2년치만 가볍게 받아 두고 하루 한 번(장중에는 20분마다) 새로 고친다. */
export class Screener {
  private m: Market;
  private info: Info;
  private mem = new Map<string, { at: number; b: Bars }>();
  private runs = new Map<string, Promise<any>>();
  onProgress: (u: string, done: number, all: number) => void = () => {};
  constructor(m: Market, info: Info) {
    this.m = m;
    this.info = info;
  }
  private async bars(id: string): Promise<{ at: number; b: Bars }> {
    const open = sessionState(calendars[calOf(id)], Date.now() / 1000) === 'open',
      age = open ? 20 * 60e3 : 6 * 36e5;
    let x = this.mem.get(id) ?? this.m.blob<{ at: number; b: Bars }>('scr:' + id, 30 * 864e5);
    if (x && Date.now() - x.at < age) {
      this.mem.set(id, x);
      return x;
    }
    try {
      let b: Bars;
      if (!onYahoo(id)) b = (await fetchBars(id, '1d', Math.floor(Date.now() / 1000) - 740 * 86400, false)).bars;
      else {
        const j = await src.yahoo.json(
          `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(yahooSymbol(id))}?interval=1d&range=2y`,
        );
        b = parseYahoo(j.chart.result[0], 86400, calendars[calOf(id)], false).bars;
      }
      x = { at: Date.now(), b };
      this.mem.set(id, x);
      this.m.setBlob('scr:' + id, x);
      return x;
    } catch (e) {
      if (x) return x;
      throw e;
    }
  }
  private row(id: string, name: string, sector: string | undefined, b: Bars, at: number): Row | null {
    const n = b.c.length;
    if (n < 30) return null;
    const c = b.c,
      p = c[n - 1],
      ch = (k: number) => (n > k ? (p / c[n - 1 - k] - 1) * 100 : NaN),
      last = (a: ArrayLike<number>) => a[n - 1],
      y = Math.max(0, n - (isCrypto(id) ? 365 : 252)),
      hi = Math.max(...b.h.slice(y)),
      lo = Math.min(...b.l.slice(y)),
      av = last(T.sma(b.v, 20)),
      k = isCrypto(id) ? [7, 30, 91, 182, 365] : [5, 21, 63, 126, 252];
    return {
      id,
      name,
      sector,
      price: p,
      d1: ch(1),
      w1: ch(k[0]),
      m1: ch(k[1]),
      m3: ch(k[2]),
      m6: ch(k[3]),
      y1: ch(k[4]),
      vol: b.v[n - 1],
      value: b.v[n - 1] * p,
      rvol: av ? b.v[n - 1] / av : NaN,
      rsi: last(T.rsi(c, 14)),
      atr: (last(T.atr(b, 14)) / p) * 100,
      s50: (p / last(T.sma(c, 50)) - 1) * 100,
      s200: (p / last(T.sma(c, 200)) - 1) * 100,
      hi52: (p / hi - 1) * 100,
      lo52: (p / lo - 1) * 100,
      at,
    };
  }
  run(
    u: string,
    watch: string[],
    expr = '',
  ): Promise<{ rows: Row[]; failed: number; total: number; oldest: number; error?: string }> {
    const k = u + '|' + expr + (u === 'watch' ? watch.join() : '');
    let p = this.runs.get(k);
    if (!p) {
      p = this.exec(u, watch, expr).finally(() => this.runs.delete(k));
      this.runs.set(k, p);
    }
    return p;
  }
  private async exec(u: string, watch: string[], expr: string) {
    const list = await this.info.universe(u, watch),
      rows: Row[] = [];
    let done = 0,
      failed = 0,
      oldest = Infinity,
      error = '',
      bad = 0;
    await Promise.all(
      list.map(async (x) => {
        try {
          const { b, at } = await this.bars(x.id);
          await new Promise((r) => setImmediate(r));
          let ok = true;
          if (expr.trim())
            try {
              ok = runCondition(expr, b, calendars[calOf(x.id)]).now;
            } catch (e) {
              error = (e as Error).message;
              bad++;
              ok = false;
            }
          if (ok) {
            const r = this.row(x.id, x.name, x.sector, b, at);
            if (r) {
              rows.push(r);
              oldest = Math.min(oldest, at);
            }
          }
        } catch {
          failed++;
        }
        if (++done % 10 === 0 || done === list.length) this.onProgress(u, done, list.length);
      }),
    );
    if (bad && bad === list.length - failed) throw new Error(error);
    return { rows, failed, total: list.length, oldest: oldest === Infinity ? 0 : oldest };
  }
}
