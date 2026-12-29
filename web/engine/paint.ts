import { yAt, type Prim, type W } from '../../shared/drawing.ts';
import { legible } from '../theme.ts';

/** 세계 좌표 → 화면 픽셀 (1차 변환이라 직선은 직선으로, 평행은 평행으로 남는다) */
export interface View {
  x(i: number): number;
  y(s: number): number;
  w: number;
  h: number;
  film: string;
  paper: string;
  font: string;
}
export type Seg = [number, number, number, number];
/** 선분을 화면(여유 40px)으로 자른다. 멀리 있는 점도 배정밀도로 계산하므로 깊게 확대해도 선이 흔들리지 않는다. */
export function clip(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  L: boolean,
  R: boolean,
  w: number,
  h: number,
): Seg | null {
  if (x2 < x1) {
    [x1, x2] = [x2, x1];
    [y1, y2] = [y2, y1];
  }
  const dx = x2 - x1,
    dy = y2 - y1;
  let a = L && dx ? -Infinity : 0,
    b = R && dx ? Infinity : 1;
  const M = 40;
  for (const [p, q] of [
    [-dx, x1 + M],
    [dx, w + M - x1],
    [-dy, y1 + M],
    [dy, h + M - y1],
  ]) {
    if (p === 0) {
      if (q < 0) return null;
    } else {
      const r = q / p;
      if (p < 0) a = Math.max(a, r);
      else b = Math.min(b, r);
    }
  }
  if (a > b || !Number.isFinite(a) || !Number.isFinite(b)) return null;
  return [x1 + a * dx, y1 + a * dy, x1 + b * dx, y1 + b * dy];
}
export const lineSeg = (p: Extract<Prim, { k: 'line' }>, v: View): Seg | null =>
  clip(
    v.x(p.a.x),
    v.y(p.a.y),
    v.x(p.b.x),
    v.y(p.b.y),
    p.a.x <= p.b.x ? p.L : p.R,
    p.a.x <= p.b.x ? p.R : p.L,
    v.w,
    v.h,
  );
const cx = (v: View, n: number) => v.x(n),
  cy = (v: View, n: number) => (n === Infinity ? -10 : n === -Infinity ? v.h + 10 : v.y(n));
