import { aggregate, emptyBars, mergeBars, parseInterval, sanitize, type Bars } from '../shared/bars.ts';
import { calendars } from '../shared/calendar.ts';
import { parseDividends, parseSplits, parseYahoo, type YahooResult } from '../shared/yahoo.ts';
import { EXCHANGES, SPECIAL, calOf, codeOf, hasQuotes, insteadOf, isCrypto, marketOf } from '../shared/symbols.ts';
import { BASE_SEC, baseFor, type Base, type Fetched } from './base.ts';
import { cryptoBars, cryptoTimes } from './crypto.ts';
import { closingBars, koreanDays, koreanMinutes, naverIndex, worldDays } from './korea.ts';
import { HttpError, src } from './net.ts';
import { fred, jgb, treasury, vixDays } from './rates.ts';

export { BASE_SEC, baseFor, type Base, type Fetched };
/** 공급원이 주는 기간의 한계 (화면에 정직하게 알려 준다) */
export const DEPTH: Record<Base, string> = {
  '1m': '최근 30일',
  '5m': '최근 60일',
  '15m': '최근 60일',
  '30m': '최근 60일',
  '60m': '최근 약 3년',
  '1d': '상장일부터',
};

/** 코스닥이면 KQ, 아니면 KS, 아직 모르면 undefined */
let kq: (code: string) => 'KS' | 'KQ' | undefined = () => undefined;
export const setKosdaq = (f: typeof kq) => {
  kq = f;
};
/** 접미사가 여러 개인 거래소(유로넥스트 등)에서 찾아낸 Yahoo 코드 */
const found = new Map<string, string>();
export const setYahoo = (id: string, sym: string) => void found.set(id, sym);
/** 시도할 Yahoo 코드들. 앞의 것이 맞을 가능성이 높다 */
function yahooCodes(id: string): string[] {
  const s = SPECIAL[id];
  if (s) return [s.code];
  const m = marketOf(id),
    c = codeOf(id);
  if (m === 'KR') {
    const x = kq(c);
    return x ? [`${c}.${x}`] : [`${c}.KS`, `${c}.KQ`];
  }
  const e = EXCHANGES[m];
  if (!e) return [c.replace(/\./g, '-')];
  // 런던의 "BP."은 BP.L, 스톡홀름의 "VOLV_B"는 VOLV-B.ST, 홍콩의 "700"은 0700.HK
  const x = c.replace(/\.$/, '').replace(/[._/]/g, '-');
  return e.sfx.map((f) => (m === 'HKEX' ? x.padStart(4, '0') : x) + f);
}
export const yahooSymbol = (id: string) => found.get(id) ?? yahooCodes(id)[0];
/** Yahoo로 시세를 받는 종목인가 */
export const onYahoo = (id: string) => {
  const m = marketOf(id),
    s = SPECIAL[id];
  return s ? !/^(naver|ust|jgb):/.test(s.code) : m === 'US' || m === 'KR' || !!EXCHANGES[m];
};

