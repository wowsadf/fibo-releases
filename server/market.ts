import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import { aggregate, emptyBars, parseInterval, type Bars, type Interval } from '../shared/bars.ts';
import { calendars, sessionState } from '../shared/calendar.ts';
import { combine, comboSplits, type Leg } from '../shared/combo.ts';
import { COMBOS } from '../shared/instruments.ts';
import { calOf, hasExt, isCombo, isCrypto, legsOf } from '../shared/symbols.ts';
import type { Split } from '../shared/yahoo.ts';
import { BASE_SEC, DEPTH, baseFor, fetchBars, fetchTimes, type Base } from './providers.ts';
import { usHours } from './archive.ts';
import { olderHours } from './crypto.ts';
import { log } from './config.ts';

export interface SeriesInfo {
  symbol: string;
  base: Base;
  fetchedAt: number;
  source: string;
  error: string | null;
  splits: Split[];
  dividends: { t: number; amount: number }[];
  name?: string;
  currency?: string;
  exchange?: string;
  depth: string;
  /** 마지막으로 시도한 때. 실패하면 fetchedAt은 그대로 두어 자료가 언제 것인지 속이지 않는다 */
  triedAt?: number;
  /** 공급원의 잘못된 값을 바로잡은 봉의 시각 */
  fixed?: number[];
  mended?: number[];
  /** 이 자료를 볼 때 알아야 할 점 */
  note?: string;
  archive?: string;
}
/** 봉을 만드는 방법이 바뀌면 올린다. 창고의 봉은 다시 받을 수 있는 것이라 비우고 새로 받는다 */
const FORMAT = 3;
interface Mem {
  bars: Bars;
  info: SeriesInfo;
  used: number;
}
/**
 * 봉 창고. 한 번 받은 봉은 cache.db에 쌓여서, 공급원이 60일치만 주는 5분봉도 쓸수록 길어진다.
 * 응답은 창고에서 바로 하고 새 자료는 뒤에서 받아 알려 준다.
 */
export class Market {
  readonly db: DatabaseSync;
  private mem = new Map<string, Mem>();
  private older = new Map<string, Promise<number>>();
  private jobs = new Map<string, Promise<Mem>>();
  onUpdate: (symbol: string, base: Base) => void = () => {};
  constructor(dir: string) {
    const file = path.join(dir, 'cache.db');
    const open = () => {
      const db = new DatabaseSync(file);
      try {
        db.exec(`PRAGMA journal_mode=WAL; PRAGMA synchronous=NORMAL; PRAGMA busy_timeout=5000;
      CREATE TABLE IF NOT EXISTS bars(s INTEGER NOT NULL, t INTEGER NOT NULL, o REAL NOT NULL, h REAL NOT NULL, l REAL NOT NULL, c REAL NOT NULL, v REAL NOT NULL, a INTEGER NOT NULL, PRIMARY KEY(s,t)) WITHOUT ROWID;
      CREATE TABLE IF NOT EXISTS series(id INTEGER PRIMARY KEY, symbol TEXT NOT NULL, base TEXT NOT NULL, info TEXT NOT NULL, UNIQUE(symbol,base));
      CREATE TABLE IF NOT EXISTS blobs(k TEXT PRIMARY KEY, at INTEGER NOT NULL, v TEXT NOT NULL);`);
        const { user_version: v } = db.prepare('PRAGMA user_version').get() as { user_version: number };
        if (v > FORMAT) throw Error('더 최신 Fibo에서 만든 시세 파일입니다');
        if (v !== FORMAT)
          db.exec(
            `BEGIN; DELETE FROM bars; DELETE FROM series; DELETE FROM blobs WHERE k LIKE 'scr:%'; PRAGMA user_version=${FORMAT}; COMMIT;`,
          );
        return db;
      } catch (e) {
        db.close();
        throw e;
      }
    };
    let db: DatabaseSync;
    try {
      db = open();
    } catch (err) {
      // 잠금·권한 오류로 장기간 모은 캐시가 삭제되면 안 된다.
      if (![11, 26].includes((err as { errcode?: number }).errcode ?? 0)) throw err;
      const spare = fs.mkdtempSync(path.join(dir, 'cache-corrupt-'));
      for (const suffix of ['', '-wal', '-shm'])
        if (fs.existsSync(file + suffix)) fs.renameSync(file + suffix, path.join(spare, 'cache.db' + suffix));
      log('손상된 시세 파일 보관', spare);
      db = open();
    }
    this.db = db;
  }
  private key = (s: string, b: Base) => `${s}|${b}`;
  private load(symbol: string, base: Base): Mem | null {
    const k = this.key(symbol, base),
      hit = this.mem.get(k);
    if (hit) {
      hit.used = Date.now();
      return hit;
    }
    if (isCombo(symbol)) return null; // 계산한 봉은 저장하지 않고 그때그때 만든다
    const s = this.db.prepare('SELECT id,info FROM series WHERE symbol=? AND base=?').get(symbol, base) as
      { id: number; info: string } | undefined;
    if (!s) return null;
    const info = JSON.parse(s.info) as SeriesInfo,
      bars = emptyBars();
    for (const r of this.db
      .prepare('SELECT t,o,h,l,c,v,a FROM bars WHERE s=? ORDER BY t')
      .iterate(s.id) as Iterable<any>) {
      let f = 1;
      for (const x of info.splits) if (x.t > r.a && x.t > r.t) f *= x.ratio;
      bars.k.push(r.t);
      bars.t.push(r.t);
      bars.o.push(r.o / f);
      bars.h.push(r.h / f);
      bars.l.push(r.l / f);
      bars.c.push(r.c / f);
      bars.v.push(r.v * f);
    }
    if (!bars.t.length) return null;
    const m = { bars, info, used: Date.now() };
    this.put(k, m);
    return m;
  }
  private put(k: string, m: Mem) {
    this.mem.set(k, m);
    if (this.mem.size > 260)
      for (const [x] of [...this.mem].sort((a, b) => a[1].used - b[1].used).slice(0, 60)) this.mem.delete(x);
  }

