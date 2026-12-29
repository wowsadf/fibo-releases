import type { Bars } from './bars.ts';
import { DAY, calendars, monday, offsetAt, type Calendar } from './calendar.ts';

/** 기술적 지표 계산. 계산할 수 없는 앞부분은 NaN이다. 기준값 대조: tests/ta.test.ts (TA-Lib) */
export type Arr = Float64Array;
type In = ArrayLike<number>;
const nan = (n: number) => new Float64Array(n).fill(NaN);
const map = (n: number, f: (i: number) => number) => {
  const o = new Float64Array(n);
  for (let i = 0; i < n; i++) o[i] = f(i);
  return o;
};
const start = (s: In) => {
  let i = 0;
  while (i < s.length && Number.isNaN(s[i])) i++;
  return i;
};

export function sma(s: In, n: number): Arr {
  const o = nan(s.length),
    b = start(s);
  let q = 0;
  for (let i = b; i < s.length; i++) {
    q += s[i];
    if (i >= b + n) q -= s[i - n];
    if (i >= b + n - 1) o[i] = q / n;
  }
  return o;
}
function smooth(s: In, n: number, a: number): Arr {
  // 첫 값은 SMA로 시작 (Wilder·TA-Lib 방식)
  const o = nan(s.length),
    b = start(s);
  if (s.length < b + n) return o;
  let v = 0;
  for (let i = b; i < b + n; i++) v += s[i];
  v /= n;
  o[b + n - 1] = v;
  for (let i = b + n; i < s.length; i++) o[i] = v = v + a * (s[i] - v);
  return o;
}
export const ema = (s: In, n: number) => smooth(s, n, 2 / (n + 1));
export const rma = (s: In, n: number) => smooth(s, n, 1 / n);
export function wma(s: In, n: number): Arr {
  const o = nan(s.length),
    b = start(s),
    d = (n * (n + 1)) / 2;
  for (let i = b + n - 1; i < s.length; i++) {
    let q = 0;
    for (let j = 0; j < n; j++) q += s[i - j] * (n - j);
    o[i] = q / d;
  }
  return o;
}
export const hma = (s: In, n: number) => {
  const a = wma(s, Math.max(1, Math.floor(n / 2))),
    b = wma(s, n);
  return wma(
    map(s.length, (i) => 2 * a[i] - b[i]),
    Math.max(1, Math.floor(Math.sqrt(n))),
  );
};
export const dema = (s: In, n: number) => {
  const a = ema(s, n),
    b = ema(a, n);
  return map(s.length, (i) => 2 * a[i] - b[i]);
};
export const tema = (s: In, n: number) => {
  const a = ema(s, n),
    b = ema(a, n),
    c = ema(b, n);
  return map(s.length, (i) => 3 * a[i] - 3 * b[i] + c[i]);
};
export const vwma = (s: In, v: In, n: number) => {
  const a = sma(
      map(s.length, (i) => s[i] * v[i]),
      n,
    ),
    b = sma(v, n);
  return map(s.length, (i) => a[i] / b[i]);
};
export function kama(s: In, n: number, f = 2, w = 30): Arr {
  const o = nan(s.length),
    fa = 2 / (f + 1),
    sl = 2 / (w + 1);
  if (s.length <= n) return o;
  let v = s[n - 1];
  for (let i = n; i < s.length; i++) {
    let d = 0;
    for (let j = i - n + 1; j <= i; j++) d += Math.abs(s[j] - s[j - 1]);
    const e = d ? Math.abs(s[i] - s[i - n]) / d : 1;
    v += (e * (fa - sl) + sl) ** 2 * (s[i] - v);
    o[i] = v;
  }
  return o;
}
export function alma(s: In, n: number, off = 0.85, sig = 6): Arr {
  const o = nan(s.length),
    m = off * (n - 1),
    q = n / sig,
    w = map(n, (i) => Math.exp(-((i - m) ** 2) / (2 * q * q))),
    t = w.reduce((a, b) => a + b, 0);
  for (let i = start(s) + n - 1; i < s.length; i++) {
    let r = 0;
    for (let j = 0; j < n; j++) r += s[i - n + 1 + j] * w[j];
    o[i] = r / t;
  }
  return o;
}
export function linreg(s: In, n: number, off = 0): Arr {
  const o = nan(s.length),
    sx = (n * (n - 1)) / 2,
    xx = (n * (n - 1) * (2 * n - 1)) / 6;
  for (let i = start(s) + n - 1; i < s.length; i++) {
    let sy = 0,
      xy = 0;
    for (let j = 0; j < n; j++) {
      const y = s[i - n + 1 + j];
      sy += y;
      xy += j * y;
    }
    const m = (n * xy - sx * sy) / (n * xx - sx * sx || 1);
    o[i] = (sy - m * sx) / n + m * (n - 1 - off);
  }
  return o;
}
export function stdev(s: In, n: number): Arr {
  const o = nan(s.length),
    m = sma(s, n);
  for (let i = start(s) + n - 1; i < s.length; i++) {
    let q = 0;
    for (let j = i - n + 1; j <= i; j++) q += (s[j] - m[i]) ** 2;
    o[i] = Math.sqrt(q / n);
  }
  return o;
}
const extreme = (s: In, n: number, hi: boolean, idx = false): Arr => {
  const o = nan(s.length),
    q: number[] = [],
    b = start(s);
  let h = 0;
  for (let i = b; i < s.length; i++) {
    while (q.length > h && (hi ? s[q[q.length - 1]] <= s[i] : s[q[q.length - 1]] >= s[i])) q.pop();
    q.push(i);
    if (q[h] <= i - n) h++;
    if (i >= b + n - 1) o[i] = idx ? i - q[h] : s[q[h]];
  }
  return o;
};
export const highest = (s: In, n: number) => extreme(s, n, true);
export const lowest = (s: In, n: number) => extreme(s, n, false);
export const tr = (b: Bars) =>
  map(b.c.length, (i) =>
    i ? Math.max(b.h[i] - b.l[i], Math.abs(b.h[i] - b.c[i - 1]), Math.abs(b.l[i] - b.c[i - 1])) : b.h[i] - b.l[i],
  );