const Y = 'https://query1.finance.yahoo.com/v8/finance/chart/';
async function yahoo(id: string, base: Base, since: number, hot: boolean): Promise<Fetched> {
  const cal = calendars[calOf(id)],
    now = Math.floor(Date.now() / 1000),
    step = BASE_SEC[base],
    us = marketOf(id) === 'US',
    ext = us && base !== '1d';
  const span = {
    '1m': 29 * 86400,
    '5m': 59 * 86400,
    '15m': 59 * 86400,
    '30m': 59 * 86400,
    '60m': 729 * 86400,
    '1d': now,
  }[base];
  const load = async (sym: string, p1: number, p2: number, iv: Base = base) => {
    const j = await src.yahoo.json(
      `${Y}${encodeURIComponent(sym)}?interval=${iv}&period1=${p1}&period2=${p2}&events=div%2Csplits&includePrePost=${ext}`,
      { hot },
    );
    const r = j?.chart?.result?.[0] as YahooResult | undefined;
    if (!r) throw new Error(j?.chart?.error?.description ?? '자료가 없습니다');
    return r;
  };
  const codes = [...new Set([yahooSymbol(id), ...yahooCodes(id)])];
  let sym = codes[0];
  const parts: Bars[] = [],
    spikes: number[] = [],
    off: number[] = [],
    add = (x: ReturnType<typeof parseYahoo>) => {
      off.push(...x.off);
      parts.push(x.bars);
      spikes.push(...x.report.spikes);
    };
  let first: YahooResult | undefined;
  // 후보가 여럿이면 봉이 가장 많은 것을 고른다. Yahoo에는 코스닥 종목의 껍데기(.KS)가 하루 한 봉씩 들어 있다
  if (codes.length > 1 && !found.has(id)) {
    const n = await Promise.all(
      codes.map((c) =>
        load(c, now - 20 * 86400, now, '60m')
          .then((r) => r.timestamp?.length ?? 0)
          .catch((e) => {
            if (e instanceof HttpError && e.status !== 404 && e.status !== 400) throw e;
            return 0;
          }),
      ),
    );
    const best = Math.max(...n);
    if (best) found.set(id, (sym = codes[n.indexOf(best)]));
  }
  if (base === '1m') {
    // 한 번에 7일치까지만 준다
    const from = Math.max(since || 0, now - span),
      jobs: [number, number][] = [];
    for (let a = now; a > from; a -= 7 * 86400) jobs.push([Math.max(from, a - 7 * 86400), a]);
    const rs = await Promise.all(
      jobs.map(([a, z]) =>
        load(sym, a, z)
          .then((r) => [r, a, z] as const)
          .catch((e) => {
            if (jobs[0][0] === a) throw e;
            return null;
          }),
      ),
    );
    for (const x of rs.reverse())
      if (x) {
        first = x[0];
        add(parseYahoo(x[0], step, cal, ext, x[1], x[2] + 60));
      }
  } else if (base === '60m' && !since) {
    // range로 요청해야 거래일 730일치를 준다
    const j = await src.yahoo
      .json(`${Y}${encodeURIComponent(sym)}?interval=60m&range=730d&events=div%2Csplits&includePrePost=${ext}`, { hot })
      .catch((e) => {
        if (e instanceof HttpError && e.status !== 429) return null;
        throw e;
      });
    first = j?.chart?.result?.[0] ?? (await load(sym, now - span, now));
    const granularity = first?.meta.dataGranularity;
    if (granularity && granularity !== '1h' && granularity !== '60m')
      throw Error('공급원이 시간봉 대신 다른 간격의 자료를 반환했습니다');
    add(parseYahoo(first!, step, cal, ext));
  } else {
    first = await load(sym, since || (base === '1d' ? 0 : now - span), now + 86400);
    add(parseYahoo(first!, step, cal, ext));
  }
  const bad = off.filter((t) => t > now - 58 * 86400);
  if (base === '60m' && bad.length) {
    // 격자가 어긋난 날은 30분봉을 받아 합친다
    const r = parseYahoo(await load(sym, bad[0] - 86400, now + 60, '30m'), 1800, cal, ext).bars,
      days = new Set(bad.map((t) => cal.dayOf(t))),
      x = aggregate(r, parseInterval('60'), cal, ext),
      keep = x.t.map((t) => days.has(cal.dayOf(t)));
    parts.push(
      Object.fromEntries(Object.entries(x).map(([k, v]) => [k, (v as number[]).filter((_, i) => keep[i])])) as never,
    );
  }
  const bars = emptyBars();
  for (const p of parts)
    for (const k of ['k', 't', 'o', 'h', 'l', 'c', 'v'] as const) for (const x of p[k]) bars[k].push(x);
  const m = first?.meta as any;
  return {
    bars: sanitize(bars).bars,
    spikes,
    splits: first && parseSplits(first),
    dividends: first && parseDividends(first),
    name: m?.longName ?? m?.shortName,
    currency: m?.currency,
    exchange: m?.fullExchangeName,
    source: 'Yahoo Finance',
  };
}

/**
 * from부터 to 앞까지 봉의 시각만 받는다 (그림의 봉을 세는 데 쓴다). 더 과거를 주지 않는 공급원이면 null.
 * listed는 그 종목의 첫 일봉 시각이다. 돌려주는 from이 0이면 상장부터 전부라는 뜻이다.
 */
export const fetchTimes = async (id: string, base: Base, from: number, to: number, listed: number) =>
  isCrypto(id) ? cryptoTimes(id, base, from, to, listed) : null;