  /** 새로 받아야 할 만큼 오래됐는지: 장중에는 봉 길이에 맞춰, 장이 닫혔으면 하루 단위로 */
  private stale(m: Mem) {
    const now = Date.now() / 1000,
      cal = calendars[calOf(m.info.symbol)],
      age = now - m.info.fetchedAt / 1000,
      st = sessionState(cal, now),
      step = BASE_SEC[m.info.base];
    if (m.info.error) return now - (m.info.triedAt ?? 0) / 1000 > 30;
    if (cal.id === 'data') return age > 4 * 3600; // 하루에 한 번 나오는 자료
    if (st === 'open' || (st !== 'closed' && m.info.base !== '1d'))
      return age > Math.min(120, step === 86400 ? 120 : step / 2);
    const d = cal.dayOf(now);
    for (let q = d; q > d - 10; q--)
      if (cal.isOpen(q)) {
        const e = cal.segments(q, true).at(-1)!.end;
        if (e <= now) return m.info.fetchedAt / 1000 < e + 60;
      }
    return age > 3600;
  }
  refresh(symbol: string, base: Base, hot = true): Promise<Mem> {
    const k = this.key(symbol, base),
      run = this.jobs.get(k);
    if (run) return run;
    const p = this.doRefresh(symbol, base, hot).finally(() => this.jobs.delete(k));
    this.jobs.set(k, p);
    return p;
  }
  /** 여러 종목을 계산한 봉. 1시간봉의 눈금이 다른 시장(9:30에 여는 미국과 코인)은 30분봉으로 맞춘다 */
  private async combined(symbol: string, base: Base, hot: boolean): Promise<Mem> {
    const { ids } = legsOf(symbol)!,
      grid = (id: string) => calendars[calOf(id)].segments(20800, false)[0].start % 3600,
      want = grid(symbol),
      cals = new Set(ids.map(calOf)),
      // 미국 주식의 장외 봉은 뺀다. 쉬는 동안에는 정규장 종가를 이어 쓴다
      regular = (id: string, b: Bars, sec: number) =>
        hasExt(id) && sec < 86400
          ? aggregate(b, { kind: 'min', n: sec / 60 } as Interval, calendars[calOf(id)], false)
          : b,
      mems = await Promise.all(ids.map((id) => this.fresh(id, base, hot))),
      legs = await Promise.all(
        ids.map(async (id, k): Promise<Leg> => {
          const step = BASE_SEC[base],
            b = regular(id, mems[k].bars, step);
          if (base !== '60m' || grid(id) === want) return { bars: b, step: () => step };
          const f = await this.fresh(id, '30m', hot).then(
            (m) => regular(id, m.bars, 1800),
            () => null,
          );
          if (!f?.t.length) return { bars: b, step: () => step };
          const n = b.t.findIndex((t) => t + step > f.t[0]),
            cut = n < 0 ? b.t.length : n,
            join = emptyBars();
          for (const x of ['k', 't', 'o', 'h', 'l', 'c', 'v'] as const) join[x] = b[x].slice(0, cut).concat(f[x]);
          return { bars: join, step: (i) => (i < cut ? step : 1800) };
        }),
      ),
      infos = mems.map((m) => m.info),
      error = infos.find((i) => i.error)?.error ?? null,
      splits = comboSplits(
        symbol,
        infos.map((i) => i.splits),
      ),
      day = base === '1d',
      note = [
        COMBOS[symbol]?.note,
        day
          ? cals.size > 1
            ? '같은 날짜의 값끼리 계산했습니다. 시장마다 하루가 끝나는 시각이 달라 그만큼 어긋날 수 있습니다.'
            : '같은 날의 값끼리 계산했습니다.'
          : '같은 시각의 값끼리 계산했습니다.',
        '고가와 저가는 고가끼리, 저가끼리 계산한 어림값입니다.',
        cals.size > 1 && '쉬는 시장은 마지막 값을 씁니다.',
        !day && ids.some((id) => grid(id) !== want) && '30분봉이 없는 먼 과거는 최대 1시간 앞의 값을 씁니다.',
        !splits && '차이 차트는 주식이 분할되면 전에 그린 그림과 맞지 않게 됩니다.',
      ],
      bars = combine(symbol, legs, BASE_SEC[base]);
    if (!bars.t.length) throw new Error('두 종목이 함께 거래된 때가 없어 계산할 수 없습니다');
    const m: Mem = {
      bars,
      used: Date.now(),
      info: {
        symbol,
        base,
        // 다리는 모두 방금 확인했다. 쉬는 시장의 옛 시각을 쓰면 끝없이 다시 계산한다
        fetchedAt: error ? Math.min(...infos.map((i) => i.fetchedAt)) : Date.now(),
        triedAt: Date.now(),
        source: [...new Set(infos.flatMap((i) => i.source.split(', ')))].join(', '),
        error,
        splits: splits ?? [],
        dividends: [],
        depth: '모든 종목의 자료가 있는 때부터',
        note: note.filter(Boolean).join(' '),
      },
    };
    this.put(this.key(symbol, base), m);
    this.onUpdate(symbol, base);
    return m;
  }
  private async doRefresh(symbol: string, base: Base, hot: boolean): Promise<Mem> {
    if (isCombo(symbol)) return this.combined(symbol, base, hot);
    const old = this.load(symbol, base),
      now = Date.now(),
      n = old?.bars.t.length ?? 0;
    // 최근 5봉은 다시 받아 확정값으로 바꾼다. 오래 비었거나 하루에 한 번은 전체를 받는다.
    const full =
        !old ||
        now - (old.info as any).fullAt > (base === '1d' ? 864e5 : 7 * 864e5) ||
        !(old.info as any).fullAt ||
        now / 1000 - old.bars.t[n - 1] > 20 * 86400,
      // 선물은 단축 거래일의 밤 봉이 며칠 뒤에야 채워지므로 조금 더 뒤로 간다
      late = calendars[calOf(symbol)].segments(20000, false)[0].start < 20000 * 86400 ? 4 * 86400 : 0,
      since = full ? 0 : old.bars.t[Math.max(0, n - 5)] - (base === '1d' ? 5 * 86400 : late);
    let r;
    try {
      r = await fetchBars(symbol, base, since, hot, async () => (await this.fresh(symbol, '1d', hot)).bars);
    } catch (e) {
      const m = (e as Error).message;
      if (old) {
        old.info.error = m;
        old.info.triedAt = now;
        return old;
      }
      throw e;
    }
    if (!r.bars.t.length && old) {
      old.info.error = '새로 받은 자료가 비어 있어 이전 자료를 유지합니다';
      old.info.triedAt = now;
      return old;
    }
    if (!r.bars.t.length && !old) throw new Error('이 종목의 자료가 없습니다');
    const info: SeriesInfo & { fullAt: number } = {
      symbol,
      base,
      fetchedAt: now,
      source: r.source,
      error: null,
      splits:
        full || (r.splits?.length ?? 0)
          ? mergeEvents(full ? [] : (old?.info.splits ?? []), r.splits ?? [])
          : (old?.info.splits ?? []),
      dividends: mergeEvents(full ? [] : (old?.info.dividends ?? []), r.dividends ?? []),
      name: r.name ?? old?.info.name,
      currency: r.currency ?? old?.info.currency,
      exchange: r.exchange ?? old?.info.exchange,
      depth: r.depth ?? (isCrypto(symbol) && base !== '1d' ? span(r.bars.t) : DEPTH[base]),
      note: r.note,
      archive: base === '60m' ? this.load(symbol, base)?.info.archive : undefined,
      fixed: [...new Set([...(full ? [] : (old?.info.fixed ?? [])), ...(r.spikes ?? [])])].slice(-50),
      mended: [...new Set([...(full ? [] : (old?.info.mended ?? [])), ...(r.mended ?? [])])].slice(-400),
      fullAt: full ? now : (old!.info as any).fullAt,
    };
    this.save(symbol, base, r.bars, info, Math.floor(now / 1000), new Set(r.est));
    this.mem.delete(this.key(symbol, base));
    const m = this.load(symbol, base)!;
    this.onUpdate(symbol, base);
    return m;
  }
  private save(symbol: string, base: Base, b: Bars, info: SeriesInfo, at: number, est: Set<number>) {
    const db = this.db;
    db.exec('BEGIN IMMEDIATE');
    try {
      const { id } = db
        .prepare(
          'INSERT INTO series(symbol,base,info) VALUES(?,?,?) ON CONFLICT(symbol,base) DO UPDATE SET info=excluded.info RETURNING id',
        )
        .get(symbol, base, JSON.stringify(info)) as { id: number };
      const ins = 'INSERT INTO bars VALUES(?,?,?,?,?,?,?,?) ON CONFLICT(s,t) DO ',
        q = db.prepare(
          ins + 'UPDATE SET o=excluded.o,h=excluded.h,l=excluded.l,c=excluded.c,v=excluded.v,a=excluded.a',
        ),
        // 계산한 봉은 전에 받아 둔 진짜 봉을 덮지 않는다
        soft = db.prepare(ins + 'NOTHING'),
        yh = info.source.startsWith('Yahoo'),
        f = (x: number) => (yh ? +x.toPrecision(x < 10000 ? 7 : 9) : x); // Yahoo 값은 4바이트 실수라 207.82000732처럼 꼬리가 붙는다
      for (let i = 0; i < b.t.length; i++)
        (est.has(b.t[i]) ? soft : q).run(id, b.t[i], f(b.o[i]), f(b.h[i]), f(b.l[i]), f(b.c[i]), b.v[i], at);
      db.exec('COMMIT');
    } catch (e) {
      db.exec('ROLLBACK');
      throw e;
    }
  }
  /** 활성 시간 차트만 요청한다. 동시에 도착한 갱신은 새 메타데이터를 읽은 후 합친다. */
  extend(symbol: string) {
    const running = this.older.get(symbol);
    if (running) return running;
    const job = this.extendOnce(symbol).finally(() => this.older.delete(symbol));
    this.older.set(symbol, job);
    return job;
  }
  private async extendOnce(symbol: string) {
    const hour = this.load(symbol, '60m'),
      day = this.load(symbol, '1d');
    if (!hour || !day || isCombo(symbol)) throw Error('먼저 일봉과 시간봉을 불러와 주세요');
    const us = symbol.startsWith('US:'),
      first = hour.bars.t[0];
    if ((us && hour.info.archive) || first <= day.bars.t[0]) return 0;
    if (!us && !isCrypto(symbol)) throw Error('이 시장은 이전 시간봉을 제공하지 않습니다');
    const b = us
      ? await usHours(symbol.slice(3), first, day.bars, day.info.splits)
      : await olderHours(symbol, first, day.bars.t[0]);
    if (!b.t.length) throw Error('더 오래된 시간봉을 확인할 수 없습니다');
    const current = this.load(symbol, '60m')!;
    const archive = us ? 'Syncster 1분봉' : current.info.source;
    this.save(symbol, '60m', b, { ...current.info, archive }, Math.floor(Date.now() / 1000), new Set(b.t));
    this.mem.delete(this.key(symbol, '60m'));
    this.onUpdate(symbol, '60m');
    return b.t.length;
  }
  /** 창고에 있으면 바로 돌려주고, 오래됐으면 뒤에서 새로 받는다 */
  async get(
    symbol: string,
    interval: string,
    hot = true,
  ): Promise<{ bars: Bars; info: SeriesInfo; refreshing: boolean }> {
    const iv = parseInterval(interval),
      base = baseFor(iv.kind, iv.n),
      m = this.load(symbol, base);
    if (!m) {
      const x = await this.refresh(symbol, base, hot);
      return { ...x, refreshing: false };
    }
    const old = this.stale(m);
    if (old) this.refresh(symbol, base, hot).catch((e) => log('시세 갱신 실패', symbol, base, e));
    return { bars: m.bars, info: m.info, refreshing: old };
  }
  /** 기다려서라도 최신으로 (알림·스크리너) */
  async fresh(symbol: string, base: Base, hot = false): Promise<Mem> {
    const m = this.load(symbol, base);
    return m && !this.stale(m) ? m : this.refresh(symbol, base, hot);
  }
  peek(symbol: string, base: Base) {
    return this.load(symbol, base);
  }
  /**
   * 창고보다 과거에 있는 봉의 시각. 가격은 빼고 시각만 이어진 구간으로 묶어 보관하므로 9년치 1시간봉도 몇 줄이다.
   * until까지 빠짐없이 있으면 그 배열을, 공급원이 주지 않으면 null을 돌려준다.
   */
  async past(symbol: string, base: Base, until: number): Promise<number[] | null> {
    if (isCombo(symbol)) return null;
    const m = this.load(symbol, base),
      to = m?.bars.t[0];
    if (!to) return null;
    if (to <= until) return [];
    const k = `past:${symbol}:${base}`,
      step = BASE_SEC[base],
      old = this.blob<{ from: number; to: number; runs: [number, number][] }>(k, Infinity),
      open = (r: [number, number][]) => r.flatMap(([a, n]) => Array.from({ length: n }, (_, i) => a + i * step)),
      have = old && old.to >= to - step ? open(old.runs).filter((t) => t < to) : [];
    if (old && have.length && old.from <= until) return have;
    const listed = this.load(symbol, '1d')?.bars.t[0];
    if (listed === undefined) return null;
    const r = await fetchTimes(symbol, base, until, have[0] ?? to, listed);
    if (!r) return null;
    const t = [...r.t.filter((x) => x < (have[0] ?? to)), ...have],
      runs: [number, number][] = [];
    for (const x of t) {
      const z = runs.at(-1);
      if (z && z[0] + z[1] * step === x) z[1]++;
      else runs.push([x, 1]);
    }
    this.setBlob(k, { from: r.from, to, runs });
    return t;
  }
  /** 거래일 목록 (그림의 과거 봉 번호를 정확히 세는 데 쓴다) */
  days(symbol: string): number[] | undefined {
    const m = this.load(symbol, '1d');
    if (!m) return;
    const c = calendars[calOf(symbol)];
    return m.bars.t.map((t) => c.dayOf(t));
  }
  /** time이 속한 날의 바로 앞 거래일 종가. 하루의 등락은 24시간 전이 아니라 이 값에서 잰다 */
  prevClose(symbol: string, time: number): number | undefined {
    const b = this.load(symbol, '1d')?.bars;
    if (!b) return;
    const c = calendars[calOf(symbol)],
      d = c.dayOf(time);
    for (let i = b.t.length - 1; i >= 0 && i > b.t.length - 6; i--) {
      const x = c.dayOf(b.t[i]);
      if (x >= d) continue;
      // 창고가 며칠 묵어 바로 앞 거래일이 아니면 모른다고 답한다
      for (let q = x + 1; q < d; q++) if (c.isOpen(q)) return;
      return b.c[i];
    }
  }
  /** 실시간 체결가로 마지막 일봉을 움직인다 */
  touch(symbol: string, price: number, time: number, high?: number, low?: number, vol?: number) {
    const m = this.mem.get(this.key(symbol, '1d'));
    if (!m) return;
    const b = m.bars,
      i = b.t.length - 1,
      c = calendars[calOf(symbol)];
    if (c.dayOf(b.t[i]) !== c.dayOf(time)) return;
    b.c[i] = price;
    b.h[i] = Math.max(b.h[i], price, high ?? price);
    b.l[i] = Math.min(b.l[i], price, low ?? price);
    if (vol) b.v[i] = Math.max(b.v[i], vol);
  }
  blob<T>(k: string, maxAge: number): T | null {
    const r = this.db.prepare('SELECT at,v FROM blobs WHERE k=?').get(k) as { at: number; v: string } | undefined;
    return r && Date.now() - r.at < maxAge ? JSON.parse(r.v) : null;
  }
  setBlob(k: string, v: unknown) {
    this.db
      .prepare('INSERT INTO blobs VALUES(?,?,?) ON CONFLICT(k) DO UPDATE SET at=excluded.at,v=excluded.v')
      .run(k, Date.now(), JSON.stringify(v));
  }
  close() {
    this.db.close();
  }
}
const span = (t: number[]) => {
  const d = t.length ? Math.round((t[t.length - 1] - t[0]) / 86400) : 0;
  return d > 700 ? `최근 약 ${Math.round(d / 365)}년` : d > 60 ? `최근 약 ${Math.round(d / 30)}개월` : `최근 ${d}일`;
};
const mergeEvents = <T extends { t: number }>(a: T[], b: T[]) =>
  [...new Map([...a, ...b].map((x) => [x.t, x])).values()].sort((x, y) => x.t - y.t);
