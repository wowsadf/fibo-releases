import { sanitize, type Bars, type CleanReport } from './bars.ts';
import { DAY, offsetAt, type Calendar } from './calendar.ts';

export interface YahooResult {
  meta: { symbol: string; regularMarketPrice?: number; regularMarketTime?: number; [k: string]: unknown };
  timestamp?: number[];
  indicators: {
    quote: {
      open?: (number | null)[];
      high?: (number | null)[];
      low?: (number | null)[];
      close?: (number | null)[];
      volume?: (number | null)[];
    }[];
  };
  events?: {
    splits?: Record<string, { date: number; numerator: number; denominator: number }>;
    dividends?: Record<string, { date: number; amount: number }>;
  };
}

/**
 * Yahoo 차트 응답 → 봉. 실측으로 확인한 함정을 여기서 모두 처리한다.
 *  - 마지막 일봉의 종가가 null: 같은 거래일의 현재가(meta)로 채운다.
 *  - 일중 자료 끝에 "현재가 봉"이 덧붙는다: 간격 격자에 맞지 않거나 정규장 종료 시각에 시작하므로 버린다.
 *  - 요청 기간 밖의 봉이 섞인다: 기간으로 자른다.
 */
export function parseYahoo(
  r: YahooResult,
  step: number,
  cal: Calendar,
  ext: boolean,
  from = 0,
  to = Infinity,
): { bars: Bars; report: CleanReport; off: number[] } {
  const T = r.timestamp ?? [],
    q = r.indicators.quote[0] ?? {};
  const raw = {
    t: [] as number[],
    o: [] as number[],
    h: [] as number[],
    l: [] as number[],
    c: [] as number[],
    v: [] as number[],
  };
  const mp = r.meta.regularMarketPrice,
    mt = r.meta.regularMarketTime,
    off: number[] = [];
  T.forEach((t, i) => {
    let c = q.close?.[i] ?? NaN;
    // 환율 일봉은 런던 날짜로 끊는다
    const day = step >= DAY && cal.id === 'fx' ? Math.floor((t + offsetAt('Europe/London', t)) / DAY) : cal.dayOf(t);
    if (step >= 86400) {
      if (Number.isNaN(c) && q.open?.[i] != null && mp != null && mt != null && cal.dayOf(mt) === day) c = mp;
      t = cal.segments(day, false)[0].start;
    } else {
      if (t < from || t >= to) return;
      const seg = cal.segments(day, ext).find((s) => t >= s.start && t < s.end);
      if (!seg) return;
      if ((t - seg.start) % step !== 0) {
        // 맨 끝의 하나는 현재가를 알리는 줄이다. 그 앞의 것은 격자가 어긋난 진짜 봉이다 (미국 단축일의 선물)
        if (i < T.length - 1) off.push(t);
        return;
      }
    }
    raw.t.push(t);
    raw.o.push(q.open?.[i] ?? NaN);
    raw.h.push(q.high?.[i] ?? NaN);
    raw.l.push(q.low?.[i] ?? NaN);
    raw.c.push(c);
    raw.v.push(q.volume?.[i] ?? 0);
  });
  return { ...sanitize(raw), off };
}
export interface Split {
  t: number;
  ratio: number;
}
export const parseSplits = (r: YahooResult): Split[] =>
  Object.values(r.events?.splits ?? {})
    .map((s) => ({ t: s.date, ratio: s.numerator / s.denominator }))
    .filter((s) => Number.isFinite(s.t) && Number.isFinite(s.ratio) && s.ratio > 0 && s.ratio !== 1)
    .sort((a, b) => a.t - b.t);
export const parseDividends = (r: YahooResult) =>
  Object.values(r.events?.dividends ?? {})
    .map((d) => ({ t: d.date, amount: d.amount }))
    .sort((a, b) => a.t - b.t);
