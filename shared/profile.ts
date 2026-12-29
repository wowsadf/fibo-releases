import type { Bars } from './bars.ts';

/** 가격대별 거래량. 봉 하나의 거래량은 그 봉의 고가와 저가 사이에 고르게 나눠 넣는다 */
export interface Profile {
  a: number;
  z: number;
  lo: number;
  step: number;
  up: Float64Array;
  down: Float64Array;
  max: number;
  /** 가장 많이 거래된 칸 */
  poc: number;
  /** 전체의 70%가 거래된 구간의 첫 칸과 끝 칸 */
  va: [number, number];
}
export function volumeProfile(b: Bars, a: number, z: number, rows: number): Profile | null {
  let lo = Infinity,
    hi = -Infinity;
  for (let i = a; i <= z; i++) {
    if (b.l[i] < lo) lo = b.l[i];
    if (b.h[i] > hi) hi = b.h[i];
  }
  if (!(hi > lo)) return null;
  const step = (hi - lo) / rows,
    up = new Float64Array(rows),
    down = new Float64Array(rows),
    at = (p: number) => Math.max(0, Math.min(rows - 1, Math.floor((p - lo) / step)));
  for (let i = a; i <= z; i++) {
    const f = at(b.l[i]),
      t = Math.max(f, at(b.h[i])),
      q = b.v[i] / (t - f + 1),
      T = b.c[i] >= b.o[i] ? up : down;
    for (let j = f; j <= t; j++) T[j] += q;
  }
  let max = 0,
    poc = 0,
    sum = 0;
  for (let j = 0; j < rows; j++) {
    const q = up[j] + down[j];
    sum += q;
    if (q > max) {
      max = q;
      poc = j;
    }
  }
  if (!max) return null;
  let x = poc,
    y = poc,
    acc = max;
  while (acc < sum * 0.7 && (x > 0 || y < rows - 1)) {
    const d = x > 0 ? up[x - 1] + down[x - 1] : -1,
      w = y < rows - 1 ? up[y + 1] + down[y + 1] : -1;
    if (w >= d) {
      y++;
      acc += up[y] + down[y];
    } else {
      x--;
      acc += up[x] + down[x];
    }
  }
  return { a, z, lo, step, up, down, max, poc, va: [x, y] };
}