const DASH: Record<number, number[]> = { 0: [], 1: [1.5, 3], 2: [6, 4] };
/** 글자 상자 (그리기와 집기 판정이 같이 쓴다) */
export function textBox(g: CanvasRenderingContext2D, p: Extract<Prim, { k: 'text' }>, v: View, prev?: Prim) {
  let x = cx(v, p.at.x),
    y = p.at.y === -Infinity ? v.h : cy(v, p.at.y),
    dx = p.dx,
    align = p.align;
  if (p.edge && prev?.k === 'line') {
    const l = p.edge === 'left' ? (prev.a.x <= prev.b.x ? prev.L : prev.R) : prev.a.x <= prev.b.x ? prev.R : prev.L,
      e = p.edge === 'left' ? 0 : v.w;
    if (l) {
      x = e;
      const y1 = cy(v, prev.a.y),
        y2 = cy(v, prev.b.y),
        x1 = cx(v, prev.a.x),
        x2 = cx(v, prev.b.x);
      y = x1 === x2 ? y1 : y1 + ((y2 - y1) * (e - x1)) / (x2 - x1) - 9;
      dx = p.edge === 'left' ? 8 : -8;
      align = p.edge === 'left' ? 'left' : 'right';
    }
  }
  g.font = `${p.italic ? 'italic ' : ''}${p.bold ? 600 : 400} ${p.size}px ${v.font}`;
  const L = p.text.split('\n').slice(0, 40),
    w = Math.max(...L.map((s) => g.measureText(s).width)),
    lh = p.size * 1.35,
    h = lh * L.length,
    pad = p.bg || p.border ? 5 : 0;
  x += dx;
  y += p.dy;
  return {
    L,
    lh,
    w: w + pad * 2 + (pad ? 4 : 0),
    h: h + pad * 2 - (pad ? 4 : 0),
    x: align === 'left' ? x : align === 'center' ? x - w / 2 - pad - (pad ? 2 : 0) : x - w - pad * 2,
    y: p.base === 'top' ? y : p.base === 'middle' ? y - h / 2 - pad : y - h - pad * 2,
    pad,
  };
}
export function paint(g: CanvasRenderingContext2D, prims: Prim[], v: View, dpr: number, glow = false) {
  let prev: Prim | undefined;
  g.lineCap = 'round';
  g.lineJoin = 'round';
  for (const p of prims) {
    switch (p.k) {
      case 'line': {
        const s = lineSeg(p, v);
        prev = p;
        if (!s) break;
        let [x1, y1, x2, y2] = s;
        if (Math.abs(y1 - y2) < 0.01) y1 = y2 = crisp(y1, p.width, dpr);
        g.strokeStyle = legible(p.color, v.film);
        g.lineWidth = p.width + (glow && !p.silent ? 0.5 : 0);
        g.setLineDash(DASH[p.dash].map((d) => d * Math.max(1, p.width * 0.7)));
        g.beginPath();
        g.moveTo(x1, y1);
        g.lineTo(x2, y2);
        g.stroke();
        if (p.arrowL || p.arrowR) {
          g.setLineDash([]);
          const X1 = cx(v, p.a.x),
            Y1 = cy(v, p.a.y),
            X2 = cx(v, p.b.x),
            Y2 = cy(v, p.b.y),
            A = Math.atan2(Y2 - Y1, X2 - X1),
            n = 7 + p.width * 1.6;
          for (const [on, x, y, a] of [
            [p.arrowR, X2, Y2, A],
            [p.arrowL, X1, Y1, A + Math.PI],
          ] as const)
            if (on) {
              g.beginPath();
              g.moveTo(x - n * Math.cos(a - 0.45), y - n * Math.sin(a - 0.45));
              g.lineTo(x, y);
              g.lineTo(x - n * Math.cos(a + 0.45), y - n * Math.sin(a + 0.45));
              g.stroke();
            }
        }
        break;
      }
      case 'band': {
        const A = corner(p.a, p.b, p.L, p.R, v),
          B = corner(p.d, p.c, p.L, p.R, v);
        g.fillStyle = p.fill;
        g.beginPath();
        g.moveTo(A[0], A[1]);
        g.lineTo(A[2], A[3]);
        g.lineTo(B[2], B[3]);
        g.lineTo(B[0], B[1]);
        g.closePath();
        g.fill();
        break;
      }
      case 'poly': {
        if (!p.pts.length) break;
        g.beginPath();
        const P = p.pts.map((q) => [cx(v, q.x), cy(v, q.y)] as const);
        if (P.length === 2 && P[0][0] === P[1][0]) {
          const x = crisp(P[0][0], p.width, dpr);
          g.moveTo(x, P[0][1]);
          g.lineTo(x, P[1][1]);
        } else if (p.smooth && P.length > 2) {
          g.moveTo(P[0][0], P[0][1]);
          for (let i = 1; i < P.length - 1; i++)
            g.quadraticCurveTo(P[i][0], P[i][1], (P[i][0] + P[i + 1][0]) / 2, (P[i][1] + P[i + 1][1]) / 2);
          g.lineTo(P.at(-1)![0], P.at(-1)![1]);
        } else P.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)));
        if (p.closed) g.closePath();
        if (p.fill) {
          g.fillStyle = p.fill;
          g.fill();
        }
        if (p.color && p.width) {
          g.strokeStyle = legible(p.color, v.film);
          g.lineWidth = p.width;
          g.setLineDash(DASH[p.dash]);
          g.stroke();
        }
        break;
      }
      case 'text': {
        const b = textBox(g, p, v, prev);
        if (b.x > v.w + 50 || b.x + b.w < -50 || b.y > v.h + 50 || b.y + b.h < -50) break;
        g.setLineDash([]);
        if (p.bg || p.border) {
          g.fillStyle = p.bg === 'paper' ? v.paper : (p.bg ?? 'transparent');
          g.beginPath();
          g.roundRect(b.x, b.y, b.w, b.h, 3);
          if (p.bg) g.fill();
          if (p.border) {
            g.strokeStyle = legible(p.border, v.film);
            g.lineWidth = 1;
            g.stroke();
          }
        }
        g.fillStyle = p.bg && p.bg !== 'paper' ? p.color : legible(p.color, v.film);
        g.textAlign = 'left';
        g.textBaseline = 'middle';
        b.L.forEach((s, i) =>
          g.fillText(s, b.x + b.pad + (b.pad ? 2 : 0), b.y + (b.pad ? b.pad - 2 : 0) + b.lh * (i + 0.5)),
        );
        break;
      }
    }
  }
  g.setLineDash([]);
}
function corner(a: W, b: W, L: boolean, R: boolean, v: View): Seg {
  const f = a.x <= b.x,
    [p, q] = f ? [a, b] : [b, a],
    ext = [f ? L : R, f ? R : L];
  let x1 = cx(v, p.x),
    y1 = cy(v, p.y),
    x2 = cx(v, q.x),
    y2 = cy(v, q.y);
  const m = x2 !== x1 ? (y2 - y1) / (x2 - x1) : 0;
  if (ext[0] && x1 > -10) {
    y1 += m * (-10 - x1);
    x1 = -10;
  }
  if (ext[1] && x2 < v.w + 10) {
    y2 += m * (v.w + 10 - x2);
    x2 = v.w + 10;
  }
  if (x1 < -1e4) {
    y1 += m * (-1e4 - x1);
    x1 = -1e4;
  }
  if (x2 > 1e4) {
    y2 += m * (1e4 - x2);
    x2 = 1e4;
  }
  return [x1, y1, x2, y2];
}
export const crisp = (v: number, w: number, dpr: number) => {
  const n = Math.max(1, Math.round(w * dpr));
  return (Math.round(v * dpr - n / 2) + n / 2) / dpr;
};
const segDist = (x: number, y: number, [a, b, c, d]: Seg) => {
  const dx = c - a,
    dy = d - b,
    l = dx * dx + dy * dy,
    t = l ? Math.max(0, Math.min(1, ((x - a) * dx + (y - b) * dy) / l)) : 0;
  return Math.hypot(x - a - t * dx, y - b - t * dy);
};
/** 그림에서 가장 가까운 거리(px). 안쪽이 채워진 도형은 안쪽도 집힌다. */
export function distance(g: CanvasRenderingContext2D, prims: Prim[], v: View, x: number, y: number): number {
  let m = Infinity,
    prev: Prim | undefined;
  const inside = (P: (readonly [number, number])[]) => {
    let c = false;
    for (let i = 0, j = P.length - 1; i < P.length; j = i++)
      if (P[i][1] > y !== P[j][1] > y && x < ((P[j][0] - P[i][0]) * (y - P[i][1])) / (P[j][1] - P[i][1]) + P[i][0])
        c = !c;
    return c;
  };
  for (const p of prims) {
    if (p.k === 'line') {
      prev = p;
      const s = lineSeg(p, v);
      if (s) m = Math.min(m, segDist(x, y, s) - p.width / 2);
    } else if (p.k === 'poly') {
      const P = p.pts.map((q) => [cx(v, q.x), cy(v, q.y)] as const);
      for (let i = p.closed ? 0 : 1; i < P.length; i++) {
        const a = P[(i || P.length) - 1];
        if (p.color || p.fill) m = Math.min(m, segDist(x, y, [a[0], a[1], P[i][0], P[i][1]]) - p.width / 2);
      }
      if (p.closed && p.fill && inside(P)) m = Math.min(m, 4);
    } else if (p.k === 'text') {
      const b = textBox(g, p, v, prev);
      if (x >= b.x - 3 && x <= b.x + b.w + 3 && y >= b.y - 3 && y <= b.y + b.h + 3) m = Math.min(m, 1);
    } else {
      const A = corner(p.a, p.b, p.L, p.R, v),
        B = corner(p.d, p.c, p.L, p.R, v);
      if (
        !(p.L && p.R) &&
        inside([
          [A[0], A[1]],
          [A[2], A[3]],
          [B[2], B[3]],
          [B[0], B[1]],
        ])
      )
        m = Math.min(m, 5);
    }
  }
  return m;
}
export { yAt };