export const atr = (b: Bars, n: number) => rma(tr(b), n);
export const change = (s: In, n = 1) => map(s.length, (i) => (i >= n ? s[i] - s[i - n] : NaN));
export const roc = (s: In, n: number) => map(s.length, (i) => (i >= n ? ((s[i] - s[i - n]) / s[i - n]) * 100 : NaN));
export function rsi(s: In, n: number): Arr {
  const d = change(s),
    u = rma(
      map(s.length, (i) => (Number.isNaN(d[i]) ? NaN : Math.max(d[i], 0))),
      n,
    ),
    w = rma(
      map(s.length, (i) => (Number.isNaN(d[i]) ? NaN : Math.max(-d[i], 0))),
      n,
    );
  return map(s.length, (i) =>
    Number.isNaN(u[i]) ? NaN : w[i] === 0 ? (u[i] === 0 ? 50 : 100) : 100 - 100 / (1 + u[i] / w[i]),
  );
}
export const macd = (s: In, f: number, w: number, g: number) => {
  const a = ema(s, f),
    b = ema(s, w),
    m = map(s.length, (i) => a[i] - b[i]),
    q = ema(m, g);
  return { macd: m, signal: q, hist: map(s.length, (i) => m[i] - q[i]) };
};
export const stochK = (c: In, h: In, l: In, n: number) => {
  const a = highest(h, n),
    b = lowest(l, n);
  return map(c.length, (i) => (a[i] === b[i] ? 50 : (100 * (c[i] - b[i])) / (a[i] - b[i])));
};
export const src = (b: Bars, k = 'close'): Arr =>
  map(b.c.length, (i) => {
    switch (k) {
      case 'open':
        return b.o[i];
      case 'high':
        return b.h[i];
      case 'low':
        return b.l[i];
      case 'hl2':
        return (b.h[i] + b.l[i]) / 2;
      case 'hlc3':
        return (b.h[i] + b.l[i] + b.c[i]) / 3;
      case 'ohlc4':
        return (b.o[i] + b.h[i] + b.l[i] + b.c[i]) / 4;
      case 'volume':
        return b.v[i];
      default:
        return b.c[i];
    }
  });
