import type { Bars } from './bars.ts';
import type { TimeAxis } from './timeaxis.ts';
import type { Placed, Wait } from './tvplace.ts';

/** 그림의 점. t는 UTC 초, p는 가격(splitAt 시점의 분할 기준). */
export interface Point {
  t: number;
  p: number;
  /** 봉 안에서의 치우침(-0.5~0.5). 붓처럼 봉에 맞추지 않는 그림만 쓴다. */ f?: number;
  /** TradingView의 원래 표기: t의 봉에서 iv 봉으로 n개 떨어진 곳. 같은 봉 간격의 차트에서는 이 봉 수를 그대로 쓴다. */
  a?: { t: number; n: number; iv: string; ext?: boolean };
}
/** 점의 봉 번호 */
export const indexOfPoint = (ax: TimeAxis, q: Point) =>
  q.a && q.a.iv === ax.iv.id && (ax.cal.id !== 'us' || !!q.a.ext === ax.ext)
    ? ax.indexOf(q.a.t) + q.a.n
    : ax.indexOf(q.t);
/** 점을 봉 단위로 옮긴다. 옮긴 점은 더 이상 원래 표기를 따르지 않는다. */
export const shiftPoint = (ax: TimeAxis, { a, ...q }: Point, di: number): Point =>
  di ? { ...q, t: ax.timeAt(indexOfPoint(ax, { ...q, a }) + di) } : a ? { ...q, a } : q;
export interface Level {
  v: number;
  color: string;
  on: boolean;
}
export interface Style {
  color: string;
  width: number;
  dash: 0 | 1 | 2;
  fill?: string;
  fillOn?: boolean;
  /** 레벨 사이 채움의 진하기 (0~1) */
  fillA?: number;
  extL?: boolean;
  extR?: boolean;
  arrowL?: boolean;
  arrowR?: boolean;
  textColor?: string;
  fontSize?: number;
  bold?: boolean;
  italic?: boolean;
  showLevels?: boolean;
  showPrices?: boolean;
  percent?: boolean;
  labelRight?: boolean;
  reverse?: boolean;
  mid?: boolean;
  target?: number;
  stop?: number; // 포지션 도구: 목표가·손절가
}
export interface Origin {
  src: 'tv';
  id: string;
  symbol: string;
  hash: string;
  verified: boolean;
  /** 복사한 원본 항목 그대로. 해석이 바뀌면 여기서 다시 계산한다 */
  raw: unknown;
  /** 이 그림이 들어 있던 클립보드 묶음 (import 자료의 이름) */
  clip?: string;
  /** 자리를 계산한 규칙의 번호와 그때 나온 시각. 지금 점과 다르면 사용자가 옮긴 것이다 */
  rule?: number;
  at?: number[];
  /** 봉을 센 방법과 다른 후보 */
  how?: Placed['how'];
  bars?: number[];
  cal?: number[];
  view?: string;
  lack?: Wait;
  sure?: number;
  /** 복사한 가격이 이미 분할 뒤의 값이라 분할 기준을 봉과 견주어 바로잡았다 */
  split?: boolean;
}
export interface Drawing {
  id: string;
  symbol: string;
  type: ToolType;
  points: Point[];
  style: Style;
  levels?: Level[];
  text?: string;
  name?: string;
  z: number;
  visible: boolean;
  locked: boolean;
  splitAt: number;
  createdAt: number;
  pane?: string;
  /** 보여 줄 봉 간격 범위(초). 없으면 모든 간격에서 보인다. */
  range?: [number, number];
  origin?: Origin;
  /** 과거 봉이 모자라 자리를 정하지 못한 그림. 보관만 하고 그리지 않는다 */
  wait?: Wait;
}

export type Scale = 'lin' | 'log';
export const toS = (p: number, s: Scale) => (s === 'log' ? Math.log(Math.max(p, 1e-9)) : p);
export const fromS = (v: number, s: Scale) => (s === 'log' ? Math.exp(v) : v);

/** 세계 좌표: x = 봉 번호, y = 눈금값(선형이면 가격, 로그면 ln 가격). 화면은 여기에 1차 변환만 한다. */
export interface W {
  x: number;
  y: number;
}
export type Prim =
  | {
      k: 'line';
      a: W;
      b: W;
      L: boolean;
      R: boolean;
      color: string;
      width: number;
      dash: number;
      level?: number;
      arrowL?: boolean;
      arrowR?: boolean;
      silent?: boolean;
    }
  | {
      k: 'poly';
      pts: W[];
      closed: boolean;
      color?: string;
      width: number;
      dash: number;
      fill?: string;
      smooth?: boolean;
      silent?: boolean;
    }
  | { k: 'band'; a: W; b: W; c: W; d: W; L: boolean; R: boolean; fill: string }
  | {
      k: 'text';
      at: W;
      text: string;
      color: string;
      size: number;
      dx: number;
      dy: number;
      align: 'left' | 'center' | 'right';
      base: 'top' | 'middle' | 'bottom';
      bg?: string;
      border?: string;
      bold?: boolean;
      italic?: boolean;
      edge?: 'left' | 'right';
      slope?: W;
    };

export interface BuildCtx {
  P: W[];
  raw: Point[];
  d: Drawing;
  scale: Scale;
  axis: TimeAxis;
  bars: Bars;
  /** 세계 1단위의 화면 픽셀 수 (원처럼 화면 비율이 필요한 도형 전용) */
  ux: number;
  uy: number;
  fmt(p: number): string;
  up: string;
  down: string;
  ink: string;
}

