import { sanitize, type Bars } from '../shared/bars.ts';
import { MACRO } from '../shared/instruments.ts';
import type { Fetched } from './base.ts';
import { src } from './net.ts';

/** 하루(또는 한 달)에 값 하나만 있는 자료. 시가·고가·저가가 없으므로 넷 다 같은 값이다 */
const single = (rows: [number, number][]) => {
  const t = rows.map((r) => r[0]),
    v = rows.map((r) => r[1]);
  return sanitize({ t, o: v, h: v, l: v, c: v, v: v.map(() => 0) }, true).bars;
};
const day = (s: string) => Date.parse(s + 'T00:00:00Z') / 1000;

async function fredRows(code: string, hot: boolean): Promise<[number, number][]> {
  const t = await (
    await src.fred.get(`https://fred.stlouisfed.org/graph/fredgraph.csv?id=${encodeURIComponent(code)}`, {
      hot,
      timeout: 25000,
    })
  ).text();
  if (!/^(observation_date|DATE),/.test(t)) throw new Error('FRED에 이 이름의 자료가 없습니다');
  return t
    .trim()
    .split('\n')
    .slice(1)
    .map((l) => l.trim().split(','))
    .filter((c) => c[1] && c[1] !== '.' && Number.isFinite(+c[1]))
    .map((c) => [day(c[0]), +c[1]]);
}
/** 미국 연방준비은행(세인트루이스)의 공개 경제 자료. 키가 필요 없다 */
export async function fred(code: string, hot: boolean): Promise<Fetched> {
  return {
    bars: single(await fredRows(code, hot)),
    source: 'FRED (세인트루이스 연방준비은행)',
    name: MACRO[code]?.name,
    depth: '전체 기간',
    note: '하루 또는 한 달에 값이 하나인 자료입니다. 시가·고가·저가는 없습니다.',
  };
}
const UST: Record<string, string> = {
  DGS6MO: '6 Mo',
  DGS1: '1 Yr',
  DGS2: '2 Yr',
  DGS3: '3 Yr',
  DGS7: '7 Yr',
  DGS20: '20 Yr',
};
/** 미국 국채 금리: 과거는 FRED, FRED에 아직 없는 최근 며칠은 재무부 표에서 */
export async function treasury(code: string, hot: boolean): Promise<Fetched> {
  const y = new Date().getUTCFullYear(),
    [old, now] = await Promise.all([
      fredRows(code, hot),
      src.fred
        .get(
          `https://home.treasury.gov/resource-center/data-chart-center/interest-rates/daily-treasury-rates.csv/${y}/all?type=daily_treasury_yield_curve&field_tdr_date_value=${y}&_format=csv`,
          { hot, timeout: 20000 },
        )
        .then((r) => r.text())
        .catch(() => ''),
    ]);
  const L = now.trim().split('\n'),
    col = (L[0] ?? '').split(',').findIndex((c) => c.replace(/"/g, '').trim() === UST[code]),
    recent =
      col < 1
        ? []
        : L.slice(1).flatMap((l): [number, number][] => {
            const c = l.split(','),
              m = /^(\d\d)\/(\d\d)\/(\d{4})$/.exec(c[0]);
            return m && +c[col] > 0 ? [[day(`${m[3]}-${m[1]}-${m[2]}`), +c[col]]] : [];
          });
  return {
    bars: single([...new Map([...recent, ...old]).entries()].sort((a, b) => a[0] - b[0])),
    source: 'FRED, 미국 재무부',
    depth: '전체 기간',
    note: '재무부가 하루에 한 번 정하는 금리라 종가만 있습니다.',
  };
}
/** 일본 재무성의 국채 금리 */
export async function jgb(term: string, hot: boolean): Promise<Fetched> {
  const u = 'https://www.mof.go.jp/english/policy/jgbs/reference/interest_rate/',
    files = await Promise.all(
      ['historical/jgbcme_all.csv', 'jgbcme.csv'].map((f, i) =>
        src.fred
          .get(u + f, { hot, timeout: 25000 })
          .then((r) => r.text())
          .catch((e) => {
            if (i) return '';
            throw e;
          }),
      ),
    ),
    rows = files.flatMap((t) => {
      const L = t.split(/\r?\n/),
        h = L.findIndex((l) => l.startsWith('Date,')),
        col = h < 0 ? -1 : L[h].split(',').indexOf(term);
      return col < 1
        ? []
        : L.slice(h + 1).flatMap((l): [number, number][] => {
            const c = l.split(','),
              m = /^(\d{4})\/(\d{1,2})\/(\d{1,2})$/.exec(c[0]);
            return m && c[col] && c[col] !== '-' && Number.isFinite(+c[col])
              ? [[Date.UTC(+m[1], +m[2] - 1, +m[3]) / 1000, +c[col]]]
              : [];
          });
    });
  return {
    bars: single(rows),
    source: '일본 재무성',
    depth: '전체 기간',
    note: '재무성이 하루에 한 번 발표하는 금리라 종가만 있습니다.',
  };
}

/**
 * VIX 일봉은 Cboe가 직접 공개하는 자료를 쓴다. Yahoo의 VIX에는 종가가 틀린 날이 있다(2026-02-06은 20.37이 아니라 17.76).
 * 아직 Cboe 파일에 없는 오늘은 Yahoo 것을 그대로 둔다.
 */
export async function vixDays(y: Bars, dayOf: (t: number) => number, hot: boolean): Promise<Bars> {
  const s = await (
      await src.cboe.get('https://cdn.cboe.com/api/global/us_indices/daily_prices/VIX_History.csv', {
        hot,
        timeout: 20000,
      })
    ).text(),
    by = new Map<number, number[]>();
  for (const l of s.trim().split('\n').slice(1)) {
    const [d, ...v] = l.trim().split(','),
      [m, q, yy] = d.split('/').map(Number),
      x = v.map(Number);
    if (x.length === 4 && x.every((n) => n > 0) && x[1] >= Math.max(...x) && x[2] <= Math.min(...x))
      by.set(Date.UTC(yy, m - 1, q) / 864e5, x);
  }
  const b = { ...y, o: [...y.o], h: [...y.h], l: [...y.l], c: [...y.c] };
  y.t.forEach((t, i) => {
    const x = by.get(dayOf(t));
    if (x) [b.o[i], b.h[i], b.l[i], b.c[i]] = x;
  });
  return b;
}
