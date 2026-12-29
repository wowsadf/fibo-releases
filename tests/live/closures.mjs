/**
 * 거래 달력을 실제 봉과 견준다: node tests/live/closures.mjs [--write]
 * 달력이 틀린 날을 보여 주고, --write를 주면 shared/closures.ts에 더한다.
 */
import fs from 'node:fs';
import path from 'node:path';
import { calendars } from '../../shared/calendar.ts';
import { CLOSURES } from '../../shared/closures.ts';
import { fetchBars } from '../../server/providers.ts';
const root = path.resolve(import.meta.dirname, '../..'),
  ymd = (d) => new Date(d * 864e5).toISOString().slice(0, 10),
  // 지수와 대표 종목이 모두 쉰 평일이면 휴장일이다
  G = {
    us: ['IDX:SPX', 'US:KO', 'US:MSFT'],
    kr: ['IDX:KOSPI', 'KR:000660', 'KR:005380'],
    jp: ['IDX:NI225', 'TSE:7203', 'TSE:6758'],
    hk: ['IDX:HSI', 'HKEX:5', 'HKEX:700'],
    cn: ['IDX:SHCOMP', 'SSE:600519', 'SSE:600036'],
    tw: ['IDX:TAIEX', 'TWSE:2330', 'TWSE:2317'],
    in: ['IDX:NIFTY', 'NSE:RELIANCE', 'NSE:TCS'],
    sg: ['IDX:STI', 'SGX:D05', 'SGX:O39'],
    br: ['IDX:IBOV', 'BMFBOVESPA:PETR4', 'BMFBOVESPA:VALE3'],
    gb: ['IDX:UKX', 'LSE:AZN', 'LSE:HSBA'],
    de: ['IDX:DAX', 'XETR:SAP', 'XETR:SIE'],
    au: ['IDX:XJO', 'ASX:BHP', 'ASX:CBA'],
    se: ['IDX:OMXS30', 'OMXSTO:VOLV_B', 'OMXSTO:ERIC_B'],
  },
  // 공급원 자료가 군데군데 비어 있어 휴장일이라고 단정할 수 없는 곳은 보여 주기만 한다
  sure = ['kr', 'hk', 'cn', 'tw', 'in', 'sg', 'br', 'gb'],
  E = Object.entries(G),
  start = Date.UTC(2005, 0, 1) / 864e5,
  today = Math.floor(Date.now() / 864e5) - 1,
  res = {};
for (let i = 0; i < E.length; i += 3)
  await Promise.all(
    E.slice(i, i + 3).map(async ([k, ids]) => {
      const c = calendars[k],
        n = new Map(),
        first = [];
      for (const id of ids) {
        const b = (await fetchBars(id, '1d', 0)).bars;
        first.push(c.dayOf(b.t[0]));
        b.t.forEach((t, j) => {
          if (b.h[j] !== b.l[j] || b.v[j]) n.set(c.dayOf(t), (n.get(c.dayOf(t)) ?? 0) + 1);
        });
      }
      const r = (res[k] = { 거래일: 0, 쉼: [], 엶: [] });
      for (let d = Math.max(start, ...first.slice(0, 1)); d <= today; d++) {
        const x = n.get(d) ?? 0;
        if (c.isOpen(d)) {
          r.거래일++;
          if (!x) r.쉼.push(ymd(d));
        } else if (x > 1) r.엶.push(ymd(d));
      }
    }),
  );
console.table(
  Object.keys(G).map((k) => ({
    시장: k,
    거래일: res[k].거래일,
    달력은_열렸지만_쉰_날: res[k].쉼.length,
    달력은_쉬지만_연_날: res[k].엶.length,
    맞는_비율: +((1 - (res[k].쉼.length + res[k].엶.length) / res[k].거래일) * 100).toFixed(3),
    보기: [...res[k].쉼, ...res[k].엶].slice(-3).join(' '),
  })),
);
if (process.argv.includes('--write')) {
  const read = (s) => s.split(' ').filter(Boolean).flatMap((y) => y.slice(5).split('.').map((m) => y.slice(0, 4) + m)), // prettier-ignore
    pack = (a) => {
      const by = {};
      for (const s of [...new Set(a)].sort()) (by[s.slice(0, 4)] ??= []).push(s.slice(4));
      return Object.entries(by)
        .map(([y, d]) => `${y}:${d.join('.')}`)
        .join(' ');
    },
    T = {};
  for (const k of sure)
    T[k] = ['쉼', '엶'].map((w, j) =>
      pack([...read(CLOSURES[k]?.[j] ?? ''), ...res[k][w].map((x) => x.replaceAll('-', ''))]),
    );
  const p = path.join(root, 'shared/closures.ts'),
    s = fs.readFileSync(p, 'utf8');
  fs.writeFileSync(p, s.slice(0, s.indexOf('= {') + 2) + JSON.stringify(T, null, 2) + ';\n');
}