const seg = (c: BuildCtx, a: W, b: W, o: Partial<Extract<Prim, { k: 'line' }>> = {}): Prim => {
  const s = c.d.style;
  return { k: 'line', a, b, L: !!s.extL, R: !!s.extR, color: s.color, width: s.width, dash: s.dash, ...o };
};
const lerp = (a: W, b: W, t: number): W => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
const add = (a: W, b: W): W => ({ x: a.x + b.x, y: a.y + b.y });
const sub = (a: W, b: W): W => ({ x: a.x - b.x, y: a.y - b.y });
const mul = (a: W, k: number): W => ({ x: a.x * k, y: a.y * k });
/** 직선 ab의 x에서의 높이 */
export const yAt = (a: W, b: W, x: number) => (a.x === b.x ? a.y : a.y + ((b.y - a.y) * (x - a.x)) / (b.x - a.x));
export const alpha = (color: string, a: number) => {
  const [r, g, b] = rgba(color);
  return `rgba(${r}, ${g}, ${b}, ${a})`;
};
export function rgba(c: string): [number, number, number, number] {
  const h = /^#([0-9a-f]{3,8})$/i.exec(c);
  if (h) {
    const x = h[1].length < 6 ? [...h[1]].map((q) => q + q).join('') : h[1];
    return [0, 2, 4]
      .map((i) => parseInt(x.slice(i, i + 2), 16))
      .concat(x.length === 8 ? parseInt(x.slice(6), 16) / 255 : 1) as [number, number, number, number];
  }
  const m = /^rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)(?:[\s,/]+([\d.]+))?\s*\)$/i.exec(c);
  return m ? [+m[1], +m[2], +m[3], m[4] === undefined ? 1 : +m[4]] : [128, 128, 128, 1];
}
const txt = (c: BuildCtx, at: W, text: string, o: Partial<Extract<Prim, { k: 'text' }>> = {}): Prim => ({
  k: 'text',
  at,
  text,
  color: c.d.style.textColor ?? c.d.style.color,
  size: c.d.style.fontSize ?? 12,
  dx: 6,
  dy: 0,
  align: 'left',
  base: 'middle',
  bold: c.d.style.bold,
  italic: c.d.style.italic,
  ...o,
});
const lv = (c: BuildCtx) => (c.d.levels ?? []).filter((l) => l.on);
const label = (c: BuildCtx, l: Level, price: number) => {
  const s = c.d.style,
    a: string[] = [];
  if (s.showLevels) a.push(s.percent ? `${+(l.v * 100).toFixed(2)}%` : String(l.v));
  if (s.showPrices) a.push(s.showLevels ? `(${c.fmt(price)})` : c.fmt(price));
  return a.join(' ');
};
const pct = (a: number, b: number) => `${b >= a ? '+' : '−'}${Math.abs(((b - a) / a) * 100).toFixed(2)}%`;
const lineLabel = (c: BuildCtx, a: W, b: W): Prim[] =>
  c.d.text
    ? [txt(c, lerp(a, b, 0.5), c.d.text, { dx: 0, dy: -6, align: 'center', base: 'bottom', slope: sub(b, a) })]
    : [];

/** 평행 레벨 묶음: 기준선 AB에서 C까지의 세로 거리를 레벨 1로 잡는다 */
function parallel(c: BuildCtx, A: W, B: W, C: W, bands = true): Prim[] {
  const out: Prim[] = [],
    off = C.y - yAt(A, B, C.x),
    L = lv(c),
    s = c.d.style;
  const at = (v: number): [W, W] => [
    { x: A.x, y: A.y + off * v },
    { x: B.x, y: B.y + off * v },
  ];
  if (s.fillOn && bands) {
    const sorted = [...L].sort((x, y) => x.v - y.v);
    for (let i = 1; i < sorted.length; i++) {
      const [a, b] = at(sorted[i - 1].v),
        [d, e] = at(sorted[i].v);
      out.push({ k: 'band', a, b, c: e, d, L: !!s.extL, R: !!s.extR, fill: alpha(sorted[i].color, s.fillA ?? 0.1) });
    }
  }
  for (const l of L) {
    const [a, b] = at(l.v);
    out.push(seg(c, a, b, { color: l.color, level: l.v }));
    const q = s.labelRight ? b : a,
      w = label(c, l, fromS(q.y, c.scale));
    if (w)
      out.push(
        txt(c, q, w, {
          color: l.color,
          dx: s.labelRight ? 6 : -6,
          align: s.labelRight ? 'left' : 'right',
          edge: s.labelRight ? 'right' : 'left',
        }),
      );
  }
  return out;
}
/** 가격 비율로 놓이는 가로 레벨 (되돌림·확장) */
function horizontals(c: BuildCtx, x1: number, x2: number, price: (v: number) => number): Prim[] {
  const s = c.d.style,
    out: Prim[] = [],
    L = lv(c),
    a = Math.min(x1, x2),
    b = Math.max(x1, x2);
  const y = (v: number) => toS(price(v), c.scale);
  if (s.fillOn) {
    const o = [...L].sort((m, n) => m.v - n.v);
    for (let i = 1; i < o.length; i++)
      out.push({
        k: 'band',
        a: { x: a, y: y(o[i - 1].v) },
        b: { x: b, y: y(o[i - 1].v) },
        c: { x: b, y: y(o[i].v) },
        d: { x: a, y: y(o[i].v) },
        L: !!s.extL,
        R: !!s.extR,
        fill: alpha(o[i].color, s.fillA ?? 0.1),
      });
  }
  for (const l of L) {
    const p = price(l.v);
    if (c.scale === 'log' && p <= 0) continue;
    out.push(seg(c, { x: a, y: y(l.v) }, { x: b, y: y(l.v) }, { color: l.color, level: l.v }));
    const w = label(c, l, p);
    if (w)
      out.push(
        txt(c, { x: s.labelRight ? b : a, y: y(l.v) }, w, {
          color: l.color,
          dx: s.labelRight ? 6 : -6,
          align: s.labelRight ? 'left' : 'right',
          edge: s.labelRight ? 'right' : 'left',
        }),
      );
  }
  return out;
}
function ellipse(
  c: BuildCtx,
  o: W,
  rx: number,
  ry: number,
  from = 0,
  to = Math.PI * 2,
  extra: Partial<Extract<Prim, { k: 'poly' }>> = {},
): Prim {
  const pts: W[] = [],
    n = 72,
    full = to - from >= Math.PI * 2 - 1e-9;
  for (let i = 0; i < n + (full ? 0 : 1); i++) {
    const a = from + ((to - from) * i) / n;
    pts.push({ x: o.x + Math.cos(a) * rx, y: o.y + Math.sin(a) * ry });
  }
  const s = c.d.style;
  return {
    k: 'poly',
    pts,
    closed: full,
    color: s.color,
    width: s.width,
    dash: s.dash,
    fill: s.fillOn && full ? s.fill : undefined,
    ...extra,
  };
}
const pxDist = (c: BuildCtx, a: W, b: W) => Math.hypot((b.x - a.x) * c.ux, (b.y - a.y) * c.uy);
const shape = (c: BuildCtx, pts: W[], closed = true, extra: Partial<Extract<Prim, { k: 'poly' }>> = {}): Prim => ({
  k: 'poly',
  pts,
  closed,
  color: c.d.style.color,
  width: c.d.style.width,
  dash: c.d.style.dash,
  fill: c.d.style.fillOn && closed ? c.d.style.fill : undefined,
  ...extra,
});
const chain = (c: BuildCtx, names: string[], fills: number[][] = []): Prim[] => {
  const P = c.P,
    out: Prim[] = fills
      .filter((f) => f.every((i) => P[i]))
      .map((f) =>
        shape(
          c,
          f.map((i) => P[i]),
          true,
          { color: undefined, fill: c.d.style.fill },
        ),
      );
  out.push(shape(c, P, false));
  P.forEach((p, i) => {
    const q = P[i - 1] ?? P[i + 1],
      up = q ? p.y >= q.y : true;
    if (names[i])
      out.push(
        txt(c, p, names[i], { dx: 0, dy: up ? -8 : 8, align: 'center', base: up ? 'bottom' : 'top', bold: true }),
      );
  });
  return out;
};
function fork(c: BuildCtx, base: (A: W, B: W, C: W) => [W, W]): Prim[] {
  const [A, B, C] = c.P;
  if (!C) return B ? [seg(c, A, B, { L: false, R: false })] : [];
  const m = lerp(B, C, 0.5),
    [o, dir] = base(A, B, C),
    out: Prim[] = [seg(c, B, C, { L: false, R: false, silent: true })];
  const v = sub(m, o),
    half = sub(C, m);
  void dir;
  if (o !== A) out.push(seg(c, A, B, { L: false, R: false, dash: 2, silent: true }));
  out.push(seg(c, o, m, { L: false, R: true, level: 0 }));
  for (const l of lv(c))
    for (const k of l.v === 0 ? [] : [-1, 1]) {
      const p = add(m, mul(half, k * l.v));
      out.push(seg(c, p, add(p, v), { L: false, R: true, color: l.color, level: k * l.v }));
    }
  return out;
}
const range = (c: BuildCtx) => {
  const a = Math.round(Math.min(c.P[0].x, c.P[1]?.x ?? c.P[0].x)),
    b = Math.round(Math.max(c.P[0].x, c.P[1]?.x ?? c.P[0].x));
  return [Math.max(0, a), Math.min(c.bars.c.length - 1, b)] as const;
};

