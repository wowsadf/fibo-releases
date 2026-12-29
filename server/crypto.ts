import { VENUES, codeOf, marketOf } from '../shared/symbols.ts';
import { sanitize } from '../shared/bars.ts';
import { BASE_SEC, type Base, type Fetched } from './base.ts';
import { HttpError, Source, src } from './net.ts';

/** 봉 한 줄: 시작 시각(UTC 초), 시가, 고가, 저가, 종가, 거래량 */
type Row = [number, number, number, number, number, number];
export interface Listing {
  /** TradingView와 같은 표기. 무기한 선물은 끝에 .P */
  code: string;
  base: string;
  quote: string;
  /** 하루 거래대금 (정렬에만 쓴다) */
  value: number;
}
interface Venue {
  src: Source;
  /** 한 번에 받는 봉 수 */
  max: number;
  /** 무기한 선물 일봉처럼 한 번에 더 적게 주는 경우 */
  less?: (perp: boolean, b: Base) => number | undefined;
  /** 처음 받을 때 몇 봉까지 과거로 가는가. 일봉은 상장부터 전부 */
  keep: number;
  /** 더 과거를 달라고 할 수 있는가 */
  past: boolean;
  native(base: string, quote: string, perp: boolean): string;
  page(native: string, perp: boolean, b: Base, from: number, to: number, hot: boolean): Promise<Row[]>;
  list(): Promise<Listing[]>;
}
const QUOTES =
  /^(.+?)(USDT|USDC|FDUSD|RLUSD|USD1|KRW|EURI|EUR|GBP|JPY|TRY|BRL|AUD|CAD|CHF|MXN|IDR|PLN|USDE|USDS|USD|BTC|ETH|BNB|SOL|U)$/;
/** "BTCUSDT.P" → 기준 코인, 통화, 무기한 여부 */
export function splitPair(code: string): { base: string; quote: string; perp: boolean } | null {
  const perp = code.endsWith('.P'),
    m = QUOTES.exec(perp ? code.slice(0, -2) : code);
  return m ? { base: m[1], quote: m[2], perp } : null;
}
const n = Number,
  ms = (t: number) => Math.round(t * 1000),
  iso = (t: number) => new Date(t * 1000).toISOString().slice(0, 19);
const pick = (r: any[], i: number[]): Row => [n(r[0]), n(r[i[0]]), n(r[i[1]]), n(r[i[2]]), n(r[i[3]]), n(r[i[4]])];
const sec = (r: Row): Row => {
  r[0] = Math.round(r[0] / 1000);
  return r;
};
const list = (x: unknown): any[] => (Array.isArray(x) ? x : []);

/** Upbit과 Bithumb은 같은 모양의 API를 쓴다. 거래가 없던 봉은 빠져서 온다 */
const korean = (s: Source, host: string, kst: boolean): Venue => ({
  src: s,
  max: 200,
  keep: 2400,
  past: true,
  native: (b, q) => `${q}-${b}`,
  async page(m, _, b, from, to, hot) {
    const path = b === '1d' ? 'days' : `minutes/${BASE_SEC[b] / 60}`,
      // Bithumb은 to를 한국 시각으로 읽는다
      end = kst ? iso(to + 32400) : iso(to) + 'Z',
      j = await s.json(`${host}/v1/candles/${path}?market=${m}&count=200&to=${end}`, { hot, timeout: 60000 });
    return list(j)
      .map((r): Row => [
        Date.parse(r.candle_date_time_utc + 'Z') / 1000,
        r.opening_price,
        r.high_price,
        r.low_price,
        r.trade_price,
        r.candle_acc_trade_volume,
      ])
      .filter((r) => r[0] >= from && r[0] < to);
  },
  async list() {
    return list(await s.json(`${host}/v1/market/all`)).map((m) => {
      const [quote, base] = m.market.split('-');
      return { code: base + quote, base, quote, value: 0 };
    });
  },
});
const G = (a: string[]) =>
  Object.fromEntries((['1m', '5m', '15m', '30m', '60m', '1d'] as Base[]).map((b, i) => [b, a[i]])) as Record<
    Base,
    string
  >;
const g1 = G(['1m', '5m', '15m', '30m', '1h', '1d']);

