import type { CalId } from './calendar.ts';
import { COMBOS, EXCHANGES, INSTEAD, MACRO, SPECIAL, VENUES } from './instruments.ts';
export { EXCHANGES, INSTEAD, MACRO, SPECIAL, VENUES };

/**
 * 종목 ID는 "시장:코드". 미국 주식은 상장 거래소가 바뀌어도(PLTR: NYSE → NASDAQ) 그림이 끊기지 않게 US 하나로 묶는다.
 */
const US = new Set([
  'US',
  'NASDAQ',
  'NYSE',
  'AMEX',
  'ARCA',
  'NYSEARCA',
  'BATS',
  'CBOE_BZX',
  'OTC',
  'CBOEBZX',
  'NYSEAMERICAN',
  'BOATS',
]);
const KR = new Set(['KR', 'KRX', 'KOSPI', 'KOSDAQ', 'KONEX']);
const TV_MARKET: Record<string, string> = {
  GATEIO: 'GATE',
  OKEX: 'OKX',
  FX_IDC: 'FX',
  ...Object.fromEntries(Object.entries(EXCHANGES).flatMap(([m, e]) => e.tv.map((t) => [t, m]))),
};
const ALIAS = new Map(
  Object.entries(SPECIAL).flatMap(([id, s]) => [[id, id], ...s.alias.map((a) => [a, id])] as [string, string][]),
);

export type Op = '/' | '*' | '-' | '+';
/** "US:PLTR/US:QQQ"처럼 뒤에 "시장:"이 오는 기호에서만 자른다. BRK-B나 BRK/B는 한 종목이다 */
const CUT = /([*/+-])(?=[A-Z0-9_]{1,20}:)/;
/** 여러 종목을 계산한 차트인가 */
export const isCombo = (id: string) => id.indexOf(':') !== id.lastIndexOf(':');
export function legsOf(id: string): { ids: string[]; ops: Op[] } | null {
  if (!isCombo(id)) return null;
  const p = id.split(CUT);
  return { ids: p.filter((_, i) => i % 2 === 0), ops: p.filter((_, i) => i % 2) as Op[] };
}
const SIGN: Record<Op, string> = { '/': ' ÷ ', '*': ' × ', '-': ' − ', '+': ' + ' };
/** 종목마다 이름을 붙여 "팔란티어 ÷ QQQ"처럼 적는다 */
export const comboName = (id: string, name: (leg: string) => string) => {
  const c = legsOf(id)!;
  return c.ids.map((x, i) => (i ? SIGN[c.ops[i - 1]] : '') + name(x)).join('');
};