const FIB = (pairs: [number, string, boolean?][]): Level[] => pairs.map(([v, color, on = true]) => ({ v, color, on }));
const C = {
  gray: '#7d8b8f',
  red: '#c8503f',
  amber: '#c98a1b',
  green: '#2f8f5b',
  teal: '#1f8a8a',
  blue: '#2f74b5',
  indigo: '#5a62b8',
  plum: '#9a4f8f',
};
const RETR = FIB([
  [0, C.gray],
  [0.236, C.red],
  [0.382, C.amber],
  [0.5, C.green],
  [0.618, C.teal],
  [0.786, C.blue],
  [1, C.gray],
  [1.272, C.indigo, false],
  [1.414, C.indigo, false],
  [1.618, C.blue],
  [2, C.plum, false],
  [2.618, C.red],
  [3.618, C.plum, false],
  [4.236, C.plum, false],
]);
const CHAN = FIB([
  [0, C.blue],
  [0.5, C.blue],
  [1, C.blue],
  [1.5, C.blue],
  [2, C.blue],
  [2.5, C.blue, false],
  [3, C.blue, false],
  [0.236, C.red, false],
  [0.382, C.amber, false],
  [0.618, C.teal, false],
  [0.786, C.indigo, false],
  [1.618, C.plum, false],
  [2.618, C.plum, false],
  [-0.5, C.blue, false],
  [-1, C.blue, false],
]);

export interface Tool {
  name: string;
  icon: string;
  group: ToolGroup;
  /** 점 개수. 0은 자유곡선, -1은 원하는 만큼(두 번 눌러 끝) */ n: number;
  style?: Partial<Style>;
  levels?: Level[];
  text?: string;
  build(c: BuildCtx): Prim[];
  /** 설정 창에 보여 줄 선택 항목 */
  opts?: ('ext' | 'fill' | 'levels' | 'text' | 'arrows' | 'labels' | 'mid' | 'reverse')[];
  key?: string;
}
export type ToolGroup = '선' | '채널' | '피보나치' | '갠' | '도형' | '글' | '측정' | '패턴';

