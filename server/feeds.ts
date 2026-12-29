/** 컴퓨터가 꺼진 동안 구글 스크립트가 시세를 받을 곳. 스크립트를 다시 붙여넣지 않고도 고칠 수 있게 여기서 정해 보낸다 */
import { calOf, isCombo, isCrypto, marketOf } from '../shared/symbols.ts';
import { splitPair, venues } from './crypto.ts';
import { onYahoo, yahooSymbol } from './providers.ts';

export interface Feed {
  /** 화면에 보일 이름 */
  n: string;
  /** 주소. {s0} 초, {m0} 밀리초, {i0} UTC 글자, {k0} 한국 시간 글자 */
  u: string;
  /** 1분, 5분, 1시간봉을 부르는 이름 */
  iv: [string, string, string];
  yahoo?: boolean;
  path?: string;
  /** 봉 한 줄에서 시각, 시가, 고가, 저가, 종가의 자리 */
  at?: (string | number)[];
  unit?: 's' | 'ms' | 'utc' | 'kst';
  /** 원래 거래소가 아니면 그렇게 적는다 */
  alt?: string;
}
const ROW = [0, 1, 2, 3, 4];
const binance = (host: string, s: string): Feed => ({
  n: 'Binance',
  u: `https://${host}/klines?symbol=${s}&interval={iv}&startTime={m0}&limit=1000`,
  iv: ['1m', '5m', '1h'],
  at: ROW,
  unit: 'ms',
});
const spot = (s: string) => [binance('data-api.binance.vision/api/v3', s), binance('api.binance.com/api/v3', s)];
const bybit = (s: string, perp: boolean): Feed[] =>
  ['api.bybit.com', 'api.bytick.com'].map((h) => ({
    n: 'Bybit',
    u: `https://${h}/v5/market/kline?category=${perp ? 'linear' : 'spot'}&symbol=${s}&interval={iv}&start={m0}&limit=1000`,
    iv: ['1', '5', '60'],
    path: 'result.list',
    at: ROW,
    unit: 'ms',
  }));
