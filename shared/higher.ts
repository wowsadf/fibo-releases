import { intervalSeconds, parseInterval, type Bars } from './bars.ts';
import { barEnd, dayStart, type TimeAxis } from './timeaxis.ts';

export const longer = (a: string, b: string) => intervalSeconds(parseInterval(a)) > intervalSeconds(parseInterval(b));
/**
 * 차트의 봉마다, 그 봉이 끝날 때까지 이미 마감된 상위 봉의 번호(없으면 -1).
 * 만들어지는 중인 상위 봉은 쓰지 않는다. 쓰면 지난 봉에서는 나중에 정해진 값이 미리 보이고,
 * 실시간에서는 선이 계속 바뀐다.
 * whole: 봉이 끝날 때가 아니라 그 거래일이 시작할 때까지 마감된 것. "어제의 고가"는 오늘 하루 내내 어제 것이어야 한다.
 */
export function closedBefore(me: TimeAxis, n: number, hi: TimeAxis, m: number, whole = false): Int32Array {
  const r = new Int32Array(n);
  let j = -1,
    next = m ? barEnd(hi, 0) : Infinity;
  for (let i = 0; i < n; i++) {
    const e = whole ? dayStart(me, i) : barEnd(me, i);
    while (next <= e) {
      j++;
      next = j + 1 < m ? barEnd(hi, j + 1) : Infinity;
    }
    r[i] = j;
  }
  return r;
}
export interface Higher {
  bars: Bars;
  axis: TimeAxis;
  at: Int32Array;
  /** 거래일이 시작할 때를 기준으로 맞춘 것 */
  day?: Int32Array;
}
/** 마지막 n개 기간만 남긴다 */
export function latest(v: Record<string, Float64Array>, at: Int32Array, n: number): Record<string, Float64Array> {
  const from = (at.at(-1) ?? 0) - n + 1;
  let k = 0;
  while (k < at.length && at[k] < from) k++;
  for (const a of Object.values(v)) a.fill(NaN, 0, k);
  return v;
}
/** 상위 봉에서 계산한 값을 차트의 봉에 늘어놓는다 */
export function spread(v: Record<string, ArrayLike<number>>, at: Int32Array): Record<string, Float64Array> {
  return Object.fromEntries(
    Object.entries(v).map(([k, a]) => {
      const o = new Float64Array(at.length);
      for (let i = 0; i < o.length; i++) o[i] = at[i] < 0 ? NaN : a[at[i]];
      return [k, o];
    }),
  );
}
