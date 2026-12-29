/**
 * 차트 패턴과 캔들 패턴을 규칙으로 찾는다. 예측이 아니라 "이런 모양이 있었다"는 표시다.
 *
 * 찾은 뒤 어떻게 됐는지(목표에 닿았는지, 되돌아왔는지)도 함께 적는다. 맞은 것만 보여 주면 패턴이
 * 실제보다 잘 맞는 것처럼 보이기 때문이다.
 */
import type { Bars } from './bars.ts';
import * as T from './ta.ts';

export interface Pivot {
  i: number;
  p: number;
  /** 1 고점, -1 저점 */
  d: 1 | -1;
}
/** 좌우 k봉보다 높거나 낮은 자리. 고점과 저점이 번갈아 나오게 추린다. k봉이 지나야 확정된다 */
export function pivots(b: Bars, k: number): Pivot[] {
  const r: Pivot[] = [],
    n = b.c.length,
    put = (q: Pivot) => {
      const e = r.at(-1);
      if (!e || e.d !== q.d) r.push(q);
      else if ((q.p - e.p) * q.d > 0) r[r.length - 1] = q;
    };
  for (let i = k; i < n - k; i++) {
    let hi = true,
      lo = true;
    for (let j = i - k; j <= i + k && (hi || lo); j++) {
      if (j === i) continue;
      // 같은 값이 이어지면 처음 것만 센다
      if (b.h[j] > b.h[i] || (j < i && b.h[j] === b.h[i])) hi = false;
      if (b.l[j] < b.l[i] || (j < i && b.l[j] === b.l[i])) lo = false;
    }
    if (hi && lo) {
      // 한 봉이 고점이자 저점이면 앞의 흐름과 이어지는 쪽부터
      const e = r.at(-1);
      if (e?.d === 1) {
        put({ i, p: b.l[i], d: -1 });
        put({ i, p: b.h[i], d: 1 });
      } else {
        put({ i, p: b.h[i], d: 1 });
        put({ i, p: b.l[i], d: -1 });
      }
    } else if (hi) put({ i, p: b.h[i], d: 1 });
    else if (lo) put({ i, p: b.l[i], d: -1 });
  }
  return r;
}

export type Fate = 'open' | 'run' | 'hit' | 'miss';
export interface Shape {
  name: string;
  /** 1 위로, -1 아래로 벗어났다. 아직 벗어나지 않았으면 0 */
  dir: 1 | -1 | 0;
  from: number;
  to: number;
  /** 벗어난 봉 */
  out?: number;
  /** 그릴 선: [봉, 가격] 두 점씩 */
  lines: [number, number, number, number][];
  /** 꼭짓점을 이은 길 (이중 천장, 머리어깨) */
  path?: [number, number][];
  target?: number;
  /** open 만드는 중, run 벗어난 뒤 진행 중, hit 목표에 닿음, miss 되돌아옴 */
  fate: Fate;
  /** 결과가 정해진 봉 */
  end?: number;
  /** 마지막 꼭짓점이 확정되기도 전에 결과가 난 것. 그때는 알아볼 수 없었으므로 성적에 넣지 않는다 */
  late?: boolean;
}
const at = (l: [number, number, number, number], i: number) => l[1] + ((l[3] - l[1]) * (i - l[0])) / (l[2] - l[0]);

/** 벗어난 뒤 목표에 먼저 닿았는지, 모양을 깨는 가격에 먼저 닿았는지. 한 봉에 둘 다 닿으면 깨진 것으로 본다 */
function follow(b: Bars, s: Shape, stop: number, limit: number): Shape {
  const n = b.c.length;
  for (let i = s.out! + 1; i < n; i++) {
    if (s.dir > 0 ? b.l[i] <= stop : b.h[i] >= stop) return { ...s, fate: 'miss', end: i };
    if (s.dir > 0 ? b.h[i] >= s.target! : b.l[i] <= s.target!) return { ...s, fate: 'hit', end: i };
    if (i - s.out! > limit) return { ...s, fate: 'miss', end: i };
  }
  return { ...s, fate: 'run' };
}