const okx = (s: string): Feed => ({
  n: 'OKX',
  u: `https://www.okx.com/api/v5/market/candles?instId=${s}&bar={iv}&limit=300`,
  iv: ['1m', '5m', '1H'],
  path: 'data',
  at: ROW,
  unit: 'ms',
});
const korean = (n: string, host: string, m: string): Feed => ({
  n,
  // 두 곳이 끝 시각을 다르게 읽으므로 넣지 않고 가장 새것부터 받는다
  u: `https://${host}/v1/candles/minutes/{iv}?market=${m}&count={n}`,
  iv: ['1', '5', '60'],
  at: ['candle_date_time_utc', 'opening_price', 'high_price', 'low_price', 'trade_price'],
  unit: 'utc',
});
/** 이 종목의 시세를 받을 곳들, 먼저 물을 곳부터. 컴퓨터 없이는 볼 수 없는 종목이면 이유 */
export function feedsOf(id: string): Feed[] | string {
  if (isCombo(id)) return '여러 종목을 계산한 차트입니다';
  const m = marketOf(id);
  if (m === 'FRED') return '하루에 한 번만 나오는 자료입니다';
  if (!isCrypto(id)) {
    if (!onYahoo(id)) return '컴퓨터 없이는 받을 수 없는 자료입니다';
    const y = ['query1', 'query2'].map((h): Feed => ({
      n: 'Yahoo',
      u: `https://${h}.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(yahooSymbol(id))}?interval={iv}&period1={s0}&period2={s1}&includePrePost=true`,
      iv: ['1m', '5m', '60m'],
      yahoo: true,
    }));
    // 한국 주식은 Yahoo가 20분 늦다. 네이버를 먼저 쓴다
    return m === 'KR' && /^KR:\w{6}$/.test(id)
      ? [
          {
            n: '네이버',
            u: `https://api.stock.naver.com/chart/domestic/item/${id.slice(3)}/minute?startDateTime={k0}&endDateTime={k1}`,
            iv: ['1', '1', '1'],
            at: ['localDateTime', 'openPrice', 'highPrice', 'lowPrice', 'currentPrice'],
            unit: 'kst',
          },
          ...y,
        ]
      : y;
  }
  const code = id.slice(id.indexOf(':') + 1),
    perp = code.endsWith('.P'),
    s = code.replace(/\.P$/, ''),
    pair = splitPair(s),
    alt = (from: string, L: Feed[]) => L.map((f) => ({ ...f, alt: `${from} 대신 ${f.n} 시세로 보았습니다` })),
    native = pair ? venues[m].native(pair.base, pair.quote, perp) : s,
    usdt = pair?.quote === 'USDT',
    swap = pair ? okx(`${pair.base}-${pair.quote}${perp ? '-SWAP' : ''}`) : null,
    // 다른 거래소로 대신 볼 때는 같은 돈으로 거래되는 같은 코인만
    others = (from: string) => [
      ...(m !== 'OKX' && swap && usdt ? alt(from, [swap]) : []),
      ...(m !== 'BINANCE' && usdt && !perp ? alt(from, spot(s).slice(0, 1)) : []),
      ...(m !== 'BYBIT' && usdt ? alt(from, bybit(s, perp).slice(0, 1)) : []),
    ];
  switch (m) {
    case 'BINANCE':
      return [...(perp ? [binance('fapi.binance.com/fapi/v1', s)] : spot(s)), ...others('Binance')];
    case 'BYBIT':
      return [...bybit(s, perp), ...others('Bybit')];
    case 'OKX':
      return [okx(native), ...others('OKX')];
    case 'UPBIT':
      return [korean('업비트', 'api.upbit.com', native), ...alt('업비트', [korean('빗썸', 'api.bithumb.com', native)])];
    case 'BITHUMB':
      return [korean('빗썸', 'api.bithumb.com', native), ...alt('빗썸', [korean('업비트', 'api.upbit.com', native)])];
    case 'BITGET':
      return [
        {
          n: 'Bitget',
          u: `https://api.bitget.com/api/v2/${perp ? 'mix' : 'spot'}/market/candles?symbol=${s}${perp ? '&productType=usdt-futures' : ''}&granularity={iv}&startTime={m0}&endTime={m1}&limit=1000`,
          iv: perp ? ['1m', '5m', '1H'] : ['1min', '5min', '1h'],
          path: 'data',
          at: ROW,
          unit: 'ms',
        },
        ...others('Bitget'),
      ];
    case 'COINBASE':
      return [
        {
          n: 'Coinbase',
          u: `https://api.exchange.coinbase.com/products/${native}/candles?granularity={iv}&start={i0}Z&end={i1}Z`,
          iv: ['60', '300', '3600'],
          at: [0, 3, 2, 1, 4],
          unit: 's',
        },
      ];
    case 'KRAKEN':
      return [
        {
          n: 'Kraken',
          u: `https://api.kraken.com/0/public/OHLC?pair=${s}&interval={iv}&since={s0}`,
          iv: ['1', '5', '60'],
          path: 'result.*',
          at: ROW,
          unit: 's',
        },
      ];
    case 'GATE':
      return [
        {
          n: 'Gate',
          u: `https://api.gateio.ws/api/v4/spot/candlesticks?currency_pair=${native}&interval={iv}&from={s0}&to={s1}`,
          iv: ['1m', '5m', '1h'],
          at: [0, 5, 3, 4, 2],
          unit: 's',
        },
        ...others('Gate'),
      ];
    case 'KUCOIN':
      return [
        {
          n: 'KuCoin',
          u: `https://api.kucoin.com/api/v1/market/candles?type={iv}&symbol=${native}&startAt={s0}&endAt={s1}`,
          iv: ['1min', '5min', '1hour'],
          path: 'data',
          at: [0, 1, 3, 4, 2],
          unit: 's',
        },
        ...others('KuCoin'),
      ];
    case 'MEXC':
      return [
        {
          n: 'MEXC',
          u: `https://api.mexc.com/api/v3/klines?symbol=${s}&interval={iv}&startTime={m0}&endTime={m1}&limit=500`,
          iv: ['1m', '5m', '60m'],
          at: ROW,
          unit: 'ms',
        },
        ...others('MEXC'),
      ];
  }
  return '이 거래소는 아직 컴퓨터 없이 볼 수 없습니다';
}
/** 쉬는 때가 없는 시장인가 */
export const always = (id: string) => calOf(id) === '247' || calOf(id) === 'kst';