const tool = <T extends Record<string, Tool>>(t: T) => t;
export const TOOLS = tool({
  trend: {
    name: '추세선',
    icon: 'trend',
    group: '선',
    n: 2,
    opts: ['ext', 'arrows', 'text'],
    key: 'Alt+T',
    build: (c) =>
      c.P[1]
        ? [
            seg(c, c.P[0], c.P[1], { arrowL: c.d.style.arrowL, arrowR: c.d.style.arrowR }),
            ...lineLabel(c, c.P[0], c.P[1]),
          ]
        : [],
  },
  ray: {
    name: '반직선',
    icon: 'ray',
    group: '선',
    n: 2,
    style: { extR: true },
    opts: ['ext', 'text'],
    build: (c) =>
      c.P[1]
        ? [
            seg(c, c.P[0], c.P[1], c.P[1].x >= c.P[0].x ? {} : { L: c.d.style.extR, R: c.d.style.extL }),
            ...lineLabel(c, c.P[0], c.P[1]),
          ]
        : [],
  },
  extended: {
    name: '연장선',
    icon: 'extended',
    group: '선',
    n: 2,
    style: { extL: true, extR: true },
    opts: ['ext', 'text'],
    build: (c) => (c.P[1] ? [seg(c, c.P[0], c.P[1]), ...lineLabel(c, c.P[0], c.P[1])] : []),
  },
  info: {
    name: '정보선',
    icon: 'info',
    group: '선',
    n: 2,
    opts: ['ext'],
    build: (c) => {
      const [a, b] = c.P;
      if (!b) return [];
      const [p, q] = c.raw,
        deg = (Math.atan2((b.y - a.y) * c.uy, (b.x - a.x) * c.ux) * 180) / Math.PI;
      return [
        seg(c, a, b),
        txt(c, b, `${c.fmt(q.p - p.p)} (${pct(p.p, q.p)})  ${Math.round(b.x - a.x)}봉  ${deg.toFixed(1)}°`, {
          dx: 10,
          bg: 'paper',
          border: c.d.style.color,
        }),
      ];
    },
  },
  arrow: {
    name: '화살표',
    icon: 'arrow',
    group: '선',
    n: 2,
    style: { arrowR: true },
    opts: ['arrows', 'text'],
    build: (c) =>
      c.P[1]
        ? [
            seg(c, c.P[0], c.P[1], { arrowL: c.d.style.arrowL, arrowR: c.d.style.arrowR }),
            ...lineLabel(c, c.P[0], c.P[1]),
          ]
        : [],
  },
  hline: {
    name: '수평선',
    icon: 'hline',
    group: '선',
    n: 1,
    key: 'Alt+H',
    opts: ['text', 'labels'],
    build: (c) => {
      const [a] = c.P;
      return [
        seg(c, a, { x: a.x + 1, y: a.y }, { L: true, R: true }),
        ...(c.d.text ? [txt(c, a, c.d.text, { dy: 5, base: 'bottom', align: 'right', dx: -8, edge: 'right' })] : []),
      ];
    },
  },
  hray: {
    name: '수평 반직선',
    icon: 'hray',
    group: '선',
    n: 1,
    key: 'Alt+J',
    opts: ['text'],
    build: (c) => {
      const [a] = c.P;
      return [
        seg(c, a, { x: a.x + 1, y: a.y }, { L: false, R: true }),
        ...(c.d.text ? [txt(c, a, c.d.text, { dy: -6, base: 'bottom' })] : []),
      ];
    },
  },
  vline: {
    name: '수직선',
    icon: 'vline',
    group: '선',
    n: 1,
    key: 'Alt+V',
    opts: ['text'],
    build: (c) => {
      const [a] = c.P;
      return [
        {
          k: 'poly',
          pts: [
            { x: a.x, y: -Infinity },
            { x: a.x, y: Infinity },
          ],
          closed: false,
          color: c.d.style.color,
          width: c.d.style.width,
          dash: c.d.style.dash,
        },
        ...(c.d.text ? [txt(c, a, c.d.text)] : []),
      ];
    },
  },
  cross: {
    name: '십자선',
    icon: 'cross',
    group: '선',
    n: 1,
    key: 'Alt+C',
    build: (c) => [
      ...TOOLS.hline.build({ ...c, d: { ...c.d, text: '' } }),
      ...TOOLS.vline.build({ ...c, d: { ...c.d, text: '' } }),
    ],
  },
  path: {
    name: '꺾은선',
    icon: 'path',
    group: '선',
    n: -1,
    style: { arrowR: false },
    opts: ['fill'],
    build: (c) => [shape(c, c.P, false)],
  },

  fibChannel: {
    name: '피보나치 채널',
    icon: 'fibChannel',
    group: '피보나치',
    n: 3,
    key: 'Alt+N',
    style: { extL: true, extR: true },
    levels: CHAN,
    opts: ['levels', 'ext', 'fill', 'labels'],
    build: (c) => (c.P[2] ? parallel(c, c.P[0], c.P[1], c.P[2]) : c.P[1] ? [seg(c, c.P[0], c.P[1])] : []),
  },
  fibRetr: {
    name: '피보나치 되돌림',
    icon: 'fibRetr',
    group: '피보나치',
    n: 2,
    key: 'Alt+F',
    style: { showLevels: true, showPrices: true, mid: true },
    levels: RETR,
    opts: ['levels', 'ext', 'fill', 'labels', 'reverse', 'mid'],
    build: (c) => {
      const [a, b] = c.P;
      if (!b) return [];
      const [p, q] = c.d.style.reverse ? [c.raw[1].p, c.raw[0].p] : [c.raw[0].p, c.raw[1].p];
      return [
        ...(c.d.style.mid ? [seg(c, a, b, { L: false, R: false, dash: 2, silent: true })] : []),
        ...horizontals(c, a.x, b.x, (v) => q + (p - q) * v),
      ];
    },
  },
  fibExt: {
    name: '추세 기반 피보나치 확장',
    icon: 'fibExt',
    group: '피보나치',
    n: 3,
    style: { showLevels: true, showPrices: true, mid: true },
    levels: RETR,
    opts: ['levels', 'ext', 'fill', 'labels', 'reverse', 'mid'],
    build: (c) => {
      const [a, b, d] = c.P;
      if (!b) return [];
      const g = [seg(c, a, b, { L: false, R: false, dash: 2, silent: true })];
      if (!d) return g;
      g.push(seg(c, b, d, { L: false, R: false, dash: 2, silent: true }));
      const [p, q, r] = c.raw.map((x) => x.p),
        k = c.d.style.reverse ? -1 : 1;
      return [...(c.d.style.mid ? g : []), ...horizontals(c, b.x, d.x, (v) => r + (q - p) * v * k)];
    },
  },
  fibTime: {
    name: '피보나치 시간대',
    icon: 'fibTime',
    group: '피보나치',
    n: 2,
    style: { showLevels: true },
    levels: FIB([
      [0, C.gray],
      [1, C.blue],
      [2, C.blue],
      [3, C.blue],
      [5, C.blue],
      [8, C.blue],
      [13, C.blue],
      [21, C.blue],
      [34, C.blue],
      [55, C.blue],
      [89, C.blue],
    ]),
    opts: ['levels', 'labels'],
    build: (c) => {
      const [a, b] = c.P;
      if (!b) return [];
      return [
        seg(c, a, b, { L: false, R: false, dash: 2, silent: true }),
        ...lv(c).flatMap((l): Prim[] => {
          const x = a.x + (b.x - a.x) * l.v;
          return [
            {
              k: 'poly',
              pts: [
                { x, y: -Infinity },
                { x, y: Infinity },
              ],
              closed: false,
              color: l.color,
              width: c.d.style.width,
              dash: c.d.style.dash,
            },
            ...(c.d.style.showLevels
              ? [txt(c, { x, y: -Infinity }, String(l.v), { color: l.color, dx: 4, dy: -6, base: 'bottom' as const })]
              : []),
          ];
        }),
      ];
    },
  },
  fibFan: {
    name: '피보나치 부채',
    icon: 'fibFan',
    group: '피보나치',
    n: 2,
    style: { showLevels: true },
    levels: FIB([
      [0, C.gray],
      [0.25, C.amber],
      [0.382, C.green],
      [0.5, C.teal],
      [0.618, C.blue],
      [0.75, C.indigo],
      [1, C.gray],
    ]),
    opts: ['levels', 'labels'],
    build: (c) => {
      const [a, b] = c.P;
      if (!b) return [];
      return lv(c).flatMap((l): Prim[] => {
        const p = { x: b.x, y: b.y + (a.y - b.y) * l.v };
        const f = b.x >= a.x;
        return [
          seg(c, a, p, { L: !f, R: f, color: l.color, level: l.v }),
          ...(c.d.style.showLevels ? [txt(c, p, String(l.v), { color: l.color })] : []),
        ];
      });
    },
  },
  fibCircles: {
    name: '피보나치 원',
    icon: 'fibCircles',
    group: '피보나치',
    n: 2,
    levels: FIB([
      [0.236, C.red],
      [0.382, C.amber],
      [0.5, C.green],
      [0.618, C.teal],
      [0.786, C.blue],
      [1, C.gray],
      [1.618, C.indigo],
      [2.618, C.plum],
    ]),
    opts: ['levels'],
    build: (c) => {
      const [a, b] = c.P;
      if (!b) return [];
      const r = pxDist(c, a, b);
      return [
        seg(c, a, b, { L: false, R: false, dash: 2, silent: true }),
        ...lv(c).map((l) =>
          ellipse(c, a, (r * l.v) / c.ux, (r * l.v) / c.uy, 0, Math.PI * 2, { color: l.color, fill: undefined }),
        ),
      ];
    },
  },

  channel: {
    name: '평행 채널',
    icon: 'channel',
    group: '채널',
    n: 3,
    style: { fillOn: true, fill: alpha(C.blue, 0.1), mid: true },
    opts: ['ext', 'fill', 'mid'],
    build: (c) => {
      const [a, b, d] = c.P;
      if (!b) return [];
      if (!d) return [seg(c, a, b)];
      const off = d.y - yAt(a, b, d.x),
        e = { x: a.x, y: a.y + off },
        f = { x: b.x, y: b.y + off },
        s = c.d.style;
      return [
        ...(s.fillOn && s.fill
          ? [{ k: 'band' as const, a, b, c: f, d: e, L: !!s.extL, R: !!s.extR, fill: s.fill }]
          : []),
        seg(c, a, b, { level: 0 }),
        seg(c, e, f, { level: 1 }),
        ...(s.mid ? [seg(c, lerp(a, e, 0.5), lerp(b, f, 0.5), { dash: 2, level: 0.5 })] : []),
      ];
    },
  },
  regression: {
    name: '회귀 추세',
    icon: 'regression',
    group: '채널',
    n: 2,
    style: { fillOn: true, fill: alpha(C.blue, 0.08) },
    opts: ['ext', 'fill'],
    build: (c) => {
      if (!c.P[1]) return [];
      const [a, b] = range(c),
        n = b - a + 1;
      if (n < 2) return [];
      let sx = 0,
        sy = 0,
        xy = 0,
        xx = 0;
      for (let i = 0; i < n; i++) {
        const y = toS(c.bars.c[a + i], c.scale);
        sx += i;
        sy += y;
        xy += i * y;
        xx += i * i;
      }
      const m = (n * xy - sx * sy) / (n * xx - sx * sx),
        k = (sy - m * sx) / n;
      let v = 0;
      for (let i = 0; i < n; i++) v += (toS(c.bars.c[a + i], c.scale) - (k + m * i)) ** 2;
      const sd = Math.sqrt(v / n),
        at = (q: number): [W, W] => [
          { x: a, y: k + q },
          { x: b, y: k + m * (n - 1) + q },
        ],
        [u1, u2] = at(2 * sd),
        [l1, l2] = at(-2 * sd),
        [m1, m2] = at(0),
        s = c.d.style;
      return [
        ...(s.fillOn && s.fill
          ? [{ k: 'band' as const, a: u1, b: u2, c: l2, d: l1, L: !!s.extL, R: !!s.extR, fill: s.fill }]
          : []),
        seg(c, u1, u2, { level: 2 }),
        seg(c, l1, l2, { level: -2 }),
        seg(c, m1, m2, { dash: 2, level: 0 }),
      ];
    },
  },
  flat: {
    name: '평평한 천장·바닥',
    icon: 'flat',
    group: '채널',
    n: 3,
    style: { fillOn: true, fill: alpha(C.teal, 0.1) },
    opts: ['ext', 'fill'],
    build: (c) => {
      const [a, b, d] = c.P;
      if (!b) return [];
      if (!d) return [seg(c, a, b)];
      const e = { x: a.x, y: d.y },
        f = { x: b.x, y: d.y },
        s = c.d.style;
      return [
        ...(s.fillOn && s.fill
          ? [{ k: 'band' as const, a, b, c: f, d: e, L: !!s.extL, R: !!s.extR, fill: s.fill }]
          : []),
        seg(c, a, b, { level: 0 }),
        seg(c, e, f, { level: 1 }),
      ];
    },
  },
  pitchfork: {
    name: '피치포크',
    icon: 'pitchfork',
    group: '채널',
    n: 3,
    levels: FIB([
      [0.25, C.amber, false],
      [0.382, C.amber, false],
      [0.5, C.teal],
      [0.618, C.teal, false],
      [1, C.blue],
      [1.5, C.indigo, false],
      [2, C.indigo, false],
    ]),
    opts: ['levels'],
    build: (c) => fork(c, (A) => [A, A]),
  },
  schiff: {
    name: '시프 피치포크',
    icon: 'schiff',
    group: '채널',
    n: 3,
    levels: FIB([
      [0.5, C.teal],
      [1, C.blue],
      [1.5, C.indigo, false],
      [2, C.indigo, false],
    ]),
    opts: ['levels'],
    build: (c) => fork(c, (A, B) => [{ x: A.x, y: (A.y + B.y) / 2 }, A]),
  },
  mschiff: {
    name: '수정 시프 피치포크',
    icon: 'schiff',
    group: '채널',
    n: 3,
    levels: FIB([
      [0.5, C.teal],
      [1, C.blue],
      [1.5, C.indigo, false],
      [2, C.indigo, false],
    ]),
    opts: ['levels'],
    build: (c) => fork(c, (A, B) => [lerp(A, B, 0.5), A]),
  },

  gannFan: {
    name: '갠 부채',
    icon: 'gannFan',
    group: '갠',
    n: 2,
    style: { showLevels: true },
    opts: ['labels'],
    build: (c) => {
      const [a, b] = c.P;
      if (!b || a.x === b.x) return [];
      const m = (b.y - a.y) / (b.x - a.x),
        f = b.x > a.x;
      return (
        [
          [1, 8],
          [1, 4],
          [1, 3],
          [1, 2],
          [1, 1],
          [2, 1],
          [3, 1],
          [4, 1],
          [8, 1],
        ] as const
      ).flatMap(([p, t], i): Prim[] => {
        const e = { x: b.x, y: a.y + (m * (b.x - a.x) * p) / t },
          col = i === 4 ? c.d.style.color : alpha(c.d.style.color, 0.65);
        return [
          seg(c, a, e, { L: !f, R: f, color: col, level: p / t }),
          ...(c.d.style.showLevels
            ? [txt(c, i > 4 ? { x: a.x + ((b.x - a.x) * t) / p, y: b.y } : e, `${p}/${t}`, { color: col, size: 11 })]
            : []),
        ];
      });
    },
  },
  gannBox: {
    name: '갠 상자',
    icon: 'gannBox',
    group: '갠',
    n: 2,
    levels: FIB([
      [0, C.gray],
      [0.25, C.amber],
      [0.382, C.green],
      [0.5, C.teal],
      [0.618, C.blue],
      [0.75, C.indigo],
      [1, C.gray],
    ]),
    opts: ['levels'],
    build: (c) => {
      const [a, b] = c.P;
      if (!b) return [];
      return lv(c).flatMap((l) => {
        const x = a.x + (b.x - a.x) * l.v,
          y = a.y + (b.y - a.y) * l.v,
          o = { L: false, R: false, color: l.color };
        return [
          seg(c, { x: a.x, y }, { x: b.x, y }, { ...o, level: l.v }),
          shape(
            c,
            [
              { x, y: a.y },
              { x, y: b.y },
            ],
            false,
            { color: l.color },
          ),
        ];
      });
    },
  },

  rect: {
    name: '사각형',
    icon: 'rect',
    group: '도형',
    n: 2,
    key: 'Alt+Shift+R',
    style: { fillOn: true, fill: alpha(C.blue, 0.12) },
    opts: ['fill', 'text', 'ext', 'mid'],
    build: (c) => {
      const [a, b] = c.P;
      if (!b) return [];
      const s = c.d.style,
        x1 = Math.min(a.x, b.x),
        x2 = Math.max(a.x, b.x),
        y1 = a.y,
        y2 = b.y,
        o = { L: !!s.extL, R: !!s.extR };
      return [
        ...(s.fillOn && s.fill
          ? [
              {
                k: 'band' as const,
                a: { x: x1, y: y1 },
                b: { x: x2, y: y1 },
                c: { x: x2, y: y2 },
                d: { x: x1, y: y2 },
                ...o,
                fill: s.fill,
              },
            ]
          : []),
        seg(c, { x: x1, y: y1 }, { x: x2, y: y1 }, { ...o, level: 0 }),
        seg(c, { x: x1, y: y2 }, { x: x2, y: y2 }, { ...o, level: 1 }),
        ...(s.extL
          ? []
          : [
              shape(
                c,
                [
                  { x: x1, y: y1 },
                  { x: x1, y: y2 },
                ],
                false,
              ),
            ]),
        ...(s.extR
          ? []
          : [
              shape(
                c,
                [
                  { x: x2, y: y1 },
                  { x: x2, y: y2 },
                ],
                false,
              ),
            ]),
        ...(s.mid
          ? [seg(c, { x: x1, y: (y1 + y2) / 2 }, { x: x2, y: (y1 + y2) / 2 }, { ...o, dash: 2, level: 0.5 })]
          : []),
        ...(c.d.text ? [txt(c, { x: (x1 + x2) / 2, y: (y1 + y2) / 2 }, c.d.text, { dx: 0, align: 'center' })] : []),
      ];
    },
  },
  rotRect: {
    name: '기울인 사각형',
    icon: 'rotRect',
    group: '도형',
    n: 3,
    style: { fillOn: true, fill: alpha(C.blue, 0.12) },
    opts: ['fill'],
    build: (c) => {
      const [a, b, d] = c.P;
      if (!b) return [];
      if (!d) return [seg(c, a, b, { L: false, R: false })];
      const vx = (b.x - a.x) * c.ux,
        vy = (b.y - a.y) * c.uy,
        l = Math.hypot(vx, vy) || 1,
        nx = -vy / l,
        ny = vx / l,
        h = (d.x - a.x) * c.ux * nx + (d.y - a.y) * c.uy * ny,
        o = { x: (nx * h) / c.ux, y: (ny * h) / c.uy };
      return [shape(c, [a, b, add(b, o), add(a, o)])];
    },
  },
  ellipse: {
    name: '타원',
    icon: 'ellipse',
    group: '도형',
    n: 2,
    style: { fillOn: true, fill: alpha(C.plum, 0.12) },
    opts: ['fill', 'text'],
    build: (c) => {
      const [a, b] = c.P;
      if (!b) return [];
      const o = lerp(a, b, 0.5);
      return [
        ellipse(c, o, Math.abs(b.x - a.x) / 2, Math.abs(b.y - a.y) / 2),
        ...(c.d.text ? [txt(c, o, c.d.text, { dx: 0, align: 'center' })] : []),
      ];
    },
  },
  circle: {
    name: '원',
    icon: 'circle',
    group: '도형',
    n: 2,
    style: { fillOn: true, fill: alpha(C.plum, 0.12) },
    opts: ['fill'],
    build: (c) => {
      const [a, b] = c.P;
      if (!b) return [];
      const r = pxDist(c, a, b);
      return [ellipse(c, a, r / c.ux, r / c.uy)];
    },
  },
  triangle: {
    name: '삼각형',
    icon: 'triangle',
    group: '도형',
    n: 3,
    style: { fillOn: true, fill: alpha(C.green, 0.12) },
    opts: ['fill'],
    build: (c) => [shape(c, c.P, c.P.length > 2)],
  },
  brush: { name: '붓', icon: 'brush', group: '도형', n: 0, build: (c) => [shape(c, c.P, false, { smooth: true })] },
  marker: {
    name: '형광펜',
    icon: 'marker',
    group: '도형',
    n: 0,
    style: { width: 16, color: alpha(C.amber, 0.35) },
    build: (c) => [shape(c, c.P, false, { smooth: true })],
  },

  text: {
    name: '글',
    icon: 'text',
    group: '글',
    n: 1,
    text: '글',
    style: { fontSize: 14 },
    opts: ['text'],
    build: (c) => [txt(c, c.P[0], c.d.text || '글', { dx: 0, base: 'top' })],
  },
  note: {
    name: '말풍선',
    icon: 'note',
    group: '글',
    n: 2,
    text: '메모',
    opts: ['text'],
    build: (c) =>
      c.P[1]
        ? [
            seg(c, c.P[0], c.P[1], { L: false, R: false }),
            txt(c, c.P[1], c.d.text || '메모', { dx: 0, align: 'center', bg: 'paper', border: c.d.style.color }),
          ]
        : [],
  },
  priceLabel: {
    name: '가격표',
    icon: 'priceLabel',
    group: '글',
    n: 1,
    build: (c) => [txt(c, c.P[0], c.fmt(c.raw[0].p), { dx: 10, dy: -14, bg: c.d.style.color, color: '#ffffff' })],
  },
  arrowUp: {
    name: '위 화살표',
    icon: 'arrowUp',
    group: '글',
    n: 1,
    text: '',
    style: { color: C.green },
    opts: ['text'],
    build: (c) => [
      seg(
        c,
        { x: c.P[0].x, y: c.P[0].y - 26 / c.uy },
        { x: c.P[0].x, y: c.P[0].y - 4 / c.uy },
        { arrowR: true, width: 2, L: false, R: false },
      ),
      ...(c.d.text ? [txt(c, c.P[0], c.d.text, { dx: 0, dy: 32, align: 'center', base: 'top' })] : []),
    ],
  },
  arrowDown: {
    name: '아래 화살표',
    icon: 'arrowDown',
    group: '글',
    n: 1,
    text: '',
    style: { color: C.red },
    opts: ['text'],
    build: (c) => [
      seg(
        c,
        { x: c.P[0].x, y: c.P[0].y + 26 / c.uy },
        { x: c.P[0].x, y: c.P[0].y + 4 / c.uy },
        { arrowR: true, width: 2, L: false, R: false },
      ),
      ...(c.d.text ? [txt(c, c.P[0], c.d.text, { dx: 0, dy: -32, align: 'center', base: 'bottom' })] : []),
    ],
  },

  long: { name: '매수 계획', icon: 'long', group: '측정', n: 2, build: (c) => position(c, 1) },
  short: { name: '매도 계획', icon: 'short', group: '측정', n: 2, build: (c) => position(c, -1) },
  priceRange: { name: '가격 범위', icon: 'priceRange', group: '측정', n: 2, build: (c) => measure(c, true, false) },
  dateRange: { name: '기간', icon: 'dateRange', group: '측정', n: 2, build: (c) => measure(c, false, true) },
  measure: { name: '가격·기간 범위', icon: 'measure', group: '측정', n: 2, build: (c) => measure(c, true, true) },
  avwap: {
    name: '고정 VWAP',
    icon: 'avwap',
    group: '측정',
    n: 1,
    build: (c) => {
      const a = Math.max(0, Math.round(c.P[0].x)),
        pts: W[] = [];
      let pv = 0,
        v = 0;
      for (let i = a; i < c.bars.c.length; i++) {
        const b = c.bars;
        pv += ((b.h[i] + b.l[i] + b.c[i]) / 3) * b.v[i];
        v += b.v[i];
        if (v > 0) pts.push({ x: i, y: toS(pv / v, c.scale) });
      }
      return [shape(c, pts, false)];
    },
  },
  vprofile: {
    name: '구간 매물대',
    icon: 'vprofile',
    group: '측정',
    n: 2,
    build: (c) => {
      if (!c.P[1]) return [];
      const [a, b] = range(c);
      if (b < a) return [];
      const B = c.bars;
      let lo = Infinity,
        hi = -Infinity;
      for (let i = a; i <= b; i++) {
        lo = Math.min(lo, B.l[i]);
        hi = Math.max(hi, B.h[i]);
      }
      const n = 40,
        w = (hi - lo) / n || 1,
        V = new Array<number>(n).fill(0);
      for (let i = a; i <= b; i++) {
        const s = Math.max(0, Math.floor((B.l[i] - lo) / w)),
          e = Math.min(n - 1, Math.floor((B.h[i] - lo) / w));
        for (let j = s; j <= e; j++) V[j] += B.v[i] / (e - s + 1);
      }
      const m = Math.max(...V, 1),
        poc = V.indexOf(Math.max(...V)),
        len = Math.max(1, (b - a) * 0.4),
        Y = (p: number) => toS(p, c.scale);
      return [
        ...V.map((v, j): Prim => ({
          k: 'poly',
          pts: [
            { x: a - 0.5, y: Y(lo + j * w) },
            { x: a - 0.5 + (len * v) / m, y: Y(lo + j * w) },
            { x: a - 0.5 + (len * v) / m, y: Y(lo + (j + 0.86) * w) },
            { x: a - 0.5, y: Y(lo + (j + 0.86) * w) },
          ],
          closed: true,
          width: 0,
          dash: 0,
          fill: alpha(c.d.style.color, j === poc ? 0.5 : 0.22),
        })),
        seg(
          c,
          { x: a - 0.5, y: Y(lo + (poc + 0.5) * w) },
          { x: b + 0.5, y: Y(lo + (poc + 0.5) * w) },
          { L: false, R: !!c.d.style.extR, level: 0 },
        ),
      ];
    },
  },

  xabcd: {
    name: 'XABCD 패턴',
    icon: 'xabcd',
    group: '패턴',
    n: 5,
    style: { fill: alpha(C.blue, 0.12) },
    build: (c) => [
      ...chain(
        c,
        ['X', 'A', 'B', 'C', 'D'],
        [
          [0, 1, 2],
          [2, 3, 4],
        ],
      ),
      ...ratios(c, [
        [0, 2, 1],
        [1, 3, 2],
        [2, 4, 3],
        [0, 4, 1],
      ]),
    ],
  },
  abcd: {
    name: 'ABCD 패턴',
    icon: 'abcd',
    group: '패턴',
    n: 4,
    build: (c) => [
      ...chain(c, ['A', 'B', 'C', 'D']),
      ...ratios(c, [
        [0, 2, 1],
        [1, 3, 2],
      ]),
    ],
  },
  hs: {
    name: '머리어깨',
    icon: 'hs',
    group: '패턴',
    n: 7,
    style: { fill: alpha(C.teal, 0.12) },
    build: (c) => [
      ...chain(
        c,
        ['', '왼쪽 어깨', '', '머리', '', '오른쪽 어깨', ''],
        [
          [0, 1, 2],
          [2, 3, 4],
          [4, 5, 6],
        ],
      ),
      ...(c.P[4] ? [seg(c, c.P[2], c.P[4], { L: true, R: true, dash: 2, level: 0 })] : []),
    ],
  },
  elliott5: {
    name: '엘리엇 충격파 12345',
    icon: 'elliott',
    group: '패턴',
    n: 6,
    build: (c) => chain(c, ['0', '1', '2', '3', '4', '5']),
  },
  elliott3: {
    name: '엘리엇 조정파 ABC',
    icon: 'elliott',
    group: '패턴',
    n: 4,
    build: (c) => chain(c, ['0', 'A', 'B', 'C']),
  },
});
export type ToolType = keyof typeof TOOL_KEYS;
declare const TOOL_KEYS: {
  [
    K in
      | 'trend'
      | 'ray'
      | 'extended'
      | 'info'
      | 'arrow'
      | 'hline'
      | 'hray'
      | 'vline'
      | 'cross'
      | 'path'
      | 'fibChannel'
      | 'fibRetr'
      | 'fibExt'
      | 'fibTime'
      | 'fibFan'
      | 'fibCircles'
      | 'channel'
      | 'regression'
      | 'flat'
      | 'pitchfork'
      | 'schiff'
      | 'mschiff'
      | 'gannFan'
      | 'gannBox'
      | 'rect'
      | 'rotRect'
      | 'ellipse'
      | 'circle'
      | 'triangle'
      | 'brush'
      | 'marker'
      | 'text'
      | 'note'
      | 'priceLabel'
      | 'arrowUp'
      | 'arrowDown'
      | 'long'
      | 'short'
      | 'priceRange'
      | 'dateRange'
      | 'measure'
      | 'avwap'
      | 'vprofile'
      | 'xabcd'
      | 'abcd'
      | 'hs'
      | 'elliott5'
      | 'elliott3'
  ]: true;
};

