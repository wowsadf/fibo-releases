import WebSocket from 'ws';
import { calendars, sessionState } from '../shared/calendar.ts';
import { SPECIAL, calOf, codeOf, isCrypto, marketOf } from '../shared/symbols.ts';
import { config, log } from './config.ts';
import { nativeOf, splitPair } from './crypto.ts';
import { koreanMinutes } from './korea.ts';
import { src } from './net.ts';
import { onYahoo, yahooSymbol } from './providers.ts';

export interface Quote {
  symbol: string;
  price: number;
  prev: number;
  /** 시가·고가·저가·거래량은 그날(거래소의 하루) 것일 때만 넣는다. 최근 24시간 값을 넣으면 오늘 일봉이 틀린다 */
  open?: number;
  high?: number;
  low?: number;
  vol?: number;
  /** 거래소에서 이 가격이 만들어진 시각(UTC 초)과 우리가 받은 시각(ms) */
  time: number;
  /** 여러 종목을 계산한 값이면, 장이 열린 종목 가운데 가장 늦은 시세의 시각 */
  oldest?: number;
  at: number;
  state: 'open' | 'pre' | 'post' | 'closed';
  source: string;
  ext?: { price: number };
  error?: string;
}
const num = (x: unknown) => {
  const n = typeof x === 'string' ? +x.replace(/,/g, '') : +(x as number);
  return Number.isFinite(n) ? n : undefined;
};
const perp = (id: string) => id.endsWith('.P');
/** Naver가 시세를 주는 지수: 우리 ID ↔ 네이버 코드 */
const NAVER_INDEX = new Map(
  Object.entries(SPECIAL).flatMap(([id, s]): [string, string][] =>
    s.code.startsWith('naver:')
      ? [[id, s.code.slice(6)]]
      : id === 'IDX:KOSPI' || id === 'IDX:KOSDAQ'
        ? [[id, codeOf(id)]]
        : [],
  ),
);

