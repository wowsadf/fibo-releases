/** 그림의 앞날 가격을 시각만 알면 구할 수 있는 조각으로 바꾼다 */
import { levelsAt, type Drawing, type World } from '../shared/drawing.ts';
import type { TimeAxis } from '../shared/timeaxis.ts';

/** [시작, 끝, 한 봉의 길이, 가격, 봉마다 더할 값, 봉마다 곱할 값(로그 눈금), 마지막 봉 번호] */
export type Piece = [number, number, number, number, number, number, number];
export interface Ahead {
  k: string;
  n: string;
  g: Piece[];
}
/** 그 봉에 속하는 첫 시각. 일봉은 그날의 장이 열리기 전 거래부터 그날의 봉에 속한다 */
export function startsAt(ax: TimeAxis, i: number): number {
  if (ax.iv.kind === 'min') return ax.keyAt(i);
  let d = ax.keyAt(i);
  while (!ax.cal.isOpen(d)) d++;
  return ax.cal.segments(d, true)[0].start;
}
const round = (x: number) => +x.toPrecision(11);
export function ahead(d: Drawing, w: World, level: number | null, from: number, until: number): Ahead[] {
  const { axis } = w,
    out = new Map<string, Ahead>(),
    many = levelsAt(d, w, axis.indexOf(from)).length > 1,
    at = (i: number) => levelsAt(d, w, i).filter((l) => level == null || Math.abs(l.level - level) < 1e-9);
  const put = (a: number, b: number, t0: number, end: number, step: number) => {
    const A = at(a),
      B = a === b ? A : at(b);
    // 구간 안에서 시작하거나 끝나는 선이 있으면 반으로 나눠 본다
    if (a !== b && (A.length !== B.length || A.some((l, i) => l.level !== B[i].level))) {
      const m = (a + b) >> 1;
      put(a, m, t0, t0 + (m - a + 1) * step, step);
      put(m + 1, b, t0 + (m + 1 - a) * step, end, step);
      return;
    }
    A.forEach((l, i) => {
      const k = String(l.level),
        n = b - a,
        q = B[i].price,
        log = w.scale === 'log',
        p: Piece = [
          t0,
          end,
          step,
          round(l.price),
          n && !log ? round((q - l.price) / n) : 0,
          n && log ? +Math.pow(q / l.price, 1 / n).toPrecision(15) : 0,
          n,
        ];
      if (!out.has(k)) out.set(k, { k, n: many ? `레벨 ${l.level} ` : '', g: [] });
      out.get(k)!.g.push(p);
    });
  };
  let i = axis.indexOf(from),
    t = startsAt(axis, i);
  while (t < until) {
    // 길이가 같은 봉이 이어지는 데까지 한 조각으로 묶는다. 장이 끝나는 봉은 다음 장까지 이어진다
    const a = i,
      t0 = t;
    let next = startsAt(axis, i + 1);
    const step = next - t;
    while (next < until) {
      const n2 = startsAt(axis, i + 2);
      if (n2 - next < step || t0 + (i + 1 - a) * step !== next) break;
      i++;
      t = next;
      next = n2;
      if (next - t !== step) break;
    }
    put(a, i, t0, next, step);
    i++;
    t = next;
  }
  return [...out.values()];
}