export const cci = (b: Bars, n: number) => {
  const p = src(b, 'hlc3'),
    m = sma(p, n);
  return map(p.length, (i) => {
    if (Number.isNaN(m[i])) return NaN;
    let d = 0;
    for (let j = i - n + 1; j <= i; j++) d += Math.abs(p[j] - m[i]);
    return d ? (p[i] - m[i]) / ((0.015 * d) / n) : 0;
  });
};
export function dmi(b: Bars, n: number, g = n) {
  const N = b.c.length,
    up = map(N, (i) => {
      if (!i) return NaN;
      const u = b.h[i] - b.h[i - 1],
        d = b.l[i - 1] - b.l[i];
      return u > d && u > 0 ? u : 0;
    }),
    dn = map(N, (i) => {
      if (!i) return NaN;
      const u = b.h[i] - b.h[i - 1],
        d = b.l[i - 1] - b.l[i];
      return d > u && d > 0 ? d : 0;
    });
  const t = tr(b);
  t[0] = NaN;
  const T = rma(t, n),
    U = rma(up, n),
    D = rma(dn, n),
    p = map(N, (i) => (100 * U[i]) / T[i]),
    m = map(N, (i) => (100 * D[i]) / T[i]);
  return {
    plus: p,
    minus: m,
    adx: rma(
      map(N, (i) => (p[i] + m[i] ? (100 * Math.abs(p[i] - m[i])) / (p[i] + m[i]) : Number.isNaN(p[i]) ? NaN : 0)),
      g,
    ),
  };
}
export function mfi(b: Bars, n: number): Arr {
  const p = src(b, 'hlc3'),
    o = nan(p.length);
  let u = 0,
    d = 0;
  const f = (i: number, s: number) => {
    const m = p[i] * b.v[i] * s;
    if (p[i] > p[i - 1]) u += m;
    else if (p[i] < p[i - 1]) d += m;
  };
  for (let i = 1; i < p.length; i++) {
    f(i, 1);
    if (i > n) f(i - n, -1);
    if (i >= n) o[i] = u + d < 1e-9 ? 50 : (100 * Math.max(0, u)) / (Math.max(0, u) + Math.max(0, d));
  }
  return o;
}
export const obv = (b: Bars) => {
  let q = 0;
  return map(b.c.length, (i) => (q += i ? Math.sign(b.c[i] - b.c[i - 1]) * b.v[i] : 0));
};
const clv = (b: Bars, i: number) =>
  b.h[i] === b.l[i] ? 0 : ((2 * b.c[i] - b.l[i] - b.h[i]) / (b.h[i] - b.l[i])) * b.v[i];