function extremes(b: Bars, P: Pivot[], atr: T.Arr): Shape[] {
  const r: Shape[] = [],
    n = b.c.length;
  for (let q = 3; q < P.length; q++) {
    const [z, a, m, c] = P.slice(q - 3, q + 1),
      d = c.d,
      up = (x: number) => x * d;
    // 머리어깨: 어깨 a0, 목 m0, 머리 a, 목 m, 어깨 c
    if (q >= 5) {
      const m0 = z,
        s0 = P[q - 4],
        z0 = P[q - 5],
        neck: [number, number, number, number] = [m0.i, m0.p, m.i, m.p],
        tall = up(a.p - at(neck, a.i));
      if (
        tall > 3 * atr[a.i] &&
        up(a.p) > up(s0.p) &&
        up(a.p) > up(c.p) &&
        Math.abs(s0.p - c.p) < tall * 0.3 &&
        Math.abs(m0.p - m.p) < tall * 0.35 &&
        up(s0.p - at(neck, s0.i)) > tall * 0.25 &&
        up(c.p - at(neck, c.i)) > tall * 0.25 &&
        up(a.p - Math.max(up(s0.p), up(c.p)) * d) > tall * 0.2 &&
        up(s0.p - z0.p) > tall * 0.5 &&
        (c.i - a.i) / (a.i - s0.i) < 3 &&
        (a.i - s0.i) / (c.i - a.i) < 3
      ) {
        const s: Shape = {
            name: d > 0 ? '머리어깨' : '역머리어깨',
            dir: 0,
            from: s0.i,
            to: c.i,
            lines: [],
            path: [s0, m0, a, m, c].map((x) => [x.i, x.p]),
            fate: 'open',
          },
          lim = c.i + (c.i - s0.i);
        let i = c.i + 1,
          dead = false;
        for (; i < n && i <= lim; i++) {
          if (up(b.c[i]) > up(a.p)) {
            dead = true;
            break;
          }
          if (up(b.c[i]) < up(at(neck, i))) break;
        }
        const e = Math.min(i, n - 1);
        s.lines = [[m0.i, m0.p, e, at(neck, e)]];
        if (!dead && i <= lim) {
          if (i >= n) r.push(s);
          else {
            const o: Shape = { ...s, dir: -d as 1 | -1, out: i, target: at(neck, i) - d * tall };
            if (o.target! > 0) r.push(follow(b, o, c.p, 3 * (c.i - s0.i)));
          }
        }
        continue;
      }
    }
    // 이중 천장·바닥: 꼭대기 a, 목 m, 꼭대기 c
    const tall = up((a.p + c.p) / 2 - m.p);
    if (tall < 3 * atr[c.i] || Math.abs(a.p - c.p) > tall * 0.15 || up(a.p - z.p) < tall) continue;
    const s: Shape = {
        name: d > 0 ? '이중 천장' : '이중 바닥',
        dir: 0,
        from: a.i,
        to: c.i,
        lines: [],
        path: [a, m, c].map((x) => [x.i, x.p]),
        fate: 'open',
      },
      top = d > 0 ? Math.max(a.p, c.p) : Math.min(a.p, c.p),
      lim = c.i + 1.5 * (c.i - a.i);
    let i = c.i + 1,
      dead = false;
    for (; i < n && i <= lim; i++) {
      if (up(b.c[i]) > up(top)) {
        dead = true;
        break;
      }
      if (up(b.c[i]) < up(m.p)) break;
    }
    if (dead || i > lim) continue;
    s.lines = [[a.i, m.p, Math.min(i, n - 1), m.p]];
    if (i >= n) r.push(s);
    else {
      const o: Shape = { ...s, dir: -d as 1 | -1, out: i, target: m.p - d * tall };
      if (o.target! > 0) r.push(follow(b, o, top, 3 * (c.i - a.i)));
    }
  }
  return r;
}

