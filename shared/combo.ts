import { emptyBars, type Bars } from './bars.ts';
import { DAY, calendars } from './calendar.ts';
import { calOf, legsOf, type Op } from './symbols.ts';
import type { Split } from './yahoo.ts';

/** 여러 종목을 계산한 값. 나누기와 곱하기가 먼저다 (A/B-C/D도 뜻대로 나온다) */
export function calc(v: number[], ops: Op[]): number {
  const sum: number[] = [v[0]];
  ops.forEach((o, i) => {
    const x = v[i + 1];
    if (o === '*') sum[sum.length - 1] *= x;
    else if (o === '/') sum[sum.length - 1] /= x;
    else sum.push(o === '-' ? -x : x);
  });
  return sum.reduce((a, b) => a + b, 0);
}

/**
 * 안의 종목이 분할되면 비율도 같은 배로 바뀐다. 나누는 쪽이 2:1로 분할되면 비율은 두 배가 된다.
 * 이것이 있어야 전에 그린 그림이 분할 뒤에도 제자리에 있다. 더하기·빼기는 한 배수로 나타낼 수 없어 null이다.
 */
export function comboSplits(id: string, legs: Split[][]): Split[] | null {
  const { ops } = legsOf(id)!;
  if (ops.some((o) => o === '+' || o === '-')) return legs.some((x) => x.length) ? null : [];
  return legs
    .flatMap((L, k) => L.map((s) => ({ t: s.t, ratio: k && ops[k - 1] === '/' ? 1 / s.ratio : s.ratio })))
    .sort((a, b) => a.t - b.t);
}
/** 한 종목의 봉. 봉마다 길이가 다를 수 있다(가까운 과거는 30분봉, 먼 과거는 1시간봉) */
export interface Leg {
  bars: Bars;
  /** 봉의 길이(초) */
  step: (i: number) => number;
}
/** 며칠까지 앞의 값을 이어 쓰는가. 연휴가 긴 시장을 봐 준다 */
const CARRY = 12;
type Four = [o: number, h: number, l: number, c: number];

/**
 * 여러 종목을 같은 때끼리 계산해 하나의 봉으로 만든다.
 * 봉은 기준 종목(거래 시간이 가장 짧은 시장)의 것을 따르고, 나머지는 그 봉이 열리고 닫힌 때의 값을 쓴다.
 * 그 시각에 쉬고 있던 시장은 마지막 값을 이어 쓴다.
 */
export function combine(id: string, legs: Leg[], base: number): Bars {
  const { ids, ops } = legsOf(id)!,
    cal = calendars[calOf(id)],
    lead = Math.max(
      0,
      ids.findIndex((x) => calOf(x) === cal.id),
    ),
    L = legs[lead].bars,
    out = emptyBars(),
    at = legs.map(() => 0),
    cals = ids.map((x) => calendars[calOf(x)]),
    days = base >= DAY ? legs.map((g, k) => g.bars.t.map((t) => cals[k].dayOf(t))) : null;
  for (let i = 0; i < L.t.length; i++) {
    const t = L.t[i],
      four: Four[] = [];
    for (let k = 0; k < legs.length; k++) {
      const b = legs[k].bars,
        n = b.t.length;
      if (k === lead) {
        four.push([L.o[i], L.h[i], L.l[i], L.c[i]]);
        continue;
      }
      let j = at[k];
      if (days) {
        const D = days[k],
          d = days[lead][i];
        while (j + 1 < n && D[j + 1] <= d) j++;
        at[k] = j;
        if (!n || D[j] > d || d - D[j] > CARRY) break;
        four.push(D[j] === d ? [b.o[j], b.h[j], b.l[j], b.c[j]] : [b.c[j], b.c[j], b.c[j], b.c[j]]);
        continue;
      }
      // j: 이 봉이 열린 때(t)에 이미 시작해 있던 마지막 봉
      while (j + 1 < n && b.t[j + 1] <= t) j++;
      at[k] = j;
      if (!n || b.t[j] > t || t - b.t[j] > CARRY * DAY) break;
      const end = t + base,
        // t에 막 열린 봉이면 시가, 진행 중이거나 끝난 봉이면 앞 봉까지의 종가
        whole = b.t[j] === t,
        o = whole ? b.o[j] : b.t[j] + legs[k].step(j) <= t || !j ? b.c[j] : b.c[j - 1];
      let c = whole ? b.c[j] : o,
        h = whole ? b.h[j] : o,
        l = whole ? b.l[j] : o;
      for (let q = whole ? j : j + (b.t[j] + legs[k].step(j) <= t ? 1 : 0); q < n && b.t[q] < end; q++) {
        // 이 봉 안에서 끝난 것과, 아직 진행 중인 맨 마지막 봉만 쓴다
        if (b.t[q] + legs[k].step(q) > end && q < n - 1) break;
        c = b.c[q];
        h = Math.max(h, b.h[q]);
        l = Math.min(l, b.l[q]);
      }
      four.push([o, h, l, c]);
    }
    if (four.length < legs.length) continue;
    const [o, x, y, c] = ([0, 1, 2, 3] as const).map((q) =>
      calc(
        four.map((f) => f[q]),
        ops,
      ),
    );
    if (![o, x, y, c].every(Number.isFinite)) continue;
    out.k.push(L.k[i]);
    out.t.push(t);
    out.o.push(o);
    out.h.push(Math.max(o, x, y, c));
    out.l.push(Math.min(o, x, y, c));
    out.c.push(c);
    out.v.push(0);
  }
  return out;
}

/**
 * 다른 종목의 종가를 내 봉에 맞춘다. 내 봉이 닫힐 때까지 끝난 봉만 쓰고, 뒤에 올 값을 미리 보여 주지 않는다.
 * 아직 진행 중인 맨 마지막 봉만은 지금 값이므로 함께 쓴다.
 */
export function follow(
  me: Bars,
  o: Bars,
  /** 일중 봉이면 봉이 닫히는 시각을 구하는 함수. 일·주·월봉은 기간의 첫날(k)이 시장과 상관없이 같다 */
  ends?: { me: (i: number) => number; o: (i: number) => number },
): Float64Array {
  const v = new Float64Array(me.k.length).fill(NaN),
    n = o.k.length;
  let j = -1;
  for (let i = 0; i < v.length; i++) {
    const z = ends?.me(i) ?? 0,
      done = (q: number) => (ends ? ends.o(q) <= z || (q === n - 1 && o.t[q] < z) : o.k[q] <= me.k[i]);
    while (j + 1 < n && done(j + 1)) j++;
    if (j >= 0 && (o.k[j] === me.k[i] || me.t[i] - o.t[j] <= CARRY * DAY)) v[i] = o.c[j];
  }
  return v;
}