export const venues: Record<string, Venue> = {
  BINANCE: {
    src: src.binance,
    max: 1000,
    keep: 20000,
    past: true,
    native: (b, q) => b + q,
    async page(s, perp, b, from, to, hot) {
      const host = perp ? 'https://fapi.binance.com/fapi/v1' : 'https://api.binance.com/api/v3',
        S = perp ? src.binanceF : src.binance;
      return list(
        await S.json(
          `${host}/klines?symbol=${s}&interval=${g1[b]}&startTime=${ms(from)}&endTime=${ms(to) - 1}&limit=1000`,
          { hot },
        ),
      ).map((r) => sec(pick(r, [1, 2, 3, 4, 5])));
    },
    async list() {
      const [a, t, f, ft] = await Promise.all([
        src.binance.json('https://api.binance.com/api/v3/exchangeInfo?permissions=SPOT&showPermissionSets=false', {
          timeout: 30000,
        }),
        src.binance.json('https://api.binance.com/api/v3/ticker/24hr?type=MINI', { timeout: 30000 }),
        src.binanceF.json('https://fapi.binance.com/fapi/v1/exchangeInfo', { timeout: 30000 }).catch(() => null),
        src.binanceF.json('https://fapi.binance.com/fapi/v1/ticker/24hr', { timeout: 30000 }).catch(() => []),
      ]);
      const v = new Map(list(t).map((x) => [x.symbol, x])),
        fv = new Map(list(ft).map((x) => [x.symbol, +x.quoteVolume]));
      return [
        ...list(a?.symbols)
          .filter((x) => x.status === 'TRADING')
          .map((x) => ({
            code: x.symbol,
            base: x.baseAsset,
            quote: x.quoteAsset,
            value: /^USD|^FDUSD/.test(x.quoteAsset) ? +(v.get(x.symbol)?.quoteVolume ?? 0) : 0,
          })),
        ...list(f?.symbols)
          .filter((x) => x.status === 'TRADING' && /PERPETUAL/.test(x.contractType))
          .map((x) => ({
            code: x.symbol + '.P',
            base: x.baseAsset,
            quote: x.quoteAsset,
            value: fv.get(x.symbol) ?? 0,
          })),
      ];
    },
  },
  UPBIT: korean(src.upbit, 'https://api.upbit.com', false),
  BITHUMB: korean(src.bithumb, 'https://api.bithumb.com', true),
  BYBIT: {
    src: src.bybit,
    max: 1000,
    keep: 20000,
    past: true,
    native: (b, q) => b + q,
    async page(s, perp, b, from, to, hot) {
      const iv = G(['1', '5', '15', '30', '60', 'D'])[b],
        u = `https://api.bybit.com/v5/market/kline?category=${perp ? 'linear' : 'spot'}&symbol=${s}&interval=${iv}&start=${ms(from)}&end=${ms(to) - 1}&limit=1000`;
      let j = await src.bybit.json(u, { hot });
      // 요청이 많다(10006), 잠시 안 된다(10016)는 답이 정상 응답(200)으로 온다. 잠깐 쉬었다가 다시 묻는다
      for (let i = 1; [10006, 10016].includes(j?.retCode) && i < 5; i++) {
        await new Promise((r) => setTimeout(r, 900 * i));
        j = await src.bybit.json(u, { hot });
      }
      if (j?.retCode) throw new Error(`Bybit: ${String(j.retMsg).slice(0, 80)}`);
      return list(j?.result?.list).map((r) => sec(pick(r, [1, 2, 3, 4, 5])));
    },
    async list() {
      const [s, l] = await Promise.all(
        ['spot', 'linear'].map((c) => src.bybit.json(`https://api.bybit.com/v5/market/tickers?category=${c}`)),
      );
      const f = (j: any, p: string): Listing[] =>
        list(j?.result?.list).flatMap((x) => {
          const m = splitPair(x.symbol);
          return m && !/-/.test(x.symbol) && !/PERP$/.test(x.symbol)
            ? [{ code: x.symbol + p, base: m.base, quote: m.quote, value: +x.turnover24h }]
            : [];
        });
      return [...f(s, ''), ...f(l, '.P')];
    },
  },
  OKX: {
    src: src.okx,
    max: 300,
    keep: 6000,
    past: true,
    native: (b, q, perp) => `${b}-${q}${perp ? '-SWAP' : ''}`,
    async page(s, perp, b, from, to, hot) {
      const j = await src.okx.json(
        `https://www.okx.com/api/v5/market/history-candles?instId=${s}&bar=${G(['1m', '5m', '15m', '30m', '1H', '1Dutc'])[b]}&after=${ms(to)}&before=${ms(from) - 1}&limit=300`,
        { hot },
      );
      if (j?.code !== '0') throw new Error(`OKX: ${String(j?.msg).slice(0, 80)}`);
      return list(j.data).map((r) => sec(pick(r, [1, 2, 3, 4, perp ? 6 : 5])));
    },
    async list() {
      const [s, w] = await Promise.all(
        ['SPOT', 'SWAP'].map((t) => src.okx.json(`https://www.okx.com/api/v5/market/tickers?instType=${t}`)),
      );
      return [...list(s?.data), ...list(w?.data)].flatMap((x) => {
        const [b, q, p] = x.instId.split('-');
        return p && (p !== 'SWAP' || q === 'USD')
          ? []
          : [{ code: b + q + (p ? '.P' : ''), base: b, quote: q, value: +x.volCcy24h * (p ? +x.last : 1) }];
      });
    },
  },
  COINBASE: {
    src: src.coinbase,
    max: 300,
    keep: 5400,
    past: true,
    native: (b, q) => `${b}-${q}`,
    async page(s, _, b, from, to, hot) {
      const get = async (g: number, a: number, z: number) =>
        list(
          await src.coinbase.json(
            `https://api.exchange.coinbase.com/products/${s}/candles?granularity=${g}&start=${iso(a)}Z&end=${iso(z - 1)}Z`,
            { hot },
          ),
        )
          .map((r) => pick(r, [3, 2, 1, 4, 5]))
          .filter((r) => r[0] >= a && r[0] < z);
      if (b !== '30m') return get(BASE_SEC[b], from, to);
      // 30분봉은 주지 않으므로 15분봉 두 개를 합친다
      const mid = from + Math.ceil((to - from) / 2 / 1800) * 1800,
        r = (await Promise.all([get(900, from, mid), mid < to ? get(900, mid, to) : []])).flat(),
        m = new Map<number, Row>();
      for (const x of r.sort((p, q) => p[0] - q[0])) {
        const k = Math.floor(x[0] / 1800) * 1800,
          o = m.get(k);
        if (!o) m.set(k, [k, x[1], x[2], x[3], x[4], x[5]]);
        else m.set(k, [k, o[1], Math.max(o[2], x[2]), Math.min(o[3], x[3]), x[4], o[5] + x[5]]);
      }
      return [...m.values()];
    },
    async list() {
      return list(await src.coinbase.json('https://api.exchange.coinbase.com/products'))
        .filter((x) => x.status === 'online' && !x.trading_disabled)
        .map((x) => ({
          code: x.base_currency + x.quote_currency,
          base: x.base_currency,
          quote: x.quote_currency,
          value: 0,
        }));
    },
  },
  BITSTAMP: {
    src: src.bitstamp,
    max: 1000,
    keep: 20000,
    past: true,
    native: (b, q) => (b + q).toLowerCase(),
    async page(s, _, b, from, to, hot) {
      const j = await src.bitstamp.json(
        `https://www.bitstamp.net/api/v2/ohlc/${s}/?step=${BASE_SEC[b]}&limit=1000&start=${Math.floor(from)}&end=${Math.floor(to) - 1}`,
        { hot },
      );
      return list(j?.data?.ohlc).map((r) => [n(r.timestamp), n(r.open), n(r.high), n(r.low), n(r.close), n(r.volume)]);
    },
    async list() {
      return list(await src.bitstamp.json('https://www.bitstamp.net/api/v2/trading-pairs-info/'))
        .filter((x) => x.trading === 'Enabled')
        .map((x) => {
          const [base, quote] = x.name.split('/');
          return { code: base + quote, base, quote, value: 0 };
        });
    },
  },
  KRAKEN: {
    src: src.kraken,
    max: 720,
    keep: 720,
    past: false,
    native: (b, q) => (b === 'BTC' ? 'XBT' : b === 'DOGE' ? 'XDG' : b) + (q === 'BTC' ? 'XBT' : q),
    async page(s, _, b, from, to, hot) {
      const j = await src.kraken.json(
        `https://api.kraken.com/0/public/OHLC?pair=${s}&interval=${BASE_SEC[b] / 60}&since=${Math.floor(from) - 1}`,
        { hot },
      );
      if (j?.error?.length) throw new Error(`Kraken: ${String(j.error[0]).slice(0, 80)}`);
      const r = Object.entries(j?.result ?? {}).find(([k]) => k !== 'last')?.[1];
      return list(r)
        .map((x) => pick(x, [1, 2, 3, 4, 6]))
        .filter((x) => x[0] >= from && x[0] < to);
    },
    async list() {
      const j = await src.kraken.json('https://api.kraken.com/0/public/AssetPairs', { timeout: 20000 });
      const nice = (x: string) => (x === 'XBT' ? 'BTC' : x === 'XDG' ? 'DOGE' : x);
      return Object.values<any>(j?.result ?? {})
        .filter((x) => x.status === 'online' && x.wsname)
        .map((x) => {
          const [b, q] = x.wsname.split('/').map(nice);
          return { code: b + q, base: b, quote: q, value: 0 };
        });
    },
  },
  BITFINEX: {
    src: src.bitfinex,
    max: 10000,
    keep: 20000,
    past: true,
    native: (b, q) => {
      const c = q === 'USDT' ? 'UST' : q;
      return `t${b}${b.length > 3 || c.length > 3 ? ':' : ''}${c}`;
    },
    async page(s, _, b, from, to, hot) {
      return list(
        await src.bitfinex.json(
          `https://api-pub.bitfinex.com/v2/candles/trade:${G(['1m', '5m', '15m', '30m', '1h', '1D'])[b]}:${s}/hist?start=${ms(from)}&end=${ms(to) - 1}&limit=10000&sort=1`,
          { hot, timeout: 30000 },
        ),
      ).map((r) => sec(pick(r, [1, 3, 4, 2, 5])));
    },
    async list() {
      const j = await src.bitfinex.json('https://api-pub.bitfinex.com/v2/conf/pub:list:pair:exchange');
      return list(j?.[0]).flatMap((p: string) => {
        const [b, q0] = p.includes(':') ? p.split(':') : [p.slice(0, -3), p.slice(-3)],
          q = q0 === 'UST' ? 'USDT' : q0;
        return /^TEST/.test(p) || !/^(USD|USDT|EUR|GBP|JPY|BTC|ETH)$/.test(q)
          ? []
          : [{ code: b + q, base: b, quote: q, value: 0 }];
      });
    },
  },
  BITGET: {
    src: src.bitget,
    max: 200,
    keep: 4000,
    less: (perp, b) => (perp && b === '1d' ? 90 : undefined),
    past: true,
    native: (b, q) => b + q,
    async page(s, perp, b, from, to, hot) {
      const iv = perp
          ? G(['1m', '5m', '15m', '30m', '1H', '1Dutc'])[b]
          : G(['1min', '5min', '15min', '30min', '1h', '1Dutc'])[b],
        // 지나간 봉을 주는 주소는 지금 만들어지고 있는 봉을 빼고 준다
        now = to > Date.now() / 1000,
        j = await src.bitget.json(
          `https://api.bitget.com/api/v2/${perp ? 'mix' : 'spot'}/market/${now ? 'candles' : 'history-candles'}?symbol=${s}${perp ? '&productType=usdt-futures' : ''}&granularity=${iv}&startTime=${ms(from)}&endTime=${ms(to)}&limit=200`,
          { hot },
        );
      return list(j?.data)
        .map((r) => sec(pick(r, [1, 2, 3, 4, 5])))
        .filter((r) => r[0] >= from && r[0] < to);
    },
    async list() {
      const [s, p] = await Promise.all([
          src.bitget.json('https://api.bitget.com/api/v2/spot/market/tickers'),
          src.bitget.json('https://api.bitget.com/api/v2/mix/market/tickers?productType=usdt-futures'),
        ]),
        f = (j: any, x: string, k: string) =>
          list(j?.data).flatMap((r) => {
            const m = splitPair(r.symbol);
            return m ? [{ code: r.symbol + x, base: m.base, quote: m.quote, value: +r[k] }] : [];
          });
      return [...f(s, '', 'usdtVolume'), ...f(p, '.P', 'usdtVolume')];
    },
  },
  GATE: {
    src: src.gate,
    max: 990,
    // 1만 봉보다 과거는 거절한다
    keep: 9900,
    past: false,
    native: (b, q) => `${b}_${q}`,
    async page(s, _, b, from, to, hot) {
      return list(
        await src.gate.json(
          `https://api.gateio.ws/api/v4/spot/candlesticks?currency_pair=${s}&interval=${g1[b]}&from=${Math.floor(from)}&to=${Math.floor(to) - 1}`,
          { hot },
        ),
      ).map((r) => pick(r, [5, 3, 4, 2, 6]));
    },
    async list() {
      return list(await src.gate.json('https://api.gateio.ws/api/v4/spot/tickers', { timeout: 20000 })).map((x) => {
        const [base, quote] = x.currency_pair.split('_');
        return { code: base + quote, base, quote, value: +x.quote_volume };
      });
    },
  },
  KUCOIN: {
    src: src.kucoin,
    max: 1500,
    keep: 12000,
    past: true,
    native: (b, q) => `${b}-${q}`,
    async page(s, _, b, from, to, hot) {
      const j = await src.kucoin.json(
        `https://api.kucoin.com/api/v1/market/candles?type=${G(['1min', '5min', '15min', '30min', '1hour', '1day'])[b]}&symbol=${s}&startAt=${Math.floor(from)}&endAt=${Math.floor(to)}`,
        { hot },
      );
      if (j?.code !== '200000') throw new Error(`KuCoin: ${String(j?.msg).slice(0, 80)}`);
      return list(j.data)
        .map((r) => pick(r, [1, 3, 4, 2, 5]))
        .filter((r) => r[0] >= from && r[0] < to);
    },
    async list() {
      const j = await src.kucoin.json('https://api.kucoin.com/api/v1/market/allTickers', { timeout: 20000 });
      return list(j?.data?.ticker).map((x) => {
        const [base, quote] = x.symbol.split('-');
        return { code: base + quote, base, quote, value: +x.volValue };
      });
    },
  },
  MEXC: {
    src: src.mexc,
    max: 500,
    keep: 10000,
    past: true,
    native: (b, q) => b + q,
    async page(s, _, b, from, to, hot) {
      return list(
        await src.mexc.json(
          `https://api.mexc.com/api/v3/klines?symbol=${s}&interval=${G(['1m', '5m', '15m', '30m', '60m', '1d'])[b]}&startTime=${ms(from)}&endTime=${ms(to) - 1}&limit=500`,
          { hot },
        ),
      ).map((r) => sec(pick(r, [1, 2, 3, 4, 5])));
    },
    async list() {
      return list(await src.mexc.json('https://api.mexc.com/api/v3/ticker/24hr', { timeout: 20000 })).flatMap((x) => {
        const m = splitPair(x.symbol);
        return m && +x.quoteVolume > 0 ? [{ code: x.symbol, base: m.base, quote: m.quote, value: +x.quoteVolume }] : [];
      });
    },
  },
};