/** since가 0이면 받을 수 있는 전체, 아니면 그 시각 이후만 받는다 */
export async function fetchBars(
  id: string,
  base: Base,
  since: number,
  hot = true,
  /** 분봉을 바로잡을 때 쓰는 일봉 */
  daily?: () => Promise<Bars | null>,
): Promise<Fetched> {
  const m = marketOf(id),
    s = SPECIAL[id];
  if (isCrypto(id)) return cryptoBars(id, base, since, hot);
  if (!hasQuotes(id)) {
    const x = insteadOf(id);
    throw new Error(
      `${x?.why ?? `${m}의 시세는 무료로 받을 수 없어 지원하지 않습니다.`} 이 종목의 그림은 안전하게 보관됩니다.`,
    );
  }
  const only = (): never => {
    throw new Error('이 자료는 하루에 값이 하나라 일봉보다 짧은 봉이 없습니다');
  };
  if (m === 'FRED') return base === '1d' ? fred(codeOf(id), hot) : only();
  const [how, code] = s && !onYahoo(id) ? s.code.split(':') : ['', ''];
  if (how === 'ust') return base === '1d' ? treasury(code, hot) : only();
  if (how === 'jgb') return base === '1d' ? jgb(code, hot) : only();
  if (how === 'naver') {
    if (base === '1d')
      return { bars: await naverIndex(code, s.cal, since, hot), source: '네이버 금융', depth: '전체 기간' };
    if (code.startsWith('.')) throw new Error('이 지수는 일봉만 무료로 받을 수 있습니다');
    return {
      bars: await koreanMinutes(`index/${code}`, base, since, hot),
      source: '네이버 금융',
      depth: '최근 6거래일부터 쌓음',
      note: '분봉은 최근 6거래일만 받을 수 있어, 처음 연 날부터 쌓입니다.',
    };
  }
  const r = await yahoo(id, base, since, hot);
  const kr = m === 'KR' ? `item/${codeOf(id)}` : id === 'IDX:KOSPI' || id === 'IDX:KOSDAQ' ? `index/${codeOf(id)}` : '';
  if (kr && base !== '1d') {
    const [n, d] = await Promise.all([
      koreanMinutes(kr, base, since, hot).catch(() => null),
      BASE_SEC[base] >= 1800 ? daily?.().catch(() => null) : null,
    ]);
    if (n?.t.length) {
      r.bars = mergeBars(r.bars, n);
      r.source = 'Yahoo Finance, 네이버 금융';
    }
    if (d?.t.length) {
      const x = closingBars(r.bars, base, d);
      if (x.t.length) {
        r.bars = mergeBars(x, r.bars);
        r.est = x.t;
      }
      r.note =
        '무료 자료에는 장 마감 봉(15시~15시 30분)이 최근 며칠 치만 있어, 그 전은 공식 일봉에서 계산해 채웠습니다. 종가는 공식 종가 그대로이고, 시가·고가·저가는 실제와 보통 0.2% 안쪽으로 다르며, 거래량은 실제보다 많을 수 있습니다.';
    } else r.note = '무료 자료에는 15시 이후의 봉이 최근 며칠 치만 있습니다. 이전 날의 마지막 30분은 비어 있습니다.';
  } else if (base === '1d') {
    const old = r.bars,
      cal = calendars[calOf(id)];
    if (kr) {
      // 네이버가 안 되면 Yahoo 것이라도 보여 주되, 바로잡지 못했다고 밝힌다
      const x = await koreanDays(kr, old, since, hot).catch(() => null);
      if (x) r.bars = x.bars;
      else r.note = '네이버 금융에 연결하지 못해, 틀린 날이 섞였을 수 있는 일봉입니다. 다음에 받을 때 바로잡습니다.';
      r.source = x ? 'Yahoo Finance, 네이버 금융' : r.source;
      r.mended = x?.fixed;
    } else if (id === 'IDX:VIX') {
      r.bars = await vixDays(old, cal.dayOf, hot).then(
        (x) => ((r.source = 'Cboe, Yahoo Finance'), x),
        () => old,
      );
    } else if (!s && m !== 'US') {
      r.bars = (await worldDays(yahooSymbol(id), calOf(id), old, since, hot)).bars;
      const have = new Set(r.bars.t),
        gone = old.t.filter(
          (t) => !have.has(t) && cal.isOpen(cal.dayOf(t)) && t > Date.now() / 1000 - 10 * 365 * 86400,
        );
      if (gone.length)
        r.note = `최근 10년 가운데 무료 자료가 비어 있는 날 ${gone.length}일은 봉이 없습니다. 태풍 같은 임시 휴장일일 수 있습니다.`;
    }
  }
  if (s?.kind === '원자재' || s?.kind === '선물') {
    if (base !== '1d')
      r.note = '분봉은 지금 거래되는 월물 하나의 시세입니다. 월물을 이어 붙인 일봉과 값이 조금 다를 수 있습니다.';
    else r.note = '가장 가까운 월물을 이어 붙인 시세입니다. 월물이 바뀔 때의 차이는 보정하지 않았습니다.';
  }
  return r;
}