/** 보고 있는 종목의 현재가를 모은다. 보는 종목은 자주, 목록에만 있는 종목은 천천히, 장이 닫히면 더 천천히. */
export class Live {
  readonly quotes = new Map<string, Quote>();
  private want = new Map<string, boolean>();
  private next = new Map<string, number>();
  private timer: NodeJS.Timeout | null = null;
  private running = false;
  private streams: [(id: string) => boolean, Stream][];
  /** 한국 주식의 공식 종가 (15시 30분). 시간외 거래가 시작되면 현재가와 달라진다 */
  private closes = new Map<string, { day: number; price: number }>();
  onQuote: (q: Quote) => void = () => {};
  /** 실시간 연결이 끊긴 종목들. 다시 이어질 때까지 시세가 오지 않는다 */
  onLost: (ids: string[]) => void = () => {};
  /** 그 시각이 속한 날의 바로 앞 거래일 종가 */
  prevClose: (id: string, time: number) => number | undefined = () => undefined;
  /** 하루에 값이 하나인 자료(금리·경제지표)의 마지막 값과 그 앞의 값 */
  lastDaily: (id: string) => Promise<{ price: number; prev: number; time: number } | null> = async () => null;
  constructor() {
    const native = (v: string) => (id: string) => marketOf(id) === v,
      coin = (
        symbol: string,
        source: string,
        time: number,
        k: { o?: unknown; h?: unknown; l?: unknown; c: unknown; v?: unknown; prev?: unknown },
      ) =>
        this.set({
          symbol,
          price: +(k.c as string),
          prev: this.prevClose(symbol, time) ?? num(k.prev) ?? num(k.o) ?? +(k.c as string),
          open: num(k.o),
          high: num(k.h),
          low: num(k.l),
          vol: num(k.v),
          time,
          source,
        });
    // 오늘의 일봉을 그대로 받는다. 24시간 통계는 오늘의 고가·저가가 아니다
    const binance = (name: string, url: string, tail: string) =>
      new Stream(
        name,
        url,
        (ids) =>
          JSON.stringify({
            method: 'SUBSCRIBE',
            params: ids.map((i) => nativeOf(i).toLowerCase() + '@kline_1d'),
            id: 1,
          }),
        (d) => {
          const k = d.k;
          if (d.e === 'kline') coin(`BINANCE:${d.s}${tail}`, name, Math.floor(d.E / 1000), k);
        },
      );
    const bybit = (kind: string, tail: string) =>
      new Stream(
        'Bybit',
        `wss://stream.bybit.com/v5/public/${kind}`,
        (ids) => JSON.stringify({ op: 'subscribe', args: ids.map((i) => `kline.D.${nativeOf(i)}`) }),
        (d) => {
          const k = d.data?.[0];
          if (k && d.topic?.startsWith('kline.D.'))
            coin(`BYBIT:${d.topic.slice(8)}${tail}`, 'Bybit', Math.floor(k.timestamp / 1000), {
              o: k.open,
              h: k.high,
              l: k.low,
              c: k.close,
              v: k.volume,
            });
        },
        '{"op":"ping"}',
      );
    const korean = (market: string, name: string, url: string) =>
      new Stream(
        name,
        url,
        (ids) => JSON.stringify([{ ticket: 'fibo' }, { type: 'ticker', codes: ids.map(nativeOf) }]),
        (d) => {
          if (d.type !== 'ticker') return;
          const [q, c] = d.code.split('-');
          coin(`${market}:${c}${q}`, name, Math.floor((d.trade_timestamp ?? Date.now()) / 1000), {
            o: d.opening_price,
            h: d.high_price,
            l: d.low_price,
            c: d.trade_price,
            v: d.acc_trade_volume,
            prev: d.prev_closing_price,
          });
        },
        '',
        true,
      );
    this.streams = [
      [(id) => native('BINANCE')(id) && !perp(id), binance('Binance', 'wss://stream.binance.com:9443/ws', '')],
      [(id) => native('BINANCE')(id) && perp(id), binance('Binance 선물', 'wss://fstream.binance.com/market/ws', '.P')],
      [native('UPBIT'), korean('UPBIT', 'Upbit', 'wss://api.upbit.com/websocket/v1')],
      [native('BITHUMB'), korean('BITHUMB', 'Bithumb', 'wss://ws-api.bithumb.com/websocket/v1')],
      [(id) => native('BYBIT')(id) && !perp(id), bybit('spot', '')],
      [(id) => native('BYBIT')(id) && perp(id), bybit('linear', '.P')],
      [
        native('OKX'),
        new Stream(
          'OKX',
          'wss://ws.okx.com/ws/v5/business',
          (ids) =>
            JSON.stringify({
              op: 'subscribe',
              args: ids.map((i) => ({ channel: 'candle1Dutc', instId: nativeOf(i) })),
            }),
          (d) => {
            const k = d.data?.[0],
              [b, q, p] = String(d.arg?.instId ?? '').split('-');
            if (k)
              coin(`OKX:${b}${q}${p ? '.P' : ''}`, 'OKX', Math.floor(Date.now() / 1000), {
                o: k[1],
                h: k[2],
                l: k[3],
                c: k[4],
                v: p ? k[6] : k[5],
              });
          },
          'ping',
        ),
      ],
      [
        native('COINBASE'),
        new Stream(
          'Coinbase',
          'wss://ws-feed.exchange.coinbase.com',
          (ids) => JSON.stringify({ type: 'subscribe', product_ids: ids.map(nativeOf), channels: ['ticker'] }),
          (d) => {
            if (d.type === 'ticker')
              coin(`COINBASE:${d.product_id.replace('-', '')}`, 'Coinbase', Math.floor(Date.parse(d.time) / 1000), {
                c: d.price,
                prev: d.open_24h,
              });
          },
        ),
      ],
    ];
    for (const [, s] of this.streams) s.onDrop = (ids) => this.onLost(ids);
  }
  private streamed = (id: string) => this.streams.some(([is]) => is(id));
  /** focus=true는 차트에 떠 있거나 알림이 걸린 종목 */
  watch(list: Map<string, boolean>) {
    for (const [s, f] of list) if (!this.want.has(s) || (f && !this.want.get(s))) this.next.set(s, 0);
    this.want = list;
    const ids = [...list.keys()].filter((id) => !isCrypto(id) || splitPair(codeOf(id)));
    for (const [is, st] of this.streams) st.set(ids.filter(is));
    this.kick(0);
  }
  private set(q: Omit<Quote, 'at' | 'state'> & { state?: Quote['state'] }) {
    if (!Number.isFinite(q.price) || (q.price <= 0 && calOf(q.symbol) !== 'data')) return;
    const old = this.quotes.get(q.symbol),
      cal = calendars[calOf(q.symbol)],
      x: Quote = { ...q, at: Date.now(), state: q.state ?? sessionState(cal, Date.now() / 1000) };
    // 중간 서버에 남아 있던 옛 답이 늦게 오면 버린다. 값이 뒤로 갔다 오면 알림이 잘못 울린다
    if (old && !old.error && x.time < old.time && old.time < Date.now() / 1000 + 60) return;
    this.quotes.set(q.symbol, x);
    if (
      !old ||
      old.price !== x.price ||
      old.state !== x.state ||
      old.time !== x.time ||
      old.error ||
      old.ext?.price !== x.ext?.price ||
      old.vol !== x.vol
    )
      this.onQuote(x);
  }
  private fail(ids: string[], error: string) {
    for (const s of ids) {
      const q = this.quotes.get(s);
      if (q && q.error !== error) {
        q.error = error;
        this.onQuote(q);
      }
    }
  }
  private kick(ms: number) {
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => this.poll(), ms);
    this.timer.unref?.();
  }
  private async poll() {
    if (this.running || config.offline) return;
    this.running = true;
    try {
      const now = Date.now(),
        due = [...this.want].filter(([s]) => !this.streamed(s) && (this.next.get(s) ?? 0) <= now),
        by = new Map<string, string[]>();
      for (const [s, f] of due) {
        const st = sessionState(calendars[calOf(s)], now / 1000),
          m = marketOf(s),
          kind = isCrypto(s)
            ? m
            : m === 'KR'
              ? 'kr'
              : NAVER_INDEX.has(s)
                ? NAVER_INDEX.get(s)!.startsWith('.')
                  ? 'world'
                  : 'index'
                : onYahoo(s)
                  ? 'yahoo'
                  : calOf(s) === 'data'
                    ? 'daily'
                    : '';
        this.next.set(
          s,
          now +
            (kind === 'daily' || !kind
              ? 30 * 60e3
              : st === 'open'
                ? f
                  ? 4000
                  : 15000
                : st === 'closed'
                  ? 180000
                  : f
                    ? 10000
                    : 40000),
        );
        if (kind) by.set(kind, [...(by.get(kind) ?? []), s]);
      }
      const chunk = <T>(a: T[], n: number) =>
        Array.from({ length: Math.ceil(a.length / n) }, (_, i) => a.slice(i * n, i * n + n));
      await Promise.all(
        [...by].flatMap(([kind, ids]) =>
          kind === 'yahoo'
            ? chunk(ids, 20).map((c) => this.yahoo(c))
            : kind === 'kr'
              ? chunk(ids, 30).map((c) => this.naver(c, 'domestic/stock'))
              : kind === 'index'
                ? [this.naver(ids, 'domestic/index')]
                : kind === 'world'
                  ? [this.naver(ids, 'worldstock/index')]
                  : kind === 'daily'
                    ? ids.map((id) => this.daily(id))
                    : this.coins(kind, ids),
        ),
      );
    } finally {
      this.running = false;
      const t = Math.min(...[...this.want.keys()].map((s) => this.next.get(s) ?? Infinity));
      this.kick(Math.max(500, Math.min(30000, t - Date.now())));
    }
  }
  private async daily(id: string) {
    try {
      const d = await this.lastDaily(id);
      if (d) this.set({ symbol: id, ...d, source: '하루 한 번 발표', state: 'closed' });
    } catch (e) {
      this.fail([id], (e as Error).message);
    }
  }
  /** 실시간 연결 대신 몇 초마다 현재가를 묻는 거래소 */
  private coins(market: string, ids: string[]): Promise<void>[] {
    const now = Math.floor(Date.now() / 1000),
      put = (id: string, c: unknown, prev: unknown, time = now, source = market) => {
        const price = num(c);
        if (price !== undefined)
          this.set({ symbol: id, price, prev: this.prevClose(id, time) ?? num(prev) ?? price, time, source });
      },
      each = (f: (id: string, n: string) => Promise<void>) =>
        ids.map((id) => f(id, nativeOf(id)).catch((e) => this.fail([id], (e as Error).message))),
      o = { hot: true, timeout: 8000 };
    switch (market) {
      case 'BITSTAMP':
        return each(async (id, n) => {
          const d = await src.bitstamp.json(`https://www.bitstamp.net/api/v2/ticker/${n}/`, o);
          put(id, d.last, d.open_24, +d.timestamp, 'Bitstamp');
        });
      case 'KRAKEN':
        return each(async (id, n) => {
          const d = await src.kraken.json(`https://api.kraken.com/0/public/Ticker?pair=${n}`, o),
            r = Object.values<any>(d?.result ?? {})[0];
          if (r) put(id, r.c[0], r.o, now, 'Kraken');
        });
      case 'BITFINEX':
        return [
          (async () => {
            const map = new Map(ids.map((id) => [nativeOf(id), id])),
              d = await src.bitfinex.json(
                `https://api-pub.bitfinex.com/v2/tickers?symbols=${[...map.keys()].map(encodeURIComponent).join(',')}`,
                o,
              );
            for (const r of Array.isArray(d) ? d : [])
              if (map.has(r[0])) put(map.get(r[0])!, r[7], r[7] - r[5], now, 'Bitfinex');
          })().catch((e) => this.fail(ids, (e as Error).message)),
        ];
      case 'BITGET':
        return each(async (id, n) => {
          const p = perp(id),
            d = await src.bitget.json(
              `https://api.bitget.com/api/v2/${p ? 'mix/market/ticker' : 'spot/market/tickers'}?symbol=${n}${p ? '&productType=usdt-futures' : ''}`,
              o,
            ),
            r = d?.data?.[0];
          if (r) put(id, r.lastPr, r.open ?? r.open24h, Math.floor(+r.ts / 1000), 'Bitget');
        });
      case 'GATE':
        return each(async (id, n) => {
          const r = (await src.gate.json(`https://api.gateio.ws/api/v4/spot/tickers?currency_pair=${n}`, o))?.[0];
          if (r) put(id, r.last, +r.last / (1 + +r.change_percentage / 100), now, 'Gate');
        });
      case 'KUCOIN':
        return each(async (id, n) => {
          const r = (await src.kucoin.json(`https://api.kucoin.com/api/v1/market/stats?symbol=${n}`, o))?.data;
          if (r) put(id, r.last, +r.last - +r.changePrice, Math.floor(r.time / 1000), 'KuCoin');
        });
      case 'MEXC':
        return each(async (id, n) => {
          const r = await src.mexc.json(`https://api.mexc.com/api/v3/ticker/24hr?symbol=${n}`, o);
          put(id, r.lastPrice, r.openPrice, Math.floor((r.closeTime ?? Date.now()) / 1000), 'MEXC');
        });
    }
    return [];
  }
  private async yahoo(ids: string[]) {
    try {
      // 같은 주소로 물으면 중간 서버가 최대 5분 전의 답을 돌려줄 때가 있다(9번 중 3번). 주소에 시각을 붙여 새로 묻는다
      const map = new Map(ids.map((i) => [yahooSymbol(i), i])),
        j = await src.yahoo.json(
          `https://query1.finance.yahoo.com/v7/finance/spark?range=1d&interval=5m&symbols=${[...map.keys()].map(encodeURIComponent).join(',')}&_=${Math.floor(Date.now() / 1000)}`,
          { hot: true, timeout: 8000 },
        );
      for (const r of j?.spark?.result ?? []) {
        const m = r.response?.[0]?.meta,
          id = map.get(r.symbol);
        if (!m || !id) continue;
        const cal = calendars[calOf(id)],
          st = sessionState(cal, Date.now() / 1000),
          full = num(m.fulldayPrice),
          price = num(m.regularMarketPrice),
          // 환율·선물은 하루가 바뀌는 시각이 Yahoo와 달라 하루의 고가·저가를 쓰지 않는다
          same = !['fx', 'fut'].includes(cal.id);
        if (price === undefined) continue;
        this.set({
          symbol: id,
          price,
          prev: this.prevClose(id, m.regularMarketTime) ?? num(m.previousClose) ?? num(m.chartPreviousClose) ?? price,
          high: same ? num(m.regularMarketDayHigh) : undefined,
          low: same ? num(m.regularMarketDayLow) : undefined,
          vol: same ? num(m.regularMarketVolume) : undefined,
          time: m.regularMarketTime,
          source: 'Yahoo Finance',
          state: st,
          ext: marketOf(id) === 'US' && st !== 'open' && full && full !== price ? { price: full } : undefined,
        });
      }
    } catch (e) {
      this.fail(ids, (e as Error).message);
    }
  }
  private async naver(ids: string[], kind: 'domestic/stock' | 'domestic/index' | 'worldstock/index') {
    try {
      const stock = kind === 'domestic/stock',
        map = new Map(ids.map((id) => [stock ? codeOf(id) : NAVER_INDEX.get(id)!, id])),
        j = await src.naver.json(
          `https://polling.finance.naver.com/api/realtime/${kind}/${[...map.keys()].join(',')}`,
          {
            hot: true,
            timeout: 8000,
          },
        );
      await Promise.all(
        (j?.datas ?? []).map(async (d: any) => {
          const id = map.get(d.itemCode ?? d.reutersCode ?? d.symbolCode),
            now = num(d.closePrice),
            ch = num(d.compareToPreviousClosePrice) ?? 0;
          if (now === undefined || !id) return;
          const down = ['4', '5'].includes(d.compareToPreviousPrice?.code),
            time = Math.floor(Date.parse(d.localTradedAt) / 1000),
            base = {
              symbol: id,
              prev: now - (down ? -Math.abs(ch) : Math.abs(ch)),
              time,
              source: '네이버 금융',
            },
            day = calendars.kr.dayOf(time),
            [reg] = calendars.kr.segments(day, false);
          // 15시 40분부터는 시간외 거래의 가격이다. 그날의 종가와 섞지 않는다
          if (stock && time >= reg.end) {
            const close = time < reg.end + 600 ? now : await this.official(id, day);
            if (close !== undefined) {
              this.closes.set(id, { day, price: close });
              this.set({ ...base, price: close, ext: close !== now ? { price: now } : undefined, time: reg.end });
              return;
            }
          }
          this.set({
            ...base,
            price: now,
            open: num(d.openPrice),
            high: stock && time >= reg.end ? undefined : num(d.highPrice),
            low: stock && time >= reg.end ? undefined : num(d.lowPrice),
            vol: stock ? num(d.accumulatedTradingVolume) : undefined,
          });
        }),
      );
    } catch (e) {
      this.fail(ids, (e as Error).message);
    }
  }
  /** 그날 15시 30분의 공식 종가 */
  private async official(id: string, day: number): Promise<number | undefined> {
    const c = this.closes.get(id);
    if (c?.day === day) return c.price;
    const [g] = calendars.kr.segments(day, false),
      b = await koreanMinutes(`item/${codeOf(id)}`, '60m', g.start, true).catch(() => null),
      i = b ? b.t.findLastIndex((t) => t >= g.start && t < g.end) : -1;
    return b && i >= 0 ? b.c[i] : undefined;
  }
  status() {
    return this.streams
      .map(([, s]) => s)
      .filter((s) => s.active)
      .map((s) => ({ name: s.name + ' 실시간', connected: s.ok, since: s.since }));
  }
  stop() {
    if (this.timer) clearTimeout(this.timer);
    for (const [, s] of this.streams) s.set([]);
  }
}
/** 끊기면 스스로 다시 붙는 웹소켓. 45초 동안 아무 소식이 없으면 죽은 연결로 보고 새로 연결한다. */
export class Stream {
  readonly name: string;
  private url: string;
  private sub: (ids: string[]) => string;
  private msg: (d: any) => void;
  private ids: string[] = [];
  private ws: WebSocket | null = null;
  private tries = 0;
  private last = 0;
  private timer: NodeJS.Timeout | null = null;
  ok = false;
  since = 0;
  onDrop: (ids: string[]) => void = () => {};
  private ping: string;
  private swap: boolean;
  /** ping은 20초마다 보내야 연결을 유지해 주는 거래소용, swap은 구독 목록을 다시 보내면 통째로 바뀌는 거래소 */
  constructor(
    name: string,
    url: string,
    sub: (ids: string[]) => string,
    msg: (d: any) => void,
    ping = '',
    swap = false,
  ) {
    this.ping = ping;
    this.swap = swap;
    this.name = name;
    this.url = url;
    this.sub = sub;
    this.msg = msg;
  }
  get active() {
    return this.ids.length > 0;
  }
  set(ids: string[]) {
    const s = [...ids].sort();
    if (s.join() === this.ids.join()) return;
    this.ids = s;
    if (!s.length) {
      this.close();
      return;
    }
    if (this.ws?.readyState === WebSocket.OPEN && this.swap) this.ws.send(this.sub(s));
    else this.connect();
  }
  private close() {
    if (this.timer) clearTimeout(this.timer);
    const w = this.ws;
    this.ws = null;
    this.ok = false;
    if (w) {
      w.removeAllListeners();
      w.on('error', () => {});
      w.terminate();
    }
  }
  private connect() {
    if (config.offline) return;
    this.close();
    const w = new WebSocket(this.url, { handshakeTimeout: 8000 });
    this.ws = w;
    this.last = Date.now();
    w.on('open', () => {
      this.ok = true;
      this.since = Date.now();
      w.send(this.sub(this.ids));
    });
    w.on('message', (d) => {
      this.last = Date.now();
      try {
        this.msg(JSON.parse(d.toString()));
      } catch {
        /* 해석할 수 없는 한 건은 버린다 */
      }
    });
    // 거래가 뜸해도 거래소가 보내는 ping이 오면 살아 있는 연결이다
    w.on('ping', () => (this.last = Date.now()));
    const again = () => {
      if (this.ws !== w) return;
      // 이어지자마자 끊는 거래소를 쉬지 않고 두드리지 않는다. 한동안 이어져 있었을 때만 처음부터 다시 센다
      if (this.ok && Date.now() - this.since > 10e3) this.tries = 0;
      this.onDrop(this.ids);
      this.ok = false;
      this.ws = null;
      this.since = Date.now();
      const ms = Math.min(30000, 500 * 2 ** this.tries++) * (0.7 + Math.random() * 0.6);
      this.timer = setTimeout(() => this.connect(), ms);
    };
    w.on('close', again);
    w.on('error', (e) => {
      if (this.tries < 2) log(this.name, '실시간 연결 오류', e);
      again();
    });
    let n = 0;
    const beat = setInterval(() => {
      if (this.ws !== w) return clearInterval(beat);
      if (this.ping && ++n % 4 === 0 && w.readyState === WebSocket.OPEN) w.send(this.ping);
      if (Date.now() - this.last > 45000) {
        clearInterval(beat);
        w.terminate();
        again();
      }
    }, 5000);
    beat.unref();
  }
}