function ratios(c: BuildCtx, R: [number, number, number][]): Prim[] {
  return R.filter(([a, b, m]) => c.raw[a] && c.raw[b] && c.raw[m])
    .map(([a, b, m]) => {
      const base = Math.abs(c.raw[m].p - c.raw[m - 1].p) || 1,
        r = Math.abs(c.raw[b].p - c.raw[m].p) / (m === 1 && b === 4 ? Math.abs(c.raw[1].p - c.raw[0].p) || 1 : base);
      const mid = lerp(c.P[a], c.P[b], 0.5);
      return [
        seg(c, c.P[a], c.P[b], { L: false, R: false, dash: 1, width: 1, silent: true }),
        txt(c, mid, r.toFixed(3), { dx: 0, align: 'center', size: 11, bg: 'paper' }),
      ];
    })
    .flat();
}
function position(c: BuildCtx, dir: 1 | -1): Prim[] {
  const [a, b] = c.P;
  if (!b) return [];
  const s = c.d.style,
    e = c.raw[0].p,
    tp = s.target ?? e * (1 + 0.1 * dir),
    sl = s.stop ?? e * (1 - 0.05 * dir),
    y = (p: number) => toS(p, c.scale);
  const x1 = Math.min(a.x, b.x),
    x2 = Math.max(a.x, b.x),
    rr = Math.abs(tp - e) / (Math.abs(e - sl) || 1),
    mid = (x1 + x2) / 2;
  const box = (p: number, f: string): Prim => ({
    k: 'poly',
    pts: [
      { x: x1, y: a.y },
      { x: x2, y: a.y },
      { x: x2, y: y(p) },
      { x: x1, y: y(p) },
    ],
    closed: true,
    width: 0,
    dash: 0,
    fill: alpha(f, 0.16),
  });
  const L = (p: number, col: string, level: number) =>
    seg(c, { x: x1, y: y(p) }, { x: x2, y: y(p) }, { L: false, R: false, color: col, level });
  return [
    box(tp, c.up),
    box(sl, c.down),
    L(tp, c.up, 1),
    L(sl, c.down, -1),
    L(e, c.ink, 0),
    txt(c, { x: mid, y: y(tp) }, `목표 ${c.fmt(tp)} (${pct(e, tp)})`, {
      dx: 0,
      dy: tp > e ? -5 : 5,
      align: 'center',
      base: tp > e ? 'bottom' : 'top',
      color: c.up,
    }),
    txt(c, { x: mid, y: y(sl) }, `손절 ${c.fmt(sl)} (${pct(e, sl)})`, {
      dx: 0,
      dy: sl > e ? -5 : 5,
      align: 'center',
      base: sl > e ? 'bottom' : 'top',
      color: c.down,
    }),
    txt(c, { x: mid, y: a.y }, `손익비 ${rr.toFixed(2)}`, {
      dx: 0,
      align: 'center',
      bg: 'paper',
      border: c.ink,
      color: c.ink,
    }),
  ];
}
function measure(c: BuildCtx, price: boolean, time: boolean): Prim[] {
  const [a, b] = c.P;
  if (!b) return [];
  const [p, q] = c.raw,
    up = q.p >= p.p,
    col = price ? (up ? c.up : c.down) : c.d.style.color,
    o = { L: false, R: false, color: col, arrowR: true },
    mx = (a.x + b.x) / 2,
    my = (a.y + b.y) / 2;
  const n = Math.round(b.x - a.x),
    lo = Math.max(0, Math.min(a.x, b.x)),
    hi = Math.min(c.bars.v.length - 1, Math.max(a.x, b.x));
  let vol = 0;
  for (let i = Math.round(lo); i <= hi; i++) vol += c.bars.v[i];
  const days = Math.round((q.t - p.t) / 86400),
    L: string[] = [];
  if (price) L.push(`${up ? '+' : '−'}${c.fmt(Math.abs(q.p - p.p))} (${pct(p.p, q.p)})`);
  if (time)
    L.push(
      `${n}봉, ${Math.abs(days) >= 1 ? `${days}일` : `${((q.t - p.t) / 3600).toFixed(1)}시간`}${vol ? `, 거래량 ${compact(vol)}` : ''}`,
    );
  return [
    {
      k: 'poly',
      pts: [a, { x: b.x, y: a.y }, b, { x: a.x, y: b.y }],
      closed: true,
      width: 0,
      dash: 0,
      fill: alpha(col, 0.12),
    },
    ...(price
      ? [
          {
            k: 'poly' as const,
            pts: [
              { x: mx, y: a.y },
              { x: mx, y: b.y },
            ],
            closed: false,
            color: col,
            width: 1,
            dash: 0,
          },
        ]
      : []),
    ...(time ? [seg(c, { x: a.x, y: my }, { x: b.x, y: my }, { ...o, width: 1, silent: true })] : []),
    txt(c, { x: mx, y: b.y }, L.join('\n'), {
      dx: 0,
      dy: up ? -8 : 8,
      align: 'center',
      base: up ? 'bottom' : 'top',
      bg: col,
      color: '#ffffff',
    }),
  ];
}
export const compact = (n: number) => {
  const a = Math.abs(n);
  return a >= 1e12
    ? (n / 1e12).toFixed(2) + '조'
    : a >= 1e8
      ? (n / 1e8).toFixed(2) + '억'
      : a >= 1e4
        ? (n / 1e4).toFixed(1) + '만'
        : String(Math.round(n * 100) / 100);
};