export const adl = (b: Bars) => {
  let q = 0;
  return map(b.c.length, (i) => (q += clv(b, i)));
};
export const cmf = (b: Bars, n: number) => {
  const a = sma(
      map(b.c.length, (i) => clv(b, i)),
      n,
    ),
    v = sma(b.v, n);
  return map(b.c.length, (i) => a[i] / v[i]);
};
export const willr = (b: Bars, n: number) => {
  const a = highest(b.h, n),
    z = lowest(b.l, n);
  return map(b.c.length, (i) => (a[i] === z[i] ? -50 : (-100 * (a[i] - b.c[i])) / (a[i] - z[i])));
};
export const aroon = (b: Bars, n: number) => {
  const a = extreme(b.h, n + 1, true, true),
    z = extreme(b.l, n + 1, false, true);
  return { up: map(a.length, (i) => (100 * (n - a[i])) / n), down: map(a.length, (i) => (100 * (n - z[i])) / n) };
};
export function sar(b: Bars, st = 0.02, inc = 0.02, mx = 0.2): Arr {
  const n = b.c.length,
    o = nan(n);
  if (n < 2) return o;
  let up = !(b.l[0] - b.l[1] > 0 && b.l[0] - b.l[1] > b.h[1] - b.h[0]),
    ep = up ? b.h[1] : b.l[1],
    s = up ? b.l[0] : b.h[0],
    af = st;
  for (let i = 1; i < n; i++) {
    if (up ? b.l[i] <= s : b.h[i] >= s) {
      // 반전
      s = up ? Math.max(ep, b.h[i - 1], b.h[i]) : Math.min(ep, b.l[i - 1], b.l[i]);
      o[i] = s;
      up = !up;
      af = st;
      ep = up ? b.h[i] : b.l[i];
    } else {
      o[i] = s;
      if (up ? b.h[i] > ep : b.l[i] < ep) {
        ep = up ? b.h[i] : b.l[i];
        af = Math.min(mx, af + inc);
      }
    }
    s += af * (ep - s);
    s = up ? Math.min(s, b.l[i - 1], b.l[i]) : Math.max(s, b.h[i - 1], b.h[i]);
  }
  return o;
}
export function supertrend(b: Bars, n: number, m: number) {
  const a = atr(b, n),
    N = b.c.length,
    up = nan(N),
    dn = nan(N),
    line = nan(N),
    dir = nan(N);
  let U = NaN,
    L = NaN,
    d = 1;
  for (let i = 0; i < N; i++) {
    if (Number.isNaN(a[i])) continue;
    const mid = (b.h[i] + b.l[i]) / 2,
      u = mid + m * a[i],
      l = mid - m * a[i],
      pc = b.c[i - 1];
    const pu = U,
      pl = L;
    U = Number.isNaN(pu) || u < pu || pc > pu ? u : pu;
    L = Number.isNaN(pl) || l > pl || pc < pl ? l : pl;
    if (!Number.isNaN(pu)) d = d === 1 ? (b.c[i] > U ? -1 : 1) : b.c[i] < L ? 1 : -1; // -1 = 상승
    dir[i] = d;
    line[i] = d < 0 ? L : U;
    if (d < 0) up[i] = L;
    else dn[i] = U;
  }
  return { line, dir, up, down: dn };
}
export function vwap(b: Bars, anchor: string, cal: Calendar = calendars['247'], mult = 1) {
  const N = b.c.length,
    o = nan(N),
    u = nan(N),
    l = nan(N);
  let pv = 0,
    v = 0,
    p2 = 0,
    key = NaN;
  for (let i = 0; i < N; i++) {
    const day = cal.dayOf(b.t[i]),
      d = new Date(day * 864e5),
      k =
        anchor === 'week'
          ? monday(day)
          : anchor === 'month'
            ? d.getUTCFullYear() * 12 + d.getUTCMonth()
            : anchor === 'year'
              ? d.getUTCFullYear()
              : day;
    if (k !== key) {
      key = k;
      pv = v = p2 = 0;
    }
    const p = (b.h[i] + b.l[i] + b.c[i]) / 3;
    pv += p * b.v[i];
    p2 += p * p * b.v[i];
    v += b.v[i];
    if (v > 0) {
      o[i] = pv / v;
      const s = Math.sqrt(Math.max(0, p2 / v - o[i] ** 2)) * mult;
      u[i] = o[i] + s;
      l[i] = o[i] - s;
    }
  }
  return { vwap: o, upper: u, lower: l };
}
export function zigzag(b: Bars, pct: number): Arr {
  const o = nan(b.c.length);
  if (!b.c.length) return o;
  const pts: [number, number][] = [];
  let dir = 0,
    hi = 0,
    lo = 0;
  const k = pct / 100;
  for (let i = 0; i < b.c.length; i++) {
    if (b.h[i] > b.h[hi]) hi = i;
    if (b.l[i] < b.l[lo]) lo = i;
    if (dir >= 0 && b.l[i] < b.h[hi] * (1 - k) && i > hi) {
      pts.push([hi, b.h[hi]]);
      dir = -1;
      lo = i;
    } else if (dir <= 0 && b.h[i] > b.l[lo] * (1 + k) && i > lo) {
      pts.push([lo, b.l[lo]]);
      dir = 1;
      hi = i;
    }
  }
  pts.push(dir > 0 ? [hi, b.h[hi]] : [lo, b.l[lo]]);
  const P = pts.filter((p, i) => !i || p[0] > pts[i - 1][0]);
  for (let j = 1; j < P.length; j++) {
    const [a, x] = P[j - 1],
      [z, y] = P[j];
    for (let i = a; i <= z; i++) o[i] = x + ((y - x) * (i - a)) / (z - a);
  }
  return o;
}

