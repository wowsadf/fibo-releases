import type { Bars } from './bars.ts';
import { withJosa } from './hangul.ts';
import { closedBefore, spread } from './higher.ts';
import { INDICATORS, PERIOD, canTf, compute, inputsOf, tfOf, type IndicatorUse } from './indicators.ts';
import type { TimeAxis } from './timeaxis.ts';

/** 지표로 만든 알림의 조건. 차트와 같은 계산을 쓰므로 화면에 보이는 값과 어긋나지 않는다 */
export interface IndCond {
  id: string;
  inputs: Record<string, number | string>;
  plot: string;
  /** 숫자면 그 값, 'close'면 종가, 그 밖에는 같은 지표의 다른 선 */
  to: number | string;
}
export type CrossOp = 'cross' | 'up' | 'down';
/** 알림을 만들 수 있는 지표. 지난 값이 바뀌는 것은 뺀다 */
export const canWatch = (id: string) => !!INDICATORS[id]?.per || canTf(id);
export const linesOf = (id: string) => (INDICATORS[id]?.plots ?? []).filter((p) => p.kind !== 'columns');

/** 처음 고르는 값: 차트 위의 선이면 종가와, 따로 있는 지표면 기준선이나 신호선과 견준다 */
export function firstCond(u: Pick<IndicatorUse, 'id' | 'inputs'>): IndCond {
  const d = INDICATORS[u.id],
    L = linesOf(u.id),
    h = d.hlines?.at(-1);
  return {
    id: u.id,
    inputs: u.inputs,
    plot: L[0].id,
    to: d.pane === 'main' ? 'close' : h !== undefined ? h : (L[1]?.id ?? 0),
  };
}
interface World {
  bars: Bars;
  axis: TimeAxis;
}
/** 봉마다, 그 봉에서 조건이 일어났는가. h는 지난 기간의 값을 쓰는 지표(전일 고가, 피벗)의 봉 */
export function indicatorHits(c: IndCond, op: CrossOp, w: World, h?: World): boolean[] {
  const d = INDICATORS[c.id];
  if (!d || !canWatch(c.id)) throw new Error('알림을 만들 수 없는 지표입니다');
  const u: IndicatorUse = { uid: '', id: c.id, inputs: c.inputs },
    n = w.bars.t.length;
  let v: Record<string, ArrayLike<number>>;
  if (d.per) {
    if (!h) throw new Error('지난 기간의 봉이 없습니다');
    v = spread(compute(u, h.bars, h.axis.cal), closedBefore(w.axis, n, h.axis, h.bars.t.length, true));
  } else v = compute(u, w.bars, w.axis.cal);
  const line = v[c.plot],
    other = typeof c.to === 'number' ? null : c.to === 'close' ? w.bars.c : v[c.to];
  if (!line || (other === undefined && typeof c.to !== 'number')) throw new Error('지표에 없는 선입니다');
  // 종가와 견줄 때는 움직이는 쪽이 종가다: "종가가 이 선 위로"
  const flip = c.to === 'close',
    x = (i: number) => (flip ? w.bars.c[i] : line[i]),
    y = (i: number) => (flip ? line[i] : other ? other[i] : (c.to as number));
  return Array.from({ length: n }, (_, i) => {
    if (!i) return false;
    const a = x(i - 1) - y(i - 1),
      b = x(i) - y(i);
    // 선이 옮겨 간 것(어제의 고가가 바뀜)만으로는 넘은 것이 아니다
    const from = d.per ? x(i - 1) - y(i) : a;
    return (op !== 'down' && from <= 0 && b > 0) || (op !== 'up' && from >= 0 && b < 0);
  });
}
/** 사람이 읽는 문장. past면 이미 일어난 일로 적는다 */
export function condText(c: IndCond, op: CrossOp, interval: string, past = false): string {
  const d = INDICATORS[c.id];
  if (!d) return '알 수 없는 지표';
  const use = { uid: '', id: c.id, inputs: c.inputs },
    v = inputsOf(use),
    // 신호선의 기간은 문장에 넣지 않는다
    base = d.per
      ? `${PERIOD[tfOf(use, interval) ?? ''] ?? ''}${c.id === 'pivot' ? ' 피벗' : ''}`
      : [
          d.short,
          ...d.inputs.filter((i) => (i.type === 'int' || i.type === 'num') && i.id !== 'g').map((i) => v[i.id]),
        ].join(' '),
    name = (id: string) => {
      const p = d.plots.find((q) => q.id === id);
      if (c.id === 'mas') return `${v['n' + id.slice(1)]}${v.kind === 'ema' ? '봉 지수 이평선' : '봉 이평선'}`;
      return !p || d.plots.length === 1 || p.name === d.short ? base : `${base} ${p.step ?? p.name}`;
    },
    A = c.to === 'close' ? '종가' : name(c.plot),
    B =
      c.to === 'close'
        ? name(c.plot)
        : typeof c.to === 'number'
          ? String(c.to)
          : (d.plots.find((q) => q.id === c.to)?.name ?? '');
  return `${withJosa(A, '이', '가')} ${
    op === 'cross'
      ? `${withJosa(B, '을', '를')} ${past ? '지남' : '지나면'}`
      : op === 'up'
        ? `${B} 위로 ${past ? '올라감' : '올라가면'}`
        : `${B} 아래로 ${past ? '내려감' : '내려가면'}`
  }`;
}