export const DEFAULT_STYLE: Style = { color: C.blue, width: 1, dash: 0, fontSize: 12 };
export const toolOf = (t: ToolType): Tool => TOOLS[t];

export interface Split {
  t: number;
  ratio: number;
}
/** 그림을 그린 뒤 일어난 주식분할만큼 가격을 나눈다. 저장된 원본은 바꾸지 않는다. */
export const splitFactor = (splitAt: number, splits: Split[]) =>
  splits.reduce((f, s) => (s.t > splitAt ? f / s.ratio : f), 1);

/** 지금 정하는 가격의 분할 기준 시각. 분할 당일의 장 시작 전에는 분할 시각(9:30)이 아직 앞날이지만 가격은 이미 바뀌어 있다 */
export const splitNow = (splits: Split[] = [], now = Math.floor(Date.now() / 1000)) =>
  splits.reduce((m, s) => (s.t < now + 86400 ? Math.max(m, s.t) : m), now);

export interface World {
  axis: TimeAxis;
  bars: Bars;
  scale: Scale;
  splits: Split[];
  ux?: number;
  uy?: number;
  fmt?: (p: number) => string;
  up?: string;
  down?: string;
  ink?: string;
}
export function build(d: Drawing, w: World): { prims: Prim[]; P: W[] } {
  const f = splitFactor(d.splitAt, w.splits),
    raw = f === 1 ? d.points : d.points.map((q) => ({ ...q, p: q.p * f }));
  const P = raw.map((q) => ({ x: indexOfPoint(w.axis, q) + (q.f ?? 0), y: toS(q.p, w.scale) }));
  const dd =
    f === 1 || (d.style.target == null && d.style.stop == null)
      ? d
      : {
          ...d,
          style: { ...d.style, target: d.style.target && d.style.target * f, stop: d.style.stop && d.style.stop * f },
        };
  const prims = P.length
    ? TOOLS[d.type].build({
        P,
        raw,
        d: dd,
        scale: w.scale,
        axis: w.axis,
        bars: w.bars,
        ux: w.ux ?? 1,
        uy: w.uy ?? 1,
        fmt: w.fmt ?? ((p) => p.toFixed(2)),
        up: w.up ?? C.green,
        down: w.down ?? C.red,
        ink: w.ink ?? '#18262b',
      })
    : [];
  return { prims, P };
}
/** 화면에 그리는 바로 그 선들의 index번째 봉에서의 가격. 알림과 시험이 같은 값을 쓴다. */
export function levelsAt(d: Drawing, w: World, index: number): { level: number; price: number; color: string }[] {
  const out: { level: number; price: number; color: string }[] = [];
  for (const p of build(d, w).prims) {
    if (p.k !== 'line' || p.silent) continue;
    const lo = Math.min(p.a.x, p.b.x),
      hi = Math.max(p.a.x, p.b.x);
    if (p.a.x === p.b.x || (index < lo && !p.L) || (index > hi && !p.R)) continue;
    out.push({ level: p.level ?? 0, price: fromS(yAt(p.a, p.b, index), w.scale), color: p.color });
  }
  return out;
}