function find(id: string) {
  const v = venues[marketOf(id)],
    p = splitPair(codeOf(id));
  if (!v || !p) throw new Error('코인 종목 이름이 올바르지 않습니다. 예: BTCUSDT');
  if (p.perp && !VENUES[marketOf(id)].perp)
    throw new Error(`${VENUES[marketOf(id)].name}의 무기한 선물은 지원하지 않습니다`);
  return { v, native: v.native(p.base, p.quote, p.perp), perp: p.perp };
}
export const nativeOf = (id: string) => find(id).native;

async function rows(id: string, b: Base, from: number, to: number, hot: boolean): Promise<Row[]> {
  const { v, native, perp } = find(id),
    step = BASE_SEC[b],
    max = v.less?.(perp, b) ?? v.max,
    jobs: number[] = [];
  for (let z = to; z > from; z -= max * step) jobs.push(z);
  const r = await Promise.all(jobs.map((z) => v.page(native, perp, b, Math.max(from, z - max * step), z, hot))),
    out = r.flat();
  // MEXC의 2017년 일봉처럼 하루의 경계가 달랐던 시절의 봉은 지금의 날짜에 맞춘다
  if (b === '1d' && marketOf(id) !== 'BITHUMB') for (const x of out) x[0] = Math.round(x[0] / step) * step;
  return out;
}
/** 한 번에 최대 12페이지씩 과거 가격을 추가한다. 거래가 없던 시각은 만들지 않는다. */
export async function olderHours(id: string, to: number, listed: number) {
  const { v } = find(id);
  if (!v.past) throw Error('이 거래소는 과거 조회를 지원하지 않습니다');
  const from = Math.max(listed, to - 12 * v.max * 3600);
  const r = (await rows(id, '60m', from, to, false)).filter((x) => x[0] >= from && x[0] < to);
  const col = (i: number) => r.map((x) => x[i]);
  return sanitize({ t: col(0), o: col(1), h: col(2), l: col(3), c: col(4), v: col(5) }).bars;
}
export async function cryptoBars(id: string, b: Base, since: number, hot: boolean): Promise<Fetched> {
  const { v } = find(id),
    step = BASE_SEC[b],
    now = Math.floor(Date.now() / 1000),
    // 하루 봉은 가장 오래된 거래소(2011년)까지, 한 번에 주는 양이 적은 곳은 상장까지 뒤로 간다
    z = (Math.floor(now / step) + 1) * step,
    name = VENUES[marketOf(id)].name;
  let r: Row[];
  if (since) r = await rows(id, b, Math.floor(since / step) * step, z, hot);
  else if (b !== '1d') r = await rows(id, b, z - Math.min(v.keep, Math.ceil(CAP[b] / step)) * step, z, hot);
  else {
    r = [];
    // 상장일을 모르므로 자료가 끊길 때까지 한 묶음씩 더 과거로
    const span = v.max * step * Math.max(1, Math.round(1200 / v.max));
    for (let end = z; end > 1.3e9; end -= span) {
      // 그보다 과거는 거절하는 거래소가 있다(400). 다른 오류는 삼키지 않는다: 잘린 과거를 전부인 것처럼 보이면 안 된다
      const part = await rows(id, b, end - span, end, hot).catch((e) => {
        if (r.length && e instanceof HttpError && e.status === 400) return [];
        throw e;
      });
      r.push(...part);
      if (!part.length || (!v.past && (z - end + span) / step >= v.keep)) break;
    }
  }
  const c = (i: number) => r.map((x) => x[i]);
  return {
    bars: sanitize({ t: c(0), o: c(1), h: c(2), l: c(3), c: c(4), v: c(5) }).bars,
    source: name,
    exchange: name,
    depth: `${b === '1d' && v.keep > 5000 ? '상장일부터' : v.keep < 1000 ? `최근 ${v.keep}봉` : ''}` || undefined,
  };
}
/** 처음 받는 기간의 한계(초). 짧은 봉을 몇 년 치 받아 두는 것은 낭비다 */
const CAP: Record<Base, number> = {
  '1m': 30 * 86400,
  '5m': 90 * 86400,
  '15m': 180 * 86400,
  '30m': 365 * 86400,
  '60m': 1100 * 86400,
  '1d': Infinity,
};
/**
 * from부터 to 앞까지 봉의 시각만 (그림의 봉을 세는 데 쓴다). 더 과거를 주지 않는 거래소면 null.
 * 돌려주는 from이 0이면 상장부터 전부라는 뜻이다.
 */
export async function cryptoTimes(
  id: string,
  b: Base,
  from: number,
  to: number,
  listed: number,
): Promise<{ from: number; t: number[] } | null> {
  const { v } = find(id),
    step = BASE_SEC[b],
    a = Math.max(listed, Math.floor(from / step) * step);
  if (!v.past || (to - a) / step / v.max > PAST_MAX) return null;
  const r = await rows(id, b, a, to, true),
    t = [...new Set(r.map((x) => x[0]))].filter((x) => x < to).sort((x, y) => x - y);
  return { from: from <= listed ? 0 : from, t };
}
/** 봉을 세려고 한 번에 보내는 요청 수의 한계 */
const PAST_MAX = 1200;