function ranges(b: Bars, P: Pivot[], atr: T.Arr): Shape[] {
  const r: Shape[] = [],
    n = b.c.length;
  for (let q = 0; q + 4 < P.length; q++) {
    // 점이 많을수록 믿을 만하다. 긴 것부터 맞춰 본다
    for (const len of [7, 6, 5]) {
      if (q + len > P.length) continue;
      const W = P.slice(q, q + len),
        H = W.filter((x) => x.d > 0),
        L = W.filter((x) => x.d < 0),
        [h0, h1, l0, l1] = [H[0], H.at(-1)!, L[0], L.at(-1)!],
        U: [number, number, number, number] = [h0.i, h0.p, h1.i, h1.p],
        D: [number, number, number, number] = [l0.i, l0.p, l1.i, l1.p],
        f = W[0].i,
        t = W.at(-1)!.i,
        w0 = at(U, f) - at(D, f),
        w1 = at(U, t) - at(D, t);
      if (!(w0 > 0) || !(w1 > 0) || w0 < 3 * atr[t] || t - f < 15) continue;
      const tol = Math.max(w0, w1) * 0.12;
      if (H.some((x) => Math.abs(x.p - at(U, x.i)) > tol) || L.some((x) => Math.abs(x.p - at(D, x.i)) > tol)) continue;
      let ok = true;
      for (let i = f; i <= t && ok; i++) ok = b.c[i] <= at(U, i) + tol && b.c[i] >= at(D, i) - tol;
      if (!ok) continue;
      const su = (at(U, t) - at(U, f)) / w0,
        sd = (at(D, t) - at(D, f)) / w0,
        ratio = w1 / w0,
        flat = (x: number) => Math.abs(x) < 0.15;
      const name =
        ratio < 0.72
          ? flat(su) && sd > 0
            ? '상승 삼각형'
            : flat(sd) && su < 0
              ? '하락 삼각형'
              : su < 0 && sd > 0
                ? '대칭 삼각형'
                : su > 0 && sd > 0
                  ? '상승 쐐기'
                  : su < 0 && sd < 0
                    ? '하락 쐐기'
                    : ''
          : ratio > 0.8 && ratio < 1.25
            ? flat(su) && flat(sd)
              ? '박스권'
              : su > 0.15 && sd > 0.15
                ? '상승 채널'
                : su < -0.15 && sd < -0.15
                  ? '하락 채널'
                  : ''
            : '';
      if (!name) continue;
      // 두 선이 만나는 곳이나 모양의 길이만큼까지 기다린다
      const lim = Math.min(t + (t - f), ratio < 0.8 ? t + ((t - f) * ratio) / (1 - ratio) : Infinity);
      let i = t + 1;
      while (i < n && i <= lim && b.c[i] <= at(U, i) && b.c[i] >= at(D, i)) i++;
      if (i > lim) break;
      const e = Math.min(i, n - 1),
        s: Shape = {
          name,
          dir: 0,
          from: f,
          to: t,
          lines: [
            [f, at(U, f), e, at(U, e)],
            [f, at(D, f), e, at(D, e)],
          ],
          fate: 'open',
        };
      if (i >= n) r.push(s);
      else {
        const dir = b.c[i] > at(U, i) ? 1 : -1,
          edge = at(dir > 0 ? U : D, i),
          target = edge + dir * w0;
        if (target > 0)
          r.push(follow(b, { ...s, dir, out: i, target }, (at(U, i) + at(D, i)) / 2 - (dir * w1) / 2, 3 * (t - f)));
      }
      break;
    }
  }
  return r;
}
/** 겹치는 모양은 하나만 남긴다: 점이 많고 긴 것, 결과가 난 것 */
function thin(L: Shape[]): Shape[] {
  const r: Shape[] = [];
  for (const s of [...L].sort((a, b) => b.to - b.from - (a.to - a.from) || a.from - b.from))
    if (
      !r.some((x) => {
        const o = Math.min(x.to, s.to) - Math.max(x.from, s.from);
        return o > 0.35 * Math.min(x.to - x.from, s.to - s.from);
      })
    )
      r.push(s);
  return r.sort((a, b) => a.from - b.from);
}
export function shapes(b: Bars, k: number): Shape[] {
  if (b.c.length < 4 * k + 10) return [];
  const P = pivots(b, k),
    atr = T.atr(b, 14);
  return thin([...extremes(b, P, atr), ...ranges(b, P, atr)]).map((s) =>
    s.end !== undefined && s.end <= s.to + k ? { ...s, late: true } : s,
  );
}