/** 소용돌이: 오르는 힘과 내리는 힘 */
export const vortex = (b: Bars, n: number) => {
  const N = b.c.length,
    t = sma(tr(b), n),
    p = sma(
      map(N, (i) => (i ? Math.abs(b.h[i] - b.l[i - 1]) : NaN)),
      n,
    ),
    m = sma(
      map(N, (i) => (i ? Math.abs(b.l[i] - b.h[i - 1]) : NaN)),
      n,
    );
  return { p: map(N, (i) => p[i] / t[i]), m: map(N, (i) => m[i] / t[i]) };
};
/** 횡보 지수: 100에 가까우면 횡보, 0에 가까우면 한 방향 */
export const chop = (b: Bars, n: number) => {
  const s = sma(tr(b), n),
    h = highest(b.h, n),
    l = lowest(b.l, n);
  return map(b.c.length, (i) => (h[i] === l[i] ? 100 : (100 * Math.log10((s[i] * n) / (h[i] - l[i]))) / Math.log10(n)));
};
export const ultimate = (b: Bars, x: number, y: number, z: number) => {
  const N = b.c.length,
    lo = map(N, (i) => (i ? Math.min(b.l[i], b.c[i - 1]) : NaN)),
    bp = map(N, (i) => b.c[i] - lo[i]),
    r = map(N, (i) => (i ? Math.max(b.h[i], b.c[i - 1]) - lo[i] : NaN)),
    [A, B, C] = [x, y, z].map((n) => {
      const p = sma(bp, n),
        q = sma(r, n);
      return map(N, (i) => p[i] / q[i]);
    });
  return map(N, (i) => (100 * (4 * A[i] + 2 * B[i] + C[i])) / 7);
};
export const ppo = (s: In, f: number, w: number, g: number) => {
  const a = ema(s, f),
    b = ema(s, w),
    m = map(s.length, (i) => (100 * (a[i] - b[i])) / b[i]),
    q = ema(m, g);
  return { m, s: q, h: map(s.length, (i) => m[i] - q[i]) };
};
/** 누적/분산의 빠른 평균과 느린 평균의 차이 */
export const adosc = (b: Bars, f: number, w: number) => {
  const a = adl(b),
    x = ema(a, f),
    y = ema(a, w);
  return map(a.length, (i) => x[i] - y[i]);
};
export const tsi = (s: In, w: number, f: number, g: number) => {
  const d = change(s),
    a = ema(ema(d, w), f),
    b = ema(
      ema(
        map(s.length, (i) => Math.abs(d[i])),
        w,
      ),
      f,
    ),
    t = map(s.length, (i) => (b[i] ? (100 * a[i]) / b[i] : b[i] === 0 ? 0 : NaN));
  return { t, s: ema(t, g) };
};
export const kst = (s: In, g: number) => {
  const P = [
      [10, 10],
      [15, 10],
      [20, 10],
      [30, 15],
    ].map(([r, m]) => sma(roc(s, r), m)),
    k = map(s.length, (i) => P[0][i] + 2 * P[1][i] + 3 * P[2][i] + 4 * P[3][i]);
  return { k, s: sma(k, g) };
};
export const coppock = (s: In, n: number, x: number, y: number) => {
  const a = roc(s, x),
    b = roc(s, y);
  return wma(
    map(s.length, (i) => a[i] + b[i]),
    n,
  );
};
export function fisher(b: Bars, n: number) {
  const N = b.c.length,
    m = map(N, (i) => (b.h[i] + b.l[i]) / 2),
    h = highest(m, n),
    l = lowest(m, n),
    f = nan(N);
  let v = 0,
    q = 0;
  for (let i = 0; i < N; i++) {
    if (h[i] !== h[i]) continue;
    v = 0.66 * ((h[i] === l[i] ? 0.5 : (m[i] - l[i]) / (h[i] - l[i])) - 0.5) + 0.67 * v;
    // 끝에 가까우면 0.999로 고정한다. 0.99와 0.999 사이의 값은 쓰지 않는 것이 이 지표의 정의다
    v = v > 0.99 ? 0.999 : v < -0.99 ? -0.999 : v;
    f[i] = q = 0.5 * Math.log((1 + v) / (1 - v)) + 0.5 * q;
  }
  return { f, s: map(N, (i) => (i ? f[i - 1] : NaN)) };
}
/** 고가와 저가의 폭이 벌어졌다 좁아지는지. 27을 넘었다 26.5 아래로 내려오면 방향이 바뀌기 쉽다고 본다 */
export const mass = (b: Bars, n: number, e: number) => {
  const N = b.c.length,
    x = ema(
      map(N, (i) => b.h[i] - b.l[i]),
      e,
    ),
    y = ema(x, e),
    s = sma(
      map(N, (i) => x[i] / y[i]),
      n,
    );
  return map(N, (i) => s[i] * n);
};
/** 추세를 뺀 가격. 앞날의 값을 당겨 쓰지 않는다 */
export const dpo = (s: In, n: number) => {
  const m = sma(s, n),
    k = Math.floor(n / 2) + 1;
  return map(s.length, (i) => (i >= k ? s[i] - m[i - k] : NaN));
};
/** 지난 n번의 같은 시각 봉에 견준 거래량(배). 하루 가운데 거래가 몰리는 때가 정해져 있어, 바로 앞 봉과 견주면 틀린다 */
export function relVolume(b: Bars, n: number, cal: Calendar): Arr {
  const o = nan(b.c.length),
    seen = new Map<number, number[]>();
  for (let i = 0; i < o.length; i++) {
    const k = (((b.t[i] + offsetAt(cal.tz, b.t[i])) % DAY) + DAY) % DAY;
    let q = seen.get(k);
    if (!q) seen.set(k, (q = []));
    if (q.length === n) {
      let s = 0;
      for (const x of q) s += x;
      if (s > 0) o[i] = (b.v[i] * n) / s;
      q.shift();
    }
    q.push(b.v[i]);
  }
  return o;
}
/** 양쪽 n봉보다 높은 고점과 낮은 저점. n봉이 지나야 정해진다 */
export function fractals(b: Bars, n: number) {
  const N = b.c.length,
    up = nan(N),
    dn = nan(N);
  for (let i = n; i < N - n; i++) {
    let u = true,
      d = true;
    for (let j = 1; j <= n && (u || d); j++) {
      if (!(b.h[i] > b.h[i - j] && b.h[i] >= b.h[i + j])) u = false;
      if (!(b.l[i] < b.l[i - j] && b.l[i] <= b.l[i + j])) d = false;
    }
    if (u) up[i] = b.h[i];
    if (d) dn[i] = b.l[i];
  }
  return { up, dn };
}
/** 피벗 포인트. 끝난 기간의 고가·저가·종가로 다음 기간의 지지와 저항을 셈한다 */
export function pivots(b: Bars, kind: string) {
  const N = b.c.length,
    P = map(N, (i) => (b.h[i] + b.l[i] + b.c[i]) / 3),
    R = (f: (h: number, l: number, c: number, p: number) => number) => map(N, (i) => f(b.h[i], b.l[i], b.c[i], P[i])),
    // 저항과 지지는 기준값에서 같은 거리다
    pair = (k: number, base: 'p' | 'c') => [
      R((h, l, c, p) => (base === 'p' ? p : c) + k * (h - l)),
      R((h, l, c, p) => (base === 'p' ? p : c) - k * (h - l)),
    ],
    L =
      kind === 'fib'
        ? [pair(0.382, 'p'), pair(0.618, 'p'), pair(1, 'p')]
        : kind === 'cam'
          ? [pair(1.1 / 12, 'c'), pair(1.1 / 6, 'c'), pair(1.1 / 4, 'c')]
          : [
              [R((_h, l, _c, p) => 2 * p - l), R((h, _l, _c, p) => 2 * p - h)],
              pair(1, 'p'),
              [R((h, l, _c, p) => 2 * p + h - 2 * l), R((h, l, _c, p) => 2 * p - 2 * h + l)],
            ];
  return { p: P, r1: L[0][0], s1: L[0][1], r2: L[1][0], s2: L[1][1], r3: L[2][0], s3: L[2][1] };
}
