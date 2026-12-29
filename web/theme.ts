import { rgba } from '../shared/drawing.ts';
/** 색의 유일한 원천. CSS 변수와 캔버스가 함께 쓴다. 규칙은 docs/design.md */
export interface Palette {
  film: string;
  desk: string;
  rule: string;
  edge: string;
  /** 차트와 옆 패널이 만나는 선. 경계선보다 한 단계 또렷하다 */
  seam: string;
  ink: string;
  soft: string;
  pencil: string;
  onPencil: string;
  wash: string;
  up: string;
  down: string;
  /** 봉의 색. 면이 넓고 글자가 아니라 읽기 대비에 묶이지 않으므로 글자의 up/down보다 선명하다 */
  cu: string;
  cd: string;
  warn: string;
  grid: string;
  tick: string;
  vol: string;
  tag: string;
  onTag: string;
  pop: string;
  shade: string;
  c: string[];
}
export const PALETTES: Record<'light' | 'dark', Palette> = {
  light: {
    film: '#fdfdfe',
    desk: '#e9ebf0',
    rule: '#f3f4f7',
    edge: '#c3c9d3',
    seam: '#a9b1be',
    ink: '#14181f',
    soft: '#535b69',
    pencil: '#1259c3',
    onPencil: '#ffffff',
    wash: '#d8e1f0',
    up: '#007a52',
    down: '#cc1f37',
    cu: '#00a86b',
    cd: '#ee2f4a',
    warn: '#8a5a00',
    grid: '#eff1f4',
    tick: '#848c99',
    vol: '#d8dce3',
    tag: '#14181f',
    onTag: '#ffffff',
    pop: '#ffffff',
    shade: 'rgba(20,24,31,0.18)',
    c: ['#c97400', '#1259c3', '#7a3fd0', '#008fa3', '#c42d78', '#4f8a00', '#d9480f', '#47658a'],
  },
  dark: {
    film: '#0a0b0e',
    desk: '#181b21',
    rule: '#0f1115',
    edge: '#2f343e',
    seam: '#4a5160',
    ink: '#e8eaef',
    soft: '#9aa1ae',
    pencil: '#5ba8ff',
    onPencil: '#07111d',
    wash: '#273142',
    up: '#1fd693',
    down: '#ff5468',
    cu: '#0fd78c',
    cd: '#ff3b53',
    warn: '#ffb938',
    grid: '#16181d',
    tick: '#5c6472',
    vol: '#22262f',
    tag: '#e8eaef',
    onTag: '#0a0b0e',
    pop: '#20242c',
    shade: 'rgba(0,0,0,0.6)',
    c: ['#ffab2e', '#5ba8ff', '#b48aff', '#22d3e6', '#ff79b8', '#a3e043', '#ff7d45', '#8fb0db'],
  },
};
export type CandleStyle = 'basic' | 'korean' | 'mono';
export function candleColors(p: Palette, s: CandleStyle, dark: boolean): [string, string] {
  return s === 'korean'
    ? dark
      ? ['#ff4757', '#2e95ff']
      : ['#e8293c', '#1268e0']
    : s === 'mono'
      ? dark
        ? ['#d6dae2', '#6c7482']
        : ['#9aa2af', '#323944']
      : [p.cu, p.cd];
}
const lum = (c: string) => {
  const f = (v: number) => {
      v /= 255;
      return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
    },
    [r, g, b] = rgba(c);
  return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
};
export const contrast = (a: string, b: string) => {
  const x = lum(a),
    y = lum(b);
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
};
const memo = new Map<string, string>();
/** 바탕과 겹쳐 안 보이는 색은 밝기만 뒤집어 보여 준다. 저장된 색은 그대로다. */
export function legible(color: string, film: string): string {
  const k = color + film;
  let r = memo.get(k);
  if (r) return r;
  const [a, b, c, o] = rgba(color);
  r = color;
  if (contrast(color, film) < 1.7) {
    const mx = Math.max(a, b, c) / 255,
      mn = Math.min(a, b, c) / 255,
      l = (mx + mn) / 2,
      d = mx - mn,
      s = d ? d / (1 - Math.abs(2 * l - 1)) : 0,
      [x, y, z] = [a / 255, b / 255, c / 255];
    const h = !d ? 0 : mx === x ? ((y - z) / d + 6) % 6 : mx === y ? (z - x) / d + 2 : (x - y) / d + 4,
      n = lum(film) > 0.4 ? Math.min(0.32, 1 - l) : Math.max(0.78, 1 - l);
    r = `hsla(${(h * 60).toFixed(0)}, ${(s * 100).toFixed(0)}%, ${(n * 100).toFixed(0)}%, ${o})`;
  }
  if (memo.size > 2000) memo.clear();
  memo.set(k, r);
  return r;
}
export function applyPalette(p: Palette, dark: boolean) {
  const s = document.documentElement.style;
  for (const [k, v] of Object.entries(p))
    if (typeof v === 'string') s.setProperty(`--${k.replace(/[A-Z]/g, (m) => '-' + m.toLowerCase())}`, v);
  s.colorScheme = dark ? 'dark' : 'light';
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  document.querySelector('meta[name=theme-color]')?.setAttribute('content', p.desk);
}