/** TradingView 표기를 포함한 아무 표기 → 우리 ID. 형식이 틀리면 null. */
export function canonical(sym: string): string | null {
  // 수정주가·통화·시간외 설정이 붙은 TradingView 표기: ={"symbol":"NASDAQ:MNST","session":"extended"}
  if (/^\s*=\s*\{/.test(sym))
    try {
      const x = JSON.parse(sym.slice(sym.indexOf('{')));
      return typeof x?.symbol === 'string' && !x.symbol.trim().startsWith('=') ? canonical(x.symbol) : null;
    } catch {
      return null;
    }
  // 지연 시세의 이름(NASDAQ_DLY, CME_DL)도 같은 종목이다
  const s = sym
    .trim()
    .toUpperCase()
    .replace(/_DLY?(?=:)/g, '');
  const parts = s.replace(/\s/g, '').split(CUT);
  if (parts.length > 1) {
    if (parts.length > 7) return null; // 네 종목까지
    const x = parts.map((p, i) => (i % 2 ? p : canonical(p)));
    return x.every((p) => p !== null) ? x.join('') : null;
  }
  const sp = ALIAS.get(s);
  if (sp) return sp;
  if (/\/\d/.test(s)) return null; // "PLTR/2"처럼 숫자로 나눈 식은 종목이 아니다
  const m = /^([A-Z0-9_]{1,20}):([A-Z0-9.\-_!/&]{1,30})$/.exec(s);
  if (!m) return null;
  // CBOE에 상장한 ETF. 지수(CBOE:VIX 등)는 위의 별칭에서 이미 걸렀다
  if (m[1] === 'CBOE' && INSTEAD.every(([re]) => !re.test(s))) return `US:${m[2].replace(/[-/]/g, '.')}`;
  if (US.has(m[1])) return `US:${m[2].replace(/[-/]/g, '.')}`;
  if (KR.has(m[1])) return `KR:${m[2]}`;
  // 인도네시아 거래소의 TradingView 이름이 우리의 지수 묶음과 같다
  if (m[1] === 'IDX') return `JKT:${m[2]}`;
  const x = TV_MARKET[m[1]] ?? m[1];
  if (EXCHANGES[x] && x !== 'HKEX') return `${x}:${m[2].replace(/\.$/, '')}`;
  if (x === 'HKEX') return `HKEX:${m[2].replace(/^0+(?=\d)/, '')}`;
  if (x === 'KRAKEN') return `KRAKEN:${m[2].replace(/^XBT/, 'BTC')}`;
  return `${x}:${m[2]}`;
}
/** 계산한 차트의 시장은 "="이다. 어느 한 시장의 종목으로 다뤄지지 않게 한다 */
export const marketOf = (id: string) => (isCombo(id) ? '=' : id.slice(0, id.indexOf(':')));
export const codeOf = (id: string): string =>
  isCombo(id) ? (COMBOS[id]?.name ?? id.replace(/[A-Z0-9_]{1,20}:/g, '')) : id.slice(id.indexOf(':') + 1);
/**
 * 계산한 차트는 거래 시간이 가장 짧은 시장의 봉을 따른다: 하루 한 번 자료 → 주식 → 선물 → 코인.
 * 환율은 단위를 바꾸는 값이라 맨 뒤다. 김치 프리미엄이 환율 시장이 쉬는 주말에 멈추지 않는다.
 */
const breadth = (c: CalId) =>
  c === 'fx' ? 5 : c === '247' ? 4 : c === 'kst' ? 3 : c === 'fut' ? 2 : c === 'data' ? 0 : 1;
export function calOf(id: string): CalId {
  if (isCombo(id))
    return legsOf(id)!
      .ids.map(calOf)
      .reduce((a, b) => (breadth(b) < breadth(a) ? b : a));
  const m = marketOf(id);
  return m === 'US'
    ? 'us'
    : m === 'KR'
      ? 'kr'
      : m === 'FRED'
        ? 'data'
        : m === 'BITHUMB'
          ? 'kst'
          : (SPECIAL[id]?.cal ?? EXCHANGES[m]?.cal ?? '247');
}
/** 두 차트를 나눈 식. 더하기·빼기가 들어 있거나 네 종목을 넘으면 만들 수 없다 */
export function ratioOf(a: string, b: string): string | null {
  const A = legsOf(a) ?? { ids: [a], ops: [] },
    B = legsOf(b) ?? { ids: [b], ops: [] };
  if (A.ids.length + B.ids.length > 4 || [...A.ops, ...B.ops].some((o) => o === '+' || o === '-')) return null;
  return a + '/' + B.ids.map((x, i) => (i ? (B.ops[i - 1] === '/' ? '*' : '/') : '') + x).join('');
}
/** 정규장 밖의 봉을 보여 줄 수 있는 시장인가. 한국의 시간외 봉은 공급원이 며칠 치만 준다 */
export const hasExt = (id: string) => marketOf(id) === 'US';
/** 시세를 받을 수 있는 종목인가 */
export const hasQuotes = (id: string): boolean => {
  if (isCombo(id)) return legsOf(id)!.ids.every(hasQuotes);
  const m = marketOf(id);
  return m === 'US' || m === 'KR' || m === 'FRED' || !!SPECIAL[id] || !!EXCHANGES[m] || !!VENUES[m];
};
export const isCrypto = (id: string) => !!VENUES[marketOf(id)];
/** 무료로 받을 수 없는 종목이면 이유와 대신 볼 만한 종목 */
export function insteadOf(id: string): { why: string; ids: string[] } | null {
  // 식 안의 한 종목만 받을 수 없으면 그것만 바꾼 식을 권한다
  for (const leg of legsOf(id)?.ids ?? []) {
    const x = insteadOf(leg);
    if (x) return { why: x.why, ids: x.ids.map((y) => id.replace(leg, y)) };
  }
  if (isCombo(id)) return null;
  const x = INSTEAD.find(([re]) => re.test(id));
  return x ? { why: x[1], ids: x[2] } : null;
}
/** 가격 소수 자릿수 */
export function digitsOf(id: string, price: number): number {
  price = Math.abs(price);
  if (isCombo(id))
    return price >= 1000
      ? 1
      : price >= 100
        ? 2
        : price >= 10
          ? 3
          : price >= 0.1 || !price
            ? 4
            : Math.min(10, 4 + Math.ceil(-Math.log10(price) - 1));
  const s = SPECIAL[id];
  if (s) return s.digits ?? 2;
  const m = marketOf(id);
  if (m === 'KR') return 0;
  if (m === 'FRED') return MACRO[codeOf(id)]?.digits ?? 2;
  const e = EXCHANGES[m];
  if (e?.digits !== undefined) return e.digits;
  if (codeOf(id).endsWith('KRW')) return price >= 100 ? 0 : price >= 1 ? 2 : 4;
  return price >= 1 ? 2 : price >= 0.01 ? 4 : 8;
}
export function formatPrice(p: number, digits: number): string {
  if (!Number.isFinite(p)) return '없음';
  // toLocaleString은 한 번에 0.1ms가 넘어 축을 그릴 때마다 쓰기에는 너무 느리다
  const s = Math.abs(p).toFixed(digits),
    dot = s.indexOf('.'),
    n = dot < 0 ? s.length : dot;
  let out = s.slice(n);
  for (let i = n; i > 0; i -= 3) out = s.slice(Math.max(0, i - 3), i) + (i < n ? ',' : '') + out;
  return (p < 0 && Number(s) !== 0 ? '−' : '') + out;
}