/** 벗어난 뒤 목표에 닿은 비율. 결과가 난 것만, 그때 알아볼 수 있었던 것만 센다 */
export function record(L: Shape[]) {
  const D = L.filter((s) => !s.late && (s.fate === 'hit' || s.fate === 'miss'));
  return { hit: D.filter((s) => s.fate === 'hit').length, all: D.length };
}

// ── 캔들 패턴 ──
export interface Mark {
  i: number;
  name: string;
  /** 1 오름 신호, -1 내림 신호, 0 망설임 */
  dir: 1 | -1 | 0;
  /** 몇 봉으로 된 모양인가 */
  n: number;
}
export const CANDLES: [string, 1 | -1 | 0, string][] = [
  ['망치형', 1, '내리다가 아래꼬리를 길게 달고 되돌아온 봉'],
  ['역망치형', 1, '내리다가 위꼬리를 길게 단 봉'],
  ['상승 장악형', 1, '앞의 음봉 몸통을 다음 양봉이 모두 덮음'],
  ['상승 잉태형', 1, '큰 음봉 안에 작은 양봉이 들어감'],
  ['관통형', 1, '음봉 아래에서 시작해 그 몸통의 절반 위로 마감'],
  ['샛별형', 1, '큰 음봉, 작은 봉, 큰 양봉'],
  ['적삼병', 1, '계단처럼 오르는 양봉 셋'],
  ['교수형', -1, '오르다가 나온 망치 모양의 봉'],
  ['유성형', -1, '오르다가 위꼬리를 길게 단 봉'],
  ['하락 장악형', -1, '앞의 양봉 몸통을 다음 음봉이 모두 덮음'],
  ['하락 잉태형', -1, '큰 양봉 안에 작은 음봉이 들어감'],
  ['흑운형', -1, '양봉 위에서 시작해 그 몸통의 절반 아래로 마감'],
  ['저녁별형', -1, '큰 양봉, 작은 봉, 큰 음봉'],
  ['흑삼병', -1, '계단처럼 내리는 음봉 셋'],
  ['도지', 0, '시가와 종가가 거의 같은 봉'],
];
export function candles(b: Bars, doji: boolean): Mark[] {
  const r: Mark[] = [],
    { o, h, l, c } = b,
    n = c.length,
    ma = T.sma(c, 20),
    body = Float64Array.from(c, (x, i) => Math.abs(x - o[i])),
    avg = T.ema(body, 14),
    dirOf = new Map(CANDLES.map(([k, d]) => [k, d]));
  for (let i = 25; i < n; i++) {
    const big = (j: number) => body[j] > avg[j],
      small = (j: number) => body[j] < avg[j] * 0.5,
      up = (j: number) => c[j] > o[j],
      dn = (j: number) => c[j] < o[j],
      put = (name: string, k: number) => r.push({ i, name, dir: dirOf.get(name)!, n: k }),
      // 모양이 시작되기 전의 흐름
      trend = (j: number) => (c[j] < ma[j] && ma[j] < ma[j - 5] ? -1 : c[j] > ma[j] && ma[j] > ma[j - 5] ? 1 : 0),
      mid = (j: number) => (o[j] + c[j]) / 2,
      tall = h[i] - l[i];
    if (!(tall > 0)) continue;
    // 세 봉
    const t3 = trend(i - 2);
    if (up(i) && up(i - 1) && up(i - 2) && big(i) && big(i - 1) && big(i - 2)) {
      const step = (j: number) =>
        c[j] > c[j - 1] && o[j] > o[j - 1] && o[j] <= c[j - 1] && h[j] - c[j] < body[j] * 0.35;
      if (step(i) && step(i - 1) && trend(i - 3) <= 0) {
        put('적삼병', 3);
        continue;
      }
    }
    if (dn(i) && dn(i - 1) && dn(i - 2) && big(i) && big(i - 1) && big(i - 2)) {
      const step = (j: number) =>
        c[j] < c[j - 1] && o[j] < o[j - 1] && o[j] >= c[j - 1] && c[j] - l[j] < body[j] * 0.35;
      if (step(i) && step(i - 1) && trend(i - 3) >= 0) {
        put('흑삼병', 3);
        continue;
      }
    }
    if (small(i - 1)) {
      if (
        t3 < 0 &&
        dn(i - 2) &&
        big(i - 2) &&
        up(i) &&
        big(i) &&
        c[i] > mid(i - 2) &&
        Math.max(o[i - 1], c[i - 1]) < mid(i - 2)
      ) {
        put('샛별형', 3);
        continue;
      }
      if (
        t3 > 0 &&
        up(i - 2) &&
        big(i - 2) &&
        dn(i) &&
        big(i) &&
        c[i] < mid(i - 2) &&
        Math.min(o[i - 1], c[i - 1]) > mid(i - 2)
      ) {
        put('저녁별형', 3);
        continue;
      }
    }
    // 두 봉
    const t2 = trend(i - 1);
    if (t2 < 0 && dn(i - 1) && up(i)) {
      if (
        big(i) &&
        c[i] >= o[i - 1] &&
        o[i] <= c[i - 1] &&
        body[i] > body[i - 1] * 1.2 &&
        body[i - 1] > avg[i - 1] * 0.3
      ) {
        put('상승 장악형', 2);
        continue;
      }
      if (big(i - 1) && o[i] < c[i - 1] && c[i] > mid(i - 1) && c[i] < o[i - 1]) {
        put('관통형', 2);
        continue;
      }
      if (big(i - 1) && small(i) && o[i] > c[i - 1] && c[i] < o[i - 1]) {
        put('상승 잉태형', 2);
        continue;
      }
    }
    if (t2 > 0 && up(i - 1) && dn(i)) {
      if (
        big(i) &&
        c[i] <= o[i - 1] &&
        o[i] >= c[i - 1] &&
        body[i] > body[i - 1] * 1.2 &&
        body[i - 1] > avg[i - 1] * 0.3
      ) {
        put('하락 장악형', 2);
        continue;
      }
      if (big(i - 1) && o[i] > c[i - 1] && c[i] < mid(i - 1) && c[i] > o[i - 1]) {
        put('흑운형', 2);
        continue;
      }
      if (big(i - 1) && small(i) && o[i] < c[i - 1] && c[i] > o[i - 1]) {
        put('하락 잉태형', 2);
        continue;
      }
    }
    // 한 봉
    const hi = h[i] - Math.max(o[i], c[i]),
      lo = Math.min(o[i], c[i]) - l[i],
      t1 = trend(i);
    if (body[i] > tall * 0.05 && tall > avg[i]) {
      if (lo >= 2 * body[i] && hi <= tall * 0.1) {
        if (t1 < 0) put('망치형', 1);
        else if (t1 > 0) put('교수형', 1);
        continue;
      }
      if (hi >= 2 * body[i] && lo <= tall * 0.1) {
        if (t1 < 0) put('역망치형', 1);
        else if (t1 > 0) put('유성형', 1);
        continue;
      }
    }
    if (doji && body[i] <= tall * 0.05 && tall > avg[i] * 0.7) put('도지', 1);
  }
  return r;
}
