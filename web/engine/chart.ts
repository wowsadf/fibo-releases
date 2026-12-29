import { emptyBars, type Bars } from '../../shared/bars.ts';
import { dateOf, monday, sessionState } from '../../shared/calendar.ts';
import {
  shiftPoint,
  DEFAULT_STYLE,
  build,
  compact,
  fromS,
  splitFactor,
  splitNow,
  toS,
  toolOf,
  type Drawing,
  type Point,
  type Prim,
  type Scale,
  type Split,
  type Style,
  type ToolType,
  type W,
  type World,
} from '../../shared/drawing.ts';
import { PERIOD, tfOf, INDICATORS, compute, inputsOf, type IndicatorUse, type Tone } from '../../shared/indicators.ts';
import type { MarkOut, PlotOut } from '../../shared/script.ts';
import { formatPrice } from '../../shared/symbols.ts';
import { barEnd, type TimeAxis } from '../../shared/timeaxis.ts';
import { candleColors, contrast, legible, type CandleStyle, type Palette } from '../theme.ts';
import { crisp, distance, paint, type View } from './paint.ts';
import { volumeProfile, type Profile } from '../../shared/profile.ts';
import { candles, record, shapes, type Mark, type Shape } from '../../shared/patterns.ts';
import { latest, closedBefore, spread, type Higher } from '../../shared/higher.ts';
import { clockOf, fullTime, priceTicks, timeTicks, type Clock } from './ticks.ts';
import { attachInput, type InputApi } from './input.ts';

export const FONT = '"IBM Plex Sans KR", "Malgun Gothic", sans-serif';
export type ChartKind =
  | 'candle'
  | 'hollow'
  | 'volc'
  | 'bar'
  | 'hl'
  | 'line'
  | 'step'
  | 'markers'
  | 'hl2'
  | 'ohlc4'
  | 'area'
  | 'hlc'
  | 'base'
  | 'col'
  | 'ha';
export type Magnet = 'off' | 'weak' | 'strong';
export interface Overlay {
  title: string;
  plots: PlotOut[];
  marks: MarkOut[];
  hlines: { price: number; color: string; title: string }[];
  bg: (string | null)[];
  own: boolean;
  fills?: { bar: number; price: number; dir: 1 | -1; id: string }[];
}
export interface Compare {
  symbol: string;
  name: string;
  color: string;
  values: Float64Array;
}
export interface AlertLine {
  id: string;
  price: number;
  label: string;
  movable: boolean;
}
export interface TimeMark {
  t: number;
  kind: '배당' | '분할' | '실적';
  text: string;
}
export interface Options {
  kind: ChartKind;
  scale: Scale | 'pct';
  candles: CandleStyle;
  magnet: Magnet;
  tz: string;
  grid: boolean;
  countdown: boolean;
  volume: boolean;
  marks: boolean;
  sessions: boolean;
  extremes: boolean;
  hideDrawings: boolean;
  lockDrawings: boolean;
  stay: boolean;
  invert: boolean;
}
export const DEFAULT_OPTIONS: Options = {
  kind: 'candle',
  scale: 'lin',
  candles: 'basic',
  magnet: 'weak',
  tz: '',
  grid: true,
  countdown: true,
  volume: true,
  marks: true,
  sessions: false,
  extremes: false,
  hideDrawings: false,
  lockDrawings: false,
  stay: false,
  invert: false,
};
export interface Data {
  symbol: string;
  bars: Bars;
  axis: TimeAxis;
  splits: Split[];
  digits: number;
  live: boolean;
  ext: boolean;
}
export interface Pane {
  id: string;
  use?: IndicatorUse;
  script?: Overlay;
  top: number;
  h: number;
  weight: number;
  lo: number;
  hi: number;
  auto: boolean;
  full?: boolean;
}
export interface Cross {
  i: number;
  x: number;
  y: number;
  pane: Pane | null;
  price: number;
}
export interface Handle {
  x: number;
  y: number;
  id: number;
  set(p: Point, d: Drawing): Drawing;
}
export interface Events {
  cross(c: Cross | null): void;
  select(id: string | null): void;
  commit(next: Drawing, prev: Drawing | null, copy?: boolean): void;
  toolDone(): void;
  view(): void;
  /** 비교하는 %의 기준 봉이 바뀌었다 */
  base(): void;
  menu(
    x: number,
    y: number,
    at: { price: number; i: number; id: string | null; pane: Pane | null; zone: 'plot' | 'price' | 'time' },
  ): void;
  open(id: string): void;
  alertMove(id: string, price: number): void;
  paneSize(weights: Record<string, number>): void;
  draft(n: number, need: number): void;
  text(d: Drawing): void;
  focus(): void;
  pickBar(i: number): void;
  scaleAuto(auto: boolean): void;
  multi(ids: string[]): void;
  commitMany(list: [Drawing, Drawing][]): void;
  plus(price: number, x: number, y: number): void;
}
type Dirty = 0 | 1 | 2 | 4 | 7;
export const MAIN = 1,
  DRAW = 2,
  OVER = 4,
  AXIS_H = 26;

export class Chart {
  readonly host: HTMLElement;
  readonly ev: Events;
  readonly layers: HTMLCanvasElement[] = [];
  readonly g: CanvasRenderingContext2D[] = [];
  w = 0;
  h = 0;
  dpr = 1;
  plotW = 0;
  axisW = 62;
  plotH = 0;
  pal: Palette;
  dark = false;
  o: Options = { ...DEFAULT_OPTIONS };
  data: Data;
  panes: Pane[] = [{ id: 'main', top: 0, h: 0, weight: 3, lo: 0, hi: 1, auto: true }];
  uses: IndicatorUse[] = [];
  private vals = new Map<string, Record<string, Float64Array>>();
  scripts: Overlay[] = [];
  compare: Compare[] = [];
  alerts: AlertLine[] = [];
  tmarks: TimeMark[] = [];
  /** 화면 오른쪽 끝의 봉 번호(소수)와 봉 간격(px) */
  right = 0;
  space = 7;
  drawings: Drawing[] = [];
  selected: string | null = null;
  hover: string | null = null;
  tool: ToolType | null = null;
  toolStyle: Partial<Drawing> = {};
  draft: Drawing | null = null;
  editing: Drawing | null = null;
  cross: Cross | null = null;
  synced: number | null = null;
  cursor: { x: number; y: number } | null = null;
  touch = false;
  replayPick = false;
  ruler: { a: Point; b: Point; pane: string } | null = null;
  input!: InputApi;
  private dirty = 0;
  private raf = 0;
  private clock: Clock;
  private tcache = new Map<number, [number, string]>();
  private prims = new Map<string, { d: Drawing; key: string; prims: Prim[]; P: W[] }>();
  private dataKey = 0;
  private ro: ResizeObserver;
  private resolution?: MediaQueryList;
  private watchDpr = () => {
    this.resolution?.removeEventListener('change', this.watchDpr);
    this.resolution = window.matchMedia('(resolution: ' + window.devicePixelRatio + 'dppx)');
    this.resolution.addEventListener('change', this.watchDpr);
    this.resize();
  };
  private off: () => void;
  private tick: number;
  private calcTimer = 0;
  private haBars: Bars | null = null;
  private fling = 0;
  dead = false;
  alertHot: string | null = null;
  frames = 0;
  cost = 0;
  onLayout: (() => void) | null = null;
  multi = new Set<string>();
  extra = new Map<string, Drawing>();
  box: { x0: number; y0: number; x1: number; y1: number } | null = null;
  plusHot = false;

  constructor(host: HTMLElement, pal: Palette, dark: boolean, axis: TimeAxis, ev: Events) {
    this.host = host;
    this.ev = ev;
    this.pal = pal;
    this.dark = dark;
    this.data = { symbol: '', bars: emptyBars(), axis, splits: [], digits: 2, live: false, ext: false };
    this.clock = clockOf(axis.cal, '');
    for (let i = 0; i < 3; i++) {
      const c = document.createElement('canvas');
      c.className = 'layer';
      host.append(c);
      this.layers.push(c);
      this.g.push(c.getContext('2d', { alpha: i > 0 })!);
    }
    this.ro = new ResizeObserver(() => this.resize());
    this.ro.observe(host);
    this.off = attachInput(this);
    this.tick = window.setInterval(() => {
      if (this.o.countdown && this.data.live) this.mark(MAIN);
    }, 1000);
    this.watchDpr();
  }
  destroy() {
    this.dead = true;
    this.ro.disconnect();
    this.resolution?.removeEventListener('change', this.watchDpr);
    this.off();
    clearInterval(this.tick);
    clearTimeout(this.calcTimer);
    cancelAnimationFrame(this.raf);
    cancelAnimationFrame(this.fling);
    for (const c of this.layers) c.remove();
  }
  get main() {
    return this.panes[0];
  }
  get last() {
    return this.data.bars.c.length - 1;
  }
  get scale(): Scale {
    return this.o.scale === 'log' ? 'log' : 'lin';
  }
  scaleOf(p: Pane): Scale {
    return p === this.main ? this.scale : 'lin';
  }
  mark(d: Dirty | number) {
    this.dirty |= d;
    if (!this.raf && !this.dead)
      this.raf = requestAnimationFrame(() => {
        this.raf = 0;
        const t = performance.now(),
          k = this.dirty;
        this.dirty = 0;
        this.render(k);
        this.cost = performance.now() - t;
        this.frames++;
      });
  }
  private resize() {
    const r = this.host.getBoundingClientRect(),
      dpr = window.devicePixelRatio || 1;
    if (!r.width || !r.height) return;
    const old = this.plotW;
    this.w = r.width;
    this.h = r.height;
    this.dpr = dpr;
    for (const c of this.layers) {
      c.width = Math.round(r.width * dpr);
      c.height = Math.round(r.height * dpr);
      c.style.width = `${r.width}px`;
      c.style.height = `${r.height}px`;
    }
    this.layout();
    if (!old) this.home();
    this.mark(7);
  }

  // ── 자료 ──
  setData(d: Data, keep: 'home' | 'time' | 'same') {
    const old = this.data,
      seen =
        old.bars.t.length && this.plotW
          ? { t: old.axis.timeAt(this.right - this.plotW / this.space / 2), end: this.right >= old.bars.t.length - 1 }
          : null,
      sym = old.symbol !== d.symbol;
    this.data = d;
    this.dataKey++;
    this.haBars = null;
    this.tcache.clear();
    this.prims.clear();
    this.clock = clockOf(d.axis.cal, this.o.tz);
    if (sym || old.axis.iv.id !== d.axis.iv.id) this.higher.clear();
    else for (const h of this.higher.values()) h.at = new Int32Array(0);
    if (sym) {
      this.draft = this.editing = null;
      this.selected = this.hover = null;
      this.ruler = null;
      for (const p of this.panes) p.auto = true;
      this.ev.scaleAuto(true);
    }
    if (keep === 'home' || !seen) this.home();
    else if (keep === 'time') {
      if (seen.end) this.home();
      else this.right = d.axis.indexOf(seen.t) + this.plotW / this.space / 2;
    } else if (d.bars.t.length !== old.bars.t.length && old.bars.t.length) {
      const shift = d.axis.indexOf(old.bars.t[0]) - 0,
        grew = d.bars.t.length - old.bars.t.length - shift;
      this.right += shift + (this.right > old.bars.t.length - 1 ? Math.max(0, grew) : 0);
    }
    this.calc();
    this.mark(7);
  }
  /** 마지막 봉만 바뀌었을 때: 지표는 잠깐 모아서 계산한다 */
  tickData() {
    this.dataKey++;
    this.haBars = null;
    this.calcTimer ||= window.setTimeout(() => {
      this.calcTimer = 0;
      this.calc();
      this.mark(MAIN);
    }, 200);
    this.mark(
      MAIN |
        (this.drawings.some((d) => d.type === 'avwap' || d.type === 'regression' || d.type === 'vprofile') ? DRAW : 0),
    );
  }
  setUses(u: IndicatorUse[], weights: Record<string, number> = {}) {
    this.uses = u;
    this.panesFrom(weights);
    this.calc();
    this.mark(7);
  }
  setScripts(s: Overlay[], weights: Record<string, number> = {}) {
    this.scripts = s;
    this.panesFrom(weights);
    this.mark(7);
  }
  private panesFrom(weights: Record<string, number>) {
    const old = new Map(this.panes.map((p) => [p.id, p])),
      mk = (id: string, x: Partial<Pane>): Pane => ({
        ...(old.get(id) ?? { id, top: 0, h: 0, weight: weights[id] ?? 1, lo: 0, hi: 1, auto: true }),
        use: undefined,
        script: undefined,
        ...x,
        id,
      });
    this.main.weight = weights.main ?? this.main.weight;
    this.panes = [
      this.main,
      ...this.uses.filter((u) => INDICATORS[u.id]?.pane === 'own' && !u.hidden).map((u) => mk(u.uid, { use: u })),
      ...this.scripts.filter((s) => s.own).map((s) => mk('script:' + s.title, { script: s })),
    ];
    this.layout();
  }
  /** 상위 봉 자료: 봉 간격 → 봉. 지표가 다른 간격에서 계산될 때 쓴다 */
  private higher = new Map<string, Higher>();
  setHigher(L: Map<string, { bars: Bars; axis: TimeAxis }>) {
    const { axis, bars } = this.data;
    this.higher.clear();
    for (const [k, h] of L)
      this.higher.set(k, { ...h, at: closedBefore(axis, bars.t.length, h.axis, h.bars.t.length) });
    this.calc();
    this.mark(7);
  }
  private calc() {
    const { bars, axis } = this.data;
    this.vals.clear();
    for (const u of this.uses) {
      if (!INDICATORS[u.id]) continue;
      const tf = tfOf(u, axis.iv.id),
        per = INDICATORS[u.id].per;
      if (tf && (per || tf !== axis.iv.id)) {
        const h = this.higher.get(tf);
        if (!h) continue;
        // 새 봉이 생기면 짝을 다시 맞춘다
        if (h.at.length !== bars.t.length) h.at = closedBefore(axis, bars.t.length, h.axis, h.bars.t.length);
        const v = compute(u, h.bars, axis.cal);
        if (per) {
          if (h.day?.length !== bars.t.length) h.day = closedBefore(axis, bars.t.length, h.axis, h.bars.t.length, true);
          this.vals.set(u.uid, latest(spread(v, h.day), h.day, Number(inputsOf(u).back)));
        } else this.vals.set(u.uid, spread(v, h.at));
      } else this.vals.set(u.uid, compute(u, bars, axis.cal));
    }
    this.found();
  }
  /** 지표별로 찾은 모양. 봉이 늘거나 설정이 바뀔 때만 다시 찾고, 마지막 봉만 바뀌었을 때는 가끔 찾는다 */
  readonly shapes = new Map<string, Shape[]>();
  readonly marks = new Map<string, Mark[]>();
  private foundKey = '';
  private foundAt = 0;
  private found() {
    const U = this.uses.filter((u) => (u.id === 'shape' || u.id === 'candle') && !u.hidden),
      b = this.data.bars,
      k = `${this.data.symbol}|${this.data.axis.iv.id}|${b.t[0]}|${b.t.length}|${U.map((u) => u.uid + JSON.stringify(u.inputs)).join()}`;
    if (k === this.foundKey && performance.now() - this.foundAt < 3000) return;
    this.foundKey = k;
    this.foundAt = performance.now();
    this.shapes.clear();
    this.marks.clear();
    for (const u of U) {
      const v = inputsOf(u);
      if (u.id === 'shape') this.shapes.set(u.uid, shapes(b, Number(v.size)));
      else this.marks.set(u.uid, candles(b, v.doji === 'on'));
    }
  }
  /** 왼쪽 위에 적을 말: 그 봉에 있는 모양 */
  foundText(u: IndicatorUse, i: number): { text: string; dir: number } | null {
    if (u.id === 'candle') {
      const m = this.marks.get(u.uid)?.find((x) => i <= x.i && i > x.i - x.n);
      return m ? { text: m.name, dir: m.dir } : null;
    }
    const L = this.shapes.get(u.uid);
    if (!L) return null;
    const s = L.find((x) => i >= x.from && i <= (x.out ?? x.to));
    if (s) return { text: `${s.name}, ${this.fate(s)}`, dir: s.dir };
    const r = record(L);
    return r.all ? { text: `이 차트에서 ${r.all}번 중 ${r.hit}번 목표에 닿음`, dir: 0 } : null;
  }
  private fate(s: Shape) {
    return s.fate === 'open'
      ? '만드는 중'
      : `${s.dir > 0 ? '위로' : '아래로'} 벗어남` +
          (s.fate === 'hit' ? ', 목표 닿음' : s.fate === 'miss' ? ', 되돌아옴' : `, 목표 ${this.fmt(s.target!)}`);
  }
  value(uid: string) {
    return this.vals.get(uid);
  }
  setOptions(o: Partial<Options>) {
    const s = o.scale !== undefined && o.scale !== this.o.scale;
    this.o = { ...this.o, ...o };
    if (s) this.main.auto = true;
    if (o.tz !== undefined) {
      this.clock = clockOf(this.data.axis.cal, this.o.tz);
      this.tcache.clear();
    }
    this.mark(7);
  }
  setPalette(p: Palette, dark: boolean) {
    this.pal = p;
    this.dark = dark;
    this.mark(7);
  }
  setDrawings(d: Drawing[]) {
    this.drawings = [...d].sort((a, b) => a.z - b.z || a.createdAt - b.createdAt);
    if (this.selected && !d.some((x) => x.id === this.selected)) this.select(null);
    this.mark(DRAW | OVER);
  }
  /** 여러 그림 고르기. 하나만 남으면 보통 선택으로 돌아간다 */
  setMulti(ids: string[]) {
    const had = this.multi.size;
    this.multi = new Set(ids.length > 1 ? ids : []);
    this.selected = ids.at(-1) ?? null;
    this.ev.select(this.selected);
    if (had || this.multi.size) this.ev.multi([...this.multi]);
    this.mark(DRAW | OVER);
  }
  toggle(id: string) {
    const s = new Set(this.multi.size ? this.multi : this.selected ? [this.selected] : []);
    if (s.has(id)) s.delete(id);
    else s.add(id);
    this.setMulti([...s]);
  }
  select(id: string | null) {
    if (this.multi.size) {
      this.multi.clear();
      this.ev.multi([]);
    }
    if (this.selected === id) return;
    this.selected = id;
    this.ev.select(id);
    this.mark(DRAW | OVER);
  }
  setTool(t: ToolType | null, style: Partial<Drawing> = {}) {
    this.tool = t;
    this.toolStyle = style;
    this.draft = null;
    this.ruler = null;
    if (t) {
      this.select(null);
      if (this.touch) this.cursor = { x: this.plotW / 2, y: this.main.top + this.main.h / 2 };
    } else this.cursor = null;
    this.host.classList.toggle('drawing', !!t);
    this.ev.draft(0, t ? toolOf(t).n : 0);
    this.mark(DRAW | OVER);
  }

  // ── 좌표 ──
  X = (i: number) => this.plotW - (this.right - i) * this.space;
  I = (x: number) => this.right - (this.plotW - x) / this.space;
  Y(p: Pane, s: number) {
    const f = (p.hi - s) / (p.hi - p.lo);
    return p.top + (this.o.invert && p === this.main ? 1 - f : f) * p.h;
  }
  S(p: Pane, y: number) {
    let f = (y - p.top) / p.h;
    if (this.o.invert && p === this.main) f = 1 - f;
    return p.hi - f * (p.hi - p.lo);
  }
  priceAt(p: Pane, y: number) {
    return fromS(this.S(p, y), this.scaleOf(p));
  }
  paneAt(y: number): Pane | null {
    return this.panes.find((p) => p.h > 0 && y >= p.top && y < p.top + p.h) ?? null;
  }
  paneOf(d: Drawing): Pane | null {
    return !d.pane ? this.main : (this.panes.find((p) => p.use?.id === d.pane) ?? null);
  }
  view(p: Pane): View {
    return {
      x: this.X,
      y: (s) => this.Y(p, s) - p.top,
      w: this.plotW,
      h: p.h,
      film: this.pal.film,
      paper: this.pal.pop,
      font: FONT,
    };
  }
  world(p: Pane): World {
    return {
      axis: this.data.axis,
      bars: this.data.bars,
      scale: this.scaleOf(p),
      splits: p === this.main ? this.data.splits : [],
      ux: this.space,
      uy: (p.h / (p.hi - p.lo)) * (this.o.invert ? -1 : 1),
      fmt: (x) => this.fmt(x, p),
      up: this.pal.up,
      down: this.pal.down,
      ink: this.pal.ink,
    };
  }
  fmt(x: number, p: Pane = this.main) {
    return p === this.main
      ? formatPrice(x, this.data.digits)
      : Math.abs(x) >= 1e5
        ? compact(x)
        : formatPrice(x, Math.abs(x) >= 100 ? 1 : 2);
  }
  /** %의 기준: 화면에 온전히 들어온 첫 봉. 선, 꼬리표, 눈금, 왼쪽 위 글자가 모두 이것을 쓴다 */
  private get zero() {
    return Math.max(0, Math.min(this.last, Math.ceil(this.I(0))));
  }
  get pctBase() {
    return this.data.bars.c[this.zero] || 1;
  }
  /** 비교하는 종목의 기준값. 그때 아직 상장 전이면 처음 나온 값 */
  baseOf(v: ArrayLike<number>) {
    for (let i = this.zero; i <= this.last; i++) if (Number.isFinite(v[i])) return v[i];
    return NaN;
  }

  /** 왼쪽 위 글자가 쓰는 기준값. 글자가 어느 봉을 기준으로 쓰였는지 적어 두어, 그릴 때 다르면 다시 쓰게 한다 */
  shownBase(v: ArrayLike<number>) {
    this.told = this.zero;
    return this.baseOf(v);
  }

  // ── 보기 ──
  home() {
    this.right = this.last + Math.max(4, Math.min(24, (this.plotW * 0.1) / this.space));
    this.mark(7);
    this.ev.view();
  }
  limit() {
    const n = this.last,
      vis = this.plotW / this.space;
    this.right = Math.min(n + vis * 0.92 + 400, Math.max(this.right, Math.min(8, vis * 0.5)));
  }
  pan(dx: number, dy = 0, p: Pane | null = null) {
    this.right -= dx / this.space;
    if (p && !p.auto && dy) {
      const k = ((p.hi - p.lo) / p.h) * dy * (this.o.invert && p === this.main ? -1 : 1);
      p.lo += k;
      p.hi += k;
    }
    this.limit();
    this.mark(7);
    this.ev.view();
  }
  zoom(f: number, x: number) {
    const i = this.I(x),
      s = Math.max(Math.max(0.05, this.plotW / (this.last + 600)), Math.min(this.plotW / 4, this.space * f));
    this.space = s;
    this.right = i + (this.plotW - x) / s;
    this.limit();
    this.mark(7);
    this.ev.view();
  }
  zoomY(p: Pane, f: number, y = p.top + p.h / 2) {
    const s = this.S(p, y);
    p.auto = false;
    p.lo = s - (s - p.lo) * f;
    p.hi = s + (p.hi - s) * f;
    if (p === this.main) this.ev.scaleAuto(false);
    this.mark(7);
  }
  setAuto(p: Pane, a: boolean) {
    p.auto = a;
    if (p === this.main) this.ev.scaleAuto(a);
    this.mark(7);
  }
  flick(v: number) {
    cancelAnimationFrame(this.fling);
    if (Math.abs(v) < 0.05 || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    let t = performance.now();
    const f = (n: number) => {
      const dt = Math.min(40, n - t);
      t = n;
      this.pan(v * dt);
      v *= Math.exp(-dt / 260);
      if (Math.abs(v) > 0.02 && !this.dead) this.fling = requestAnimationFrame(f);
    };
    this.fling = requestAnimationFrame(f);
  }
  stop() {
    cancelAnimationFrame(this.fling);
  }
  goto(t: number) {
    this.right = this.data.axis.indexOf(t) + this.plotW / this.space / 2;
    this.limit();
    this.mark(7);
    this.ev.view();
  }
  show(from: number, to: number) {
    this.space = Math.max(0.05, Math.min(this.plotW / 4, this.plotW / Math.max(4, to - from)));
    this.right = to;
    this.limit();
    this.mark(7);
    this.ev.view();
  }
  layout() {
    this.plotH = Math.max(0, this.h - AXIS_H);
    const full = this.panes.find((p) => p.full),
      P = full ? [full] : this.panes,
      sum = P.reduce((a, p) => a + p.weight, 0);
    let y = 0;
    for (const p of this.panes) p.h = 0;
    P.forEach((p, i) => {
      p.top = Math.round(y);
      const n = i === P.length - 1 ? this.plotH : y + (this.plotH * p.weight) / sum;
      p.h = Math.max(0, Math.round(n) - p.top - (i === P.length - 1 ? 0 : 1));
      y = n;
    });
    this.plotW = Math.max(10, this.w - this.axisW);
    this.onLayout?.();
  }

  // ── 그리기 순서 ──
  render(k: number) {
    if (!this.w) return;
    if (k & MAIN) this.drawMain();
    if (k & (DRAW | MAIN)) this.drawDrawings();
    this.drawOver();
  }
  /** 다음 화면 갱신을 기다리지 않고 지금 그린다 (캡처·시험용) */
  flush() {
    cancelAnimationFrame(this.raf);
    this.raf = 0;
    this.dirty = 0;
    this.render(7);
  }
  private fit() {
    const a = Math.max(0, Math.floor(this.I(0))),
      z = Math.min(this.last, Math.ceil(this.I(this.plotW))),
      b = this.data.bars;
    for (const p of this.panes) {
      if (!p.auto || !p.h) continue;
      let lo = Infinity,
        hi = -Infinity;
      const sc = this.scaleOf(p),
        eat = (v: ArrayLike<number>) => {
          for (let i = a; i <= z; i++) {
            const x = v[i];
            if (x === x) {
              if (x < lo) lo = x;
              if (x > hi) hi = x;
            }
          }
        };
      if (p === this.main) {
        for (let i = a; i <= z; i++) {
          if (b.l[i] < lo) lo = b.l[i];
          if (b.h[i] > hi) hi = b.h[i];
        }
        const L = lo,
          H = hi,
          r = H - L;
        for (const u of this.uses) {
          const d = INDICATORS[u.id],
            v = this.vals.get(u.uid);
          if (d?.pane !== 'main' || u.hidden || !v || u.id === 'vol') continue;
          for (const q of d.plots) if (!q.shift && !q.step) eat(v[q.id]);
        }
        for (const s of this.scripts) if (!s.own) for (const q of s.plots) eat(q.values);
        if (Number.isFinite(r)) {
          lo = Math.max(lo, L - r * 0.6);
          hi = Math.min(hi, H + r * 0.6);
        }
        if (this.o.scale === 'pct')
          for (const c of this.compare) {
            const k = this.pctBase / this.baseOf(c.values);
            for (let i = a; i <= z; i++) {
              const x = c.values[i] * k;
              if (x === x) {
                lo = Math.min(lo, x);
                hi = Math.max(hi, x);
              }
            }
          }
      } else if (p.use) {
        const d = INDICATORS[p.use.id],
          v = this.vals.get(p.use.uid);
        if (d.range) [lo, hi] = d.range;
        else if (v) for (const q of d.plots) eat(v[q.id]);
        if (d.hlines && !d.range)
          for (const x of d.hlines)
            if (hi - lo > 0 && x > lo - (hi - lo) && x < hi + (hi - lo)) {
              lo = Math.min(lo, x);
              hi = Math.max(hi, x);
            }
      } else if (p.script) {
        for (const q of p.script.plots) eat(q.values);
        for (const x of p.script.hlines) {
          lo = Math.min(lo, x.price);
          hi = Math.max(hi, x.price);
        }
      }
      if (!(hi >= lo)) {
        lo = 0;
        hi = 1;
      }
      let s = toS(lo, sc),
        t = toS(hi, sc);
      if (t - s < 1e-9 * Math.max(1, Math.abs(t))) {
        const e = Math.abs(t) * 0.01 || 1;
        s -= e;
        t += e;
      }
      const m =
        p === this.main
          ? [0.07, this.o.volume || this.uses.some((u) => u.id === 'vol' && !u.hidden) ? 0.16 : 0.08]
          : [0.08, 0.08];
      p.hi = t + (t - s) * m[0];
      p.lo = s - (t - s) * m[1];
    }
  }
  tone(t: Tone, custom?: string) {
    return custom
      ? legible(custom, this.pal.film)
      : t === 'up'
        ? this.colors[0]
        : t === 'down'
          ? this.colors[1]
          : t === 'mute'
            ? this.pal.tick
            : this.pal.c[+t[1] - 1];
  }
  get colors() {
    return candleColors(this.pal, this.o.candles, this.dark);
  }
  ha(): Bars {
    if (this.haBars) return this.haBars;
    const b = this.data.bars,
      r: Bars = { ...b, o: [], h: [], l: [], c: [] };
    for (let i = 0; i < b.c.length; i++) {
      const c = (b.o[i] + b.h[i] + b.l[i] + b.c[i]) / 4,
        o = i ? (r.o[i - 1] + r.c[i - 1]) / 2 : (b.o[i] + b.c[i]) / 2;
      r.o.push(o);
      r.c.push(c);
      r.h.push(Math.max(b.h[i], o, c));
      r.l.push(Math.min(b.l[i], o, c));
    }
    return (this.haBars = r);
  }

  /** 축 글자의 폭. 숫자 폭이 모두 같으므로 자리 모양만 같으면 다시 재지 않는다 */
  private widths = new Map<string, number>();
  refont() {
    this.widths.clear();
    this.mark(7);
  }
  private wide(g: CanvasRenderingContext2D, s: string) {
    const k = s.replace(/\d/g, '0');
    let w = this.widths.get(k);
    if (w === undefined) {
      w = g.measureText(k).width;
      if (this.widths.size > 500) this.widths.clear();
      this.widths.set(k, w);
    }
    return w;
  }
  /** 왼쪽 위 글자에 마지막으로 알린 기준 봉 */
  private told = -1;
  private drawMain() {
    const {
      g: [g],
      pal,
      dpr,
    } = this;
    this.fit();
    let T = this.panes.map((p) => (p.h ? this.ticksOf(p) : null));
    g.font = `500 11px ${FONT}`;
    let aw = 44;
    T.forEach((t, i) => {
      for (const x of t?.ticks ?? []) if (x.big) aw = Math.max(aw, this.wide(g, this.axisText(this.panes[i], x.p)));
    });
    if (this.last >= 0) {
      const { h, c } = this.data.bars,
        pct = this.o.scale === 'pct';
      g.font = `600 11px ${FONT}`; // 꼬리표는 굵은 글자라 조금 더 넓다
      aw = Math.max(
        aw,
        this.wide(g, pct ? this.axisText(this.main, (c[this.last] / this.pctBase - 1) * 100) : this.fmt(h[this.last])) +
          3,
      );
    }
    aw = Math.ceil((aw + 24) / 4) * 4;
    if (aw > this.axisW || aw < this.axisW - 8) {
      this.axisW = aw;
      this.layout();
      this.fit();
      // 폭이 바뀌면 첫 봉(% 의 기준)도 바뀔 수 있어 눈금을 다시 구한다
      T = this.panes.map((p) => (p.h ? this.ticksOf(p) : null));
    }
    if (this.o.scale === 'pct' && this.compare.length && this.told !== this.zero) {
      this.told = this.zero;
      this.ev.base();
    }
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.fillStyle = pal.film;
    g.fillRect(0, 0, this.w, this.h);
    const tt = timeTicks(this.data.axis, this.I(0), this.I(this.plotW), this.space, this.clock, this.tcache);
    this.panes.forEach((p, i) => {
      if (!p.h) return;
      const t = T[i]!;
      g.save();
      g.beginPath();
      g.rect(0, p.top, this.plotW, p.h);
      g.clip();
      if (this.o.grid) {
        g.fillStyle = pal.grid;
        for (const x of t.ticks)
          if (x.big) g.fillRect(0, crisp(this.Y(p, x.s), 1, dpr) - 0.5 / dpr, this.plotW, 1 / dpr);
        for (const x of tt) g.fillRect(crisp(this.X(x.i), 1, dpr) - 0.5 / dpr, p.top, 1 / dpr, p.h);
      }
      if (p === this.main) this.drawPrice(g, p);
      else this.drawInd(g, p);
      g.restore();
    });
    this.drawAxes(g, T, tt);
  }
  private ticksOf(p: Pane) {
    if (p === this.main && this.o.scale === 'pct') {
      const b = this.pctBase,
        r = priceTicks((p.lo / b - 1) * 100, (p.hi / b - 1) * 100, p.h, 'lin', 0.01);
      return { step: r.step, ticks: r.ticks.map((t) => ({ ...t, s: (t.p / 100 + 1) * b })) };
    }
    return priceTicks(p.lo, p.hi, p.h, this.scaleOf(p), p === this.main ? 10 ** -this.data.digits : 1e-6);
  }
  private axisText(p: Pane, v: number) {
    return p === this.main && this.o.scale === 'pct'
      ? `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(+v.toFixed(2))}%`
      : p === this.main
        ? this.fmt(v, p)
        : Math.abs(v) >= 1e4
          ? compact(v)
          : formatPrice(+v.toFixed(6), Number.isInteger(+v.toFixed(6)) ? 0 : Math.abs(v) < 1 ? 3 : 2);
  }
  private range(): [number, number, number] {
    return [
      Math.max(0, Math.floor(this.I(0)) - 1),
      Math.min(this.last, Math.ceil(this.I(this.plotW)) + 1),
      Math.max(1, Math.floor(1 / (this.space * this.dpr))),
    ];
  }

  private drawPrice(g: CanvasRenderingContext2D, p: Pane) {
    const { pal, dpr, space: s } = this,
      b = this.o.kind === 'ha' ? this.ha() : this.data.bars,
      [a, z, st] = this.range(),
      sc = this.scale,
      Y = (v: number) => this.Y(p, toS(v, sc)),
      R = (v: number) => Math.round(v * dpr) / dpr,
      [up, dn] = this.colors;
    if (z < a) return;
    if (this.data.axis.iv.kind === 'min' && this.data.ext && s > 0.6) {
      g.fillStyle = pal.rule;
      let from = -1;
      for (let i = a; i <= z + 1; i++) {
        const o = i <= z && sessionState(this.data.axis.cal, b.t[i]) !== 'open';
        if (o && from < 0) from = i;
        if (!o && from >= 0) {
          g.fillRect(this.X(from) - s / 2, p.top, (i - from) * s, p.h);
          from = -1;
        }
      }
    }
    if (this.o.sessions && this.data.axis.iv.kind === 'min' && s > 1) {
      g.strokeStyle = pal.edge;
      g.lineWidth = 1 / dpr;
      g.setLineDash([2, 4]);
      g.beginPath();
      for (let i = Math.max(1, a); i <= z; i++)
        if (this.data.axis.cal.dayOf(b.t[i]) !== this.data.axis.cal.dayOf(b.t[i - 1])) {
          const x = crisp(this.X(i) - s / 2, 1, dpr);
          g.moveTo(x, p.top);
          g.lineTo(x, p.top + p.h);
        }
      g.stroke();
      g.setLineDash([]);
    }
    for (const q of this.scripts)
      for (let i = a; i <= z; i++)
        if (q.bg[i] && !q.own) {
          g.fillStyle = q.bg[i]!;
          g.fillRect(this.X(i) - s / 2, p.top, s + 0.5, p.h);
        }
    const vol = this.uses.find((u) => u.id === 'vol' && !u.hidden);
    if (vol) {
      let mx = 0;
      const v = this.data.bars.v;
      for (let i = a; i <= z; i++) mx = Math.max(mx, v[i]);
      const H = p.h * 0.15,
        B = p.top + p.h,
        bw = Math.max(1 / dpr, s * 0.72);
      if (mx) {
        for (const dir of [1, 0]) {
          g.fillStyle = dir ? up : dn;
          g.globalAlpha = this.dark ? 0.26 : 0.2;
          g.beginPath();
          for (let i = a; i <= z; i += st) {
            let q = v[i];
            for (let j = i + 1; j < i + st && j <= z; j++) q = Math.max(q, v[j]);
            if ((this.data.bars.c[i] >= this.data.bars.o[i] ? 1 : 0) === dir)
              g.rect(R(this.X(i) - bw / 2), B - (q / mx) * H, R(bw) || 1 / dpr, (q / mx) * H);
          }
          g.fill();
        }
        g.globalAlpha = 1;
        const m = this.vals.get(vol.uid)?.m;
        if (m) this.stroke(g, m, a, z, st, (x) => B - (x / mx) * H, this.tone('c1', vol.colors?.m), 1);
      }
    }
    const prof = this.uses.find((u) => u.id === 'vpvr' && !u.hidden);
    if (prof) this.profile(g, p, prof);
    for (const u of this.uses) if (u.id === 'svp' && !u.hidden) this.periods(g, p, u, a, z);
    for (const u of this.uses) this.bands(g, u, p, a, z, st);
    const k = this.o.kind;
    if (k === 'col') {
      // 앞 봉의 종가보다 올랐는지로 색을 정한다
      const w = Math.max(1 / dpr, s * st * 0.7),
        y0 = p.top + p.h;
      g.globalAlpha = 0.8;
      for (const dir of [1, 0]) {
        g.fillStyle = dir ? up : dn;
        g.beginPath();
        for (let i = a; i <= z; i += st)
          if ((b.c[i] >= (b.c[i - 1] ?? b.o[i]) ? 1 : 0) === dir) {
            const y = R(Y(b.c[i]));
            g.rect(R(this.X(i) - w / 2), y, R(w) || 1 / dpr, y0 - y);
          }
        g.fill();
      }
      g.globalAlpha = 1;
    } else if (k === 'hlc') {
      const half = (v: number[], col: string) => {
        g.beginPath();
        for (let i = a; i <= z; i += st) (i === a ? g.moveTo : g.lineTo).call(g, this.X(i), Y(v[i]));
        g.strokeStyle = col;
        g.lineWidth = 1;
        g.stroke();
        for (let i = a + Math.floor((z - a) / st) * st; i >= a; i -= st) g.lineTo(this.X(i), Y(b.c[i]));
        g.closePath();
        g.globalAlpha = 0.14;
        g.fillStyle = col;
        g.fill();
        g.globalAlpha = 1;
      };
      g.lineJoin = 'round';
      half(b.h, up);
      half(b.l, dn);
      this.stroke(g, b.c, a, z, st, Y, pal.ink, 1.5);
    } else if (k === 'hl2' || k === 'ohlc4') {
      g.beginPath();
      for (let i = a; i <= z; i += st) {
        const mid = k === 'hl2' ? (b.h[i] + b.l[i]) / 2 : (b.o[i] + b.h[i] + b.l[i] + b.c[i]) / 4;
        g.lineTo(this.X(i), Y(mid));
      }
      g.strokeStyle = pal.ink;
      g.lineWidth = 1.6;
      g.stroke();
    } else if (k === 'markers' || k === 'line' || k === 'area' || k === 'base' || k === 'step') {
      const c = b.c,
        path = () => {
          g.beginPath();
          for (let i = a; i <= z; i += st) {
            if (k === 'step' && i > a) g.lineTo(this.X(i) - (s * st) / 2, Y(c[i - st]));
            if (k === 'step' && i > a) g.lineTo(this.X(i) - (s * st) / 2, Y(c[i]));
            (i === a ? g.moveTo : g.lineTo).call(g, this.X(i), Y(c[i]));
          }
        };
      if (k === 'base') {
        const y0 = Y(c[a]);
        for (const [col, t, h] of [
          [up, p.top, y0 - p.top],
          [dn, y0, p.top + p.h - y0],
        ] as const) {
          g.save();
          g.beginPath();
          g.rect(0, t, this.plotW, Math.max(0, h));
          g.clip();
          path();
          g.strokeStyle = col;
          g.lineWidth = 1.6;
          g.stroke();
          g.lineTo(this.X(z), y0);
          g.lineTo(this.X(a), y0);
          g.globalAlpha = 0.12;
          g.fillStyle = col;
          g.fill();
          g.restore();
        }
        g.strokeStyle = pal.tick;
        g.lineWidth = 1 / dpr;
        g.setLineDash([2, 3]);
        g.beginPath();
        g.moveTo(0, crisp(y0, 1, dpr));
        g.lineTo(this.plotW, crisp(y0, 1, dpr));
        g.stroke();
        g.setLineDash([]);
      } else {
        path();
        g.strokeStyle = pal.ink;
        g.lineWidth = 1.5;
        g.lineJoin = 'round';
        g.stroke();
        if (k === 'markers' && s >= 5) {
          g.fillStyle = pal.ink;
          for (let i = a; i <= z; i += st) {
            g.beginPath();
            g.arc(this.X(i), Y(c[i]), Math.min(s * 0.28, 3), 0, 2 * Math.PI);
            g.fill();
          }
        }
        if (k === 'area') {
          g.lineTo(this.X(z), p.top + p.h);
          g.lineTo(this.X(a), p.top + p.h);
          g.globalAlpha = 0.07;
          g.fillStyle = pal.ink;
          g.fill();
          g.globalAlpha = 1;
        }
      }
    } else {
      const px = 1 / dpr,
        wide = s * dpr,
        body = wide < 3 ? 1 : Math.max(1, Math.floor(wide * 0.7) - ((Math.floor(wide * 0.7) + 1) % 2)),
        wick = Math.max(1, Math.min(body, Math.round(dpr * (s > 14 ? 1.4 : 1)))),
        off = (body >> 1) * px,
        wo = (wick >> 1) * px;
      // 거래량 캔들: 봉의 폭이 거래량이다. 봉의 자리는 그대로라 그림이 어긋나지 않는다
      let most = 0;
      if (k === 'volc') for (let i = a; i <= z; i++) if (b.v[i] > most) most = b.v[i];
      for (const dir of [1, 0]) {
        const col = dir ? up : dn;
        g.fillStyle = col;
        g.beginPath();
        const hol: number[][] = [];
        for (let i = a; i <= z; i += st) {
          let o = b.o[i],
            h = b.h[i],
            l = b.l[i],
            c = b.c[i];
          if (st > 1) {
            const e = Math.min(z, i + st - 1);
            for (let j = i + 1; j <= e; j++) {
              if (b.h[j] > h) h = b.h[j];
              if (b.l[j] < l) l = b.l[j];
            }
            c = b.c[e];
          }
          if ((c >= o ? 1 : 0) !== dir) continue;
          const x = R(this.X(i)),
            yh = R(Y(h)),
            yl = R(Y(l)),
            yo = R(Y(o)),
            yc = R(Y(c)),
            t = Math.min(yo, yc),
            hb = Math.max(px, Math.abs(yo - yc));
          if (k === 'bar') {
            const e = Math.max(px, off);
            g.rect(x - wo, Math.min(yh, yl), wick * px, Math.max(px, Math.abs(yl - yh)));
            if (body > 1) {
              g.rect(x - e, yo, e, wick * px);
              g.rect(x, yc, e + px, wick * px);
            }
            continue;
          }
          if (k === 'hl') {
            g.rect(x - off, Math.min(yh, yl), body * px, Math.max(px, Math.abs(yl - yh)));
            continue;
          }
          if (k === 'volc' && most > 0 && wide >= 3) {
            const n = Math.max(1, Math.round(((wide * 0.96 - 1) / 2) * (b.v[i] / most))) * 2 + 1;
            g.rect(x - wo, Math.min(yh, yl), wick * px, Math.max(px, Math.abs(yl - yh)));
            g.rect(x - (n >> 1) * px, t, n * px, hb);
            continue;
          }
          if (k === 'hollow' && dir && body >= 5) {
            const q = Math.min(yh, yl),
              w = Math.max(yh, yl);
            g.rect(x - wo, q, wick * px, Math.max(0, t - q));
            g.rect(x - wo, t + hb, wick * px, Math.max(0, w - t - hb));
            hol.push([x - off, t, body * px, hb]);
            continue;
          }
          g.rect(x - wo, Math.min(yh, yl), wick * px, Math.max(px, Math.abs(yl - yh)));
          if (body > 1) g.rect(x - off, t, body * px, hb);
        }
        g.fill();
        if (hol.length) {
          g.beginPath();
          const lw = Math.max(1, Math.round(dpr)) * px;
          for (const [x, y, w, h] of hol) {
            g.rect(x, y, w, lw);
            g.rect(x, y + h - lw, w, lw);
            g.rect(x, y, lw, h);
            g.rect(x + w - lw, y, lw, h);
          }
          g.fill();
        }
      }
    }
    for (const u of this.uses)
      if (INDICATORS[u.id]?.pane === 'main' && u.id !== 'vol' && !u.hidden) {
        if (u.id === 'shape') this.drawShapes(g, p, u, a, z);
        else if (u.id === 'candle') this.drawMarks(g, p, u, a, z);
        else this.plotUse(g, u, p, a, z, st);
      }
    this.nameSteps(g, p);
    if (this.o.scale === 'pct')
      for (const c of this.compare) {
        const k2 = this.pctBase / this.baseOf(c.values);
        this.stroke(g, c.values, a, z, st, (v) => this.Y(p, v * k2), legible(c.color, pal.film), 1.5);
      }
    for (const q of this.scripts) if (!q.own) this.plotScript(g, q, p, a, z, st);
    if (this.o.extremes) this.extremes(g, p, a, z);
    if (this.last >= 0) {
      const c = this.data.bars.c[this.last],
        y = crisp(Y(c), 1, dpr),
        col = c >= this.data.bars.o[this.last] ? up : dn;
      g.strokeStyle = col;
      g.lineWidth = 1 / dpr;
      g.setLineDash([2, 3]);
      g.beginPath();
      g.moveTo(0, y);
      g.lineTo(this.plotW, y);
      g.stroke();
      g.setLineDash([]);
    }
  }
  /** 화면 구간 매물대: 보이는 봉의 거래량을 가격대별로 쌓는다. 봉 안에서는 저가~고가에 고르게 나눈다. */
  /** 가격대별 거래량 막대. right면 오른쪽 끝에서, 아니면 왼쪽에서 자란다 */
  private volumes(g: CanvasRenderingContext2D, p: Pane, f: Profile, x: number, W: number, right: boolean) {
    const { up, down, max, lo, step, va } = f,
      Y = (q: number) => this.Y(p, toS(q, this.scale));
    for (const [T, off, col] of [
      [up, null, this.colors[0]],
      [down, up, this.colors[1]],
    ] as const)
      for (const inn of [true, false]) {
        g.fillStyle = col;
        g.globalAlpha = inn ? 0.34 : 0.15;
        g.beginPath();
        for (let j = 0; j < up.length; j++) {
          if ((j >= va[0] && j <= va[1]) !== inn || !T[j]) continue;
          const t = Y(lo + (j + 1) * step),
            q = Y(lo + j * step),
            h = Math.max(0.5, Math.abs(q - t) - (Math.abs(q - t) > 3 ? 1 : 0)),
            o = off ? (off[j] / max) * W : 0,
            w = (T[j] / max) * W;
          g.rect(right ? x - o - w : x + o, Math.min(t, q), w, h);
        }
        g.fill();
      }
    g.globalAlpha = 1;
  }
  private profile(g: CanvasRenderingContext2D, p: Pane, u: IndicatorUse) {
    const a = Math.max(0, Math.ceil(this.I(0))),
      z = Math.min(this.last, Math.floor(this.I(this.plotW))),
      v = inputsOf(u),
      f = z > a ? volumeProfile(this.data.bars, a, z, Number(v.rows)) : null;
    if (!f) return;
    this.volumes(g, p, f, this.plotW, this.plotW * (Number(v.width) / 100), true);
    this.poc(g, p, f, 0, this.plotW);
  }
  private poc(g: CanvasRenderingContext2D, p: Pane, f: Profile, x0: number, x1: number, dash = false) {
    const y = crisp(this.Y(p, toS(f.lo + (f.poc + 0.5) * f.step, this.scale)), 1, this.dpr);
    g.strokeStyle = this.pal.warn;
    g.lineWidth = 1;
    if (dash) g.setLineDash([3, 3]);
    g.beginPath();
    g.moveTo(x0, y);
    g.lineTo(x1, y);
    g.stroke();
    g.setLineDash([]);
  }
  /** 기간별 매물대. 지난 기간은 다시 바뀌지 않으므로 한 번만 센다 */
  private spans = new Map<string, { last: number; at: number; f: Profile | null; touch: number }>();
  private spanKey = '';
  private periods(g: CanvasRenderingContext2D, p: Pane, u: IndicatorUse, a: number, z: number) {
    const v = inputsOf(u),
      { bars: b, axis, symbol } = this.data,
      kind = axis.iv.kind,
      per =
        v.per !== 'auto'
          ? String(v.per)
          : kind === 'min'
            ? axis.iv.n >= 60
              ? 'week'
              : 'day'
            : kind === 'day'
              ? 'month'
              : 'year',
      cal = axis.cal,
      key = (i: number) => {
        const d = kind === 'min' ? cal.dayOf(b.t[i]) : b.k[i];
        if (per === 'day') return d;
        if (per === 'week') return monday(d);
        const { y, m } = dateOf(d);
        return per === 'month' ? y * 12 + m : y;
      },
      rows = Number(v.rows),
      id = `${symbol}|${axis.iv.id}|${this.data.ext}|${b.t[0]}`;
    // 한 기간에 봉이 하나뿐이면 매물대가 뜻이 없다
    if (z < a || (kind !== 'min' && per === 'day') || (kind !== 'min' && kind !== 'day' && per !== 'year')) return;
    if (id !== this.spanKey) {
      this.spans.clear();
      this.spanKey = id;
    }
    let s = a;
    while (s > 0 && key(s - 1) === key(a)) s--;
    // 화면 왼쪽 밖에서 이어져 오는 선까지는 그리지 않고, 보이는 기간만 센다
    while (s <= z) {
      const k = key(s),
        c = `${per}|${rows}|${k}`;
      let hit = this.spans.get(c),
        e = hit && hit.last < this.last ? hit.last : s;
      while (e < this.last && key(e + 1) === k) e++;
      const open = e === this.last;
      if (!hit || hit.last !== e || (open && hit.at !== this.dataKey)) {
        hit = { last: e, at: this.dataKey, f: e - s >= 3 ? volumeProfile(b, s, e, rows) : null, touch: -1 };
        this.spans.set(c, hit);
      }
      if (hit.f) {
        const x0 = this.X(s) - this.space / 2,
          x1 = this.X(e) + this.space / 2;
        if (x1 - x0 > 14) {
          this.volumes(g, p, hit.f, x0, (x1 - x0) * (Number(v.width) / 100), false);
          this.poc(g, p, hit.f, x0, x1);
        }
        if (v.naked === 'on' && !open) {
          const y = hit.f.lo + (hit.f.poc + 0.5) * hit.f.step;
          if (hit.touch < 0) {
            let i = e + 1;
            while (i <= this.last && !(b.l[i] <= y && b.h[i] >= y)) i++;
            if (i <= this.last) hit.touch = i;
          }
          const to = hit.touch < 0 ? this.plotW : this.X(hit.touch);
          if (to - x1 > this.space * 2) this.poc(g, p, hit.f, x1, to, true);
        }
      }
      s = e + 1;
    }
  }
  /** 자동 차트 패턴 */
  private drawShapes(g: CanvasRenderingContext2D, p: Pane, u: IndicatorUse, a: number, z: number) {
    const L = this.shapes.get(u.uid);
    if (!L) return;
    const Y = (q: number) => this.Y(p, toS(q, this.scale)),
      now = inputsOf(u).old === 'now',
      used: [number, number, number, number][] = [];
    g.lineJoin = 'round';
    for (const s of L) {
      const end = s.end ?? this.last;
      if (end < a || s.from > z || (now && s.fate !== 'open' && s.fate !== 'run')) continue;
      const done = s.fate === 'miss',
        col = s.dir > 0 ? this.colors[0] : s.dir < 0 ? this.colors[1] : this.pal.pencil;
      g.globalAlpha = done ? 0.5 : 1;
      g.strokeStyle = g.fillStyle = col;
      g.lineWidth = 1.5;
      if (s.path) {
        g.beginPath();
        s.path.forEach(([i, q], n) => (n ? g.lineTo : g.moveTo).call(g, this.X(i), Y(q)));
        g.stroke();
        g.lineWidth = 1;
        g.setLineDash([4, 3]);
      }
      g.beginPath();
      for (const [i, q, j, w] of s.lines) {
        g.moveTo(this.X(i), Y(q));
        g.lineTo(this.X(j), Y(w));
      }
      g.stroke();
      if (!s.path) {
        const [t, d] = s.lines;
        g.globalAlpha *= 0.08;
        g.beginPath();
        g.moveTo(this.X(t[0]), Y(t[1]));
        g.lineTo(this.X(t[2]), Y(t[3]));
        g.lineTo(this.X(d[2]), Y(d[3]));
        g.lineTo(this.X(d[0]), Y(d[1]));
        g.fill();
        g.globalAlpha = done ? 0.5 : 1;
      }
      g.setLineDash([]);
      // 벗어난 자리에서 목표까지
      if (s.out !== undefined) {
        const x = this.X(s.out),
          y = Y(this.data.bars.c[s.out]),
          t = Y(s.target!);
        g.lineWidth = 1;
        g.setLineDash([2, 3]);
        g.beginPath();
        g.moveTo(x, y);
        g.lineTo(x, t);
        g.stroke();
        g.setLineDash([]);
        const w = Math.max(18, Math.min(60, (end - s.out) * this.space));
        g.beginPath();
        g.moveTo(x - 4, t);
        g.lineTo(x + w, t);
        g.stroke();
      }
      // 이름. 겹치면 쓰지 않는다
      const pts = (s.path ?? s.lines.flatMap((l) => [[l[0], l[1]] as const, [l[2], l[3]] as const])).map(([, q]) => q),
        below = s.dir > 0 || (s.dir === 0 && !!s.path && s.path[0][1] < s.path[1][1]),
        ty = below ? Y(Math.min(...pts)) + 15 : Y(Math.max(...pts)) - 7,
        text =
          s.name +
          (s.fate === 'open' ? ' 만드는 중' : s.fate === 'hit' ? ' 목표 닿음' : s.fate === 'miss' ? ' 되돌아옴' : '');
      g.font = `600 11px ${FONT}`;
      const tw = g.measureText(text).width,
        wide = (Math.min(s.out ?? s.to, z) - s.from) * this.space,
        tx = Math.max(4, Math.min(this.plotW - tw - 4, this.X((s.from + (s.out ?? s.to)) / 2) - tw / 2));
      if (wide > tw * 0.6 && !used.some(([x, y, w]) => Math.abs(y - ty) < 14 && tx < x + w + 6 && x < tx + tw + 6)) {
        used.push([tx, ty, tw, 0]);
        g.lineWidth = 3;
        g.strokeStyle = this.pal.film;
        g.strokeText(text, tx, ty);
        g.fillText(text, tx, ty);
      }
    }
    g.globalAlpha = 1;
  }
  /** 캔들 패턴: 봉 위아래의 작은 세모와, 자리가 있으면 이름 */
  private drawMarks(g: CanvasRenderingContext2D, p: Pane, u: IndicatorUse, a: number, z: number) {
    const L = this.marks.get(u.uid);
    if (!L || this.space < 2) return;
    const b = this.data.bars,
      Y = (q: number) => this.Y(p, toS(q, this.scale)),
      end = [-1e9, -1e9],
      r = Math.max(2, Math.min(4, this.space * 0.4));
    g.font = `500 10px ${FONT}`;
    for (const m of L) {
      if (m.i < a - 3 || m.i > z) continue;
      const x = this.X(m.i),
        up = m.dir > 0,
        y = up ? Y(b.l[m.i]) + 6 : Y(b.h[m.i]) - 6,
        k = up ? 1 : -1;
      g.fillStyle = m.dir ? this.colors[up ? 0 : 1] : this.pal.soft;
      g.beginPath();
      g.moveTo(x, y);
      g.lineTo(x - r, y + k * r * 1.5);
      g.lineTo(x + r, y + k * r * 1.5);
      g.fill();
      const w = g.measureText(m.name).width;
      if (this.space > 4.5 && x - w / 2 > end[up ? 1 : 0] + 5) {
        end[up ? 1 : 0] = x + w / 2;
        const ty = y + k * (r * 1.5 + (up ? 11 : 4));
        g.lineWidth = 3;
        g.strokeStyle = this.pal.film;
        g.strokeText(m.name, x - w / 2, ty);
        g.fillText(m.name, x - w / 2, ty);
      }
    }
  }
  private stroke(
    g: CanvasRenderingContext2D,
    v: ArrayLike<number>,
    a: number,
    z: number,
    st: number,
    Y: (x: number) => number,
    color: string,
    width: number,
    dash = false,
    off = 0,
  ) {
    g.strokeStyle = color;
    g.lineWidth = width;
    g.lineJoin = 'round';
    if (dash) g.setLineDash([4, 3]);
    g.beginPath();
    let on = false;
    for (let i = Math.max(0, a - off); i <= Math.min(v.length - 1, z - off + (off > 0 ? off : 0)); i += st) {
      const y = v[i];
      if (y !== y) {
        on = false;
        continue;
      }
      const x = this.X(i + off);
      if (on) g.lineTo(x, Y(y));
      else {
        g.moveTo(x, Y(y));
        on = true;
      }
    }
    g.stroke();
    g.setLineDash([]);
  }
  private bands(g: CanvasRenderingContext2D, u: IndicatorUse, p: Pane, a: number, z: number, st: number) {
    const d = INDICATORS[u.id],
      v = this.vals.get(u.uid);
    if (!d?.bands || !v || u.hidden || d.pane !== 'main') return;
    const sc = this.scale;
    for (const [x, y] of d.bands) {
      const q = d.plots.find((k) => k.id === x)!,
        off = this.shift(u, q.shift),
        A = v[x],
        B = v[y],
        up = this.tone(q.color, u.colors?.[x]);
      g.globalAlpha = 0.07;
      g.fillStyle = up;
      g.beginPath();
      let on = false;
      const back: [number, number][] = [];
      const close = () => {
        for (const [m, n] of back.reverse()) g.lineTo(m, n);
        g.closePath();
        back.length = 0;
        on = false;
      };
      for (let i = Math.max(0, a - Math.max(0, off)); i <= Math.min(A.length - 1, z); i += st) {
        if (A[i] !== A[i] || B[i] !== B[i]) {
          if (on) close();
          continue;
        }
        const X = this.X(i + off);
        (on ? g.lineTo : g.moveTo).call(g, X, this.Y(p, toS(A[i], sc)));
        back.push([X, this.Y(p, toS(B[i], sc))]);
        on = true;
      }
      if (on) close();
      g.fill();
      g.globalAlpha = 1;
    }
  }
  private shift(u: IndicatorUse, s?: string) {
    if (!s) return 0;
    const n = Number(inputsOf(u)[s.replace('-', '')]) || 0;
    return s[0] === '-' ? -n : n;
  }
  /** 기간마다 가로선을 긋는다. 이름은 겹치지 않게 모아서 나중에 적는다 */
  private steps(
    g: CanvasRenderingContext2D,
    s: Float64Array,
    a: number,
    z: number,
    Y: (x: number) => number,
    col: string,
    dash: boolean,
    name: string,
  ) {
    const half = this.space / 2;
    g.strokeStyle = col;
    g.lineWidth = 1;
    if (dash) g.setLineDash([4, 3]);
    g.beginPath();
    for (let i = a; i <= z; i++) {
      if (s[i] !== s[i]) continue;
      let j = i;
      while (j < z && s[j + 1] === s[i]) j++;
      const y = crisp(Y(s[i]), 1, this.dpr);
      g.moveTo(this.X(i) - half, y);
      g.lineTo(this.X(j) + half + (j === this.last ? 8 : 0), y);
      i = j;
    }
    g.stroke();
    g.setLineDash([]);
    if (s[z] === s[z]) this.names.push({ x: this.X(z) + half + 12, y: Y(s[z]), text: name, col });
  }
  private names: { x: number; y: number; text: string; col: string }[] = [];
  /** 가로선의 이름. 오른쪽에 자리가 있으면 선 끝에, 없으면 선 위에 적는다 */
  private nameSteps(g: CanvasRenderingContext2D, p: Pane) {
    const L = this.names.sort((m, n) => m.y - n.y);
    this.names = [];
    if (!L.length) return;
    g.font = `500 11px ${FONT}`;
    g.textBaseline = 'middle';
    g.lineJoin = 'round';
    let last = -Infinity;
    for (const t of L) {
      const w = g.measureText(t.text).width,
        out = t.x + w + 4 <= this.plotW,
        y = Math.max(t.y - (out ? 0 : 8), last + 13);
      if (t.y < p.top || t.y > p.top + p.h || y > p.top + p.h - 6) continue;
      last = y;
      const x = out ? t.x : this.plotW - w - 6;
      g.strokeStyle = this.pal.film;
      g.lineWidth = 3;
      g.strokeText(t.text, x, y);
      g.fillStyle = t.col;
      g.fillText(t.text, x, y);
    }
    g.textBaseline = 'alphabetic';
  }
  private plotUse(g: CanvasRenderingContext2D, u: IndicatorUse, p: Pane, a: number, z: number, st: number) {
    const d = INDICATORS[u.id],
      v = this.vals.get(u.uid),
      sc = this.scaleOf(p),
      [up, dn] = this.colors,
      Y = (x: number) => this.Y(p, toS(x, sc));
    if (!v) return;
    for (const q of d.plots) {
      const s = v[q.id],
        col = this.tone(q.color, u.colors?.[q.id]);
      if (q.step) {
        const tf = PERIOD[tfOf(u, this.data.axis.iv.id) ?? ''];
        this.steps(g, s, a, z, Y, col, !!q.dash, u.id === 'prev' ? `${tf} ${q.step}` : q.step);
      } else if (q.kind === 'line') this.stroke(g, s, a, z, st, Y, col, q.width ?? 1.4, q.dash, this.shift(u, q.shift));
      else if (q.kind === 'dots') {
        g.fillStyle = col;
        g.beginPath();
        const r = Math.max(1, Math.min(2.6, this.space * 0.2));
        for (let i = a; i <= z; i += st)
          if (s[i] === s[i]) {
            const x = this.X(i),
              y = Y(s[i]);
            g.moveTo(x + r, y);
            g.arc(x, y, r, 0, 7);
          }
        g.fill();
      } else {
        const y0 = Y(0),
          w = Math.max(1 / this.dpr, this.space * 0.68);
        for (const pos of [1, 0])
          for (const grow of [1, 0]) {
            g.fillStyle = pos ? up : dn;
            g.globalAlpha = grow ? 0.85 : 0.4;
            g.beginPath();
            for (let i = a; i <= z; i += st) {
              const x = s[i];
              if (x !== x || (x >= 0 ? 1 : 0) !== pos) continue;
              const e = Math.abs(x) >= Math.abs(s[i - 1] ?? 0) ? 1 : 0;
              if (e !== grow) continue;
              const y = Y(x);
              g.rect(this.X(i) - w / 2, Math.min(y, y0), w, Math.max(1 / this.dpr, Math.abs(y - y0)));
            }
            g.fill();
          }
        g.globalAlpha = 1;
      }
    }
  }
  private plotScript(g: CanvasRenderingContext2D, q: Overlay, p: Pane, a: number, z: number, st: number) {
    const sc = this.scaleOf(p),
      Y = (x: number) => this.Y(p, toS(x, sc)),
      film = this.pal.film;
    for (const h of q.hlines) {
      g.strokeStyle = legible(h.color, film);
      g.lineWidth = 1 / this.dpr;
      g.setLineDash([3, 3]);
      const y = crisp(Y(h.price), 1, this.dpr);
      g.beginPath();
      g.moveTo(0, y);
      g.lineTo(this.plotW, y);
      g.stroke();
      g.setLineDash([]);
    }
    q.plots.forEach((l, n) => {
      const col = legible(l.color || this.pal.c[n % 8], film);
      if (/hist|columns/.test(l.kind)) {
        const y0 = Y(0),
          w = Math.max(1 / this.dpr, this.space * 0.68);
        for (let i = a; i <= z; i += st) {
          const x = l.values[i];
          if (x !== x) continue;
          g.fillStyle = legible(l.colors?.[i] ?? col, film);
          const y = Y(x);
          g.fillRect(this.X(i) - w / 2, Math.min(y, y0), w, Math.max(1 / this.dpr, Math.abs(y - y0)));
        }
      } else if (/circles|cross/.test(l.kind)) {
        for (let i = a; i <= z; i += st)
          if (l.values[i] === l.values[i]) {
            g.fillStyle = legible(l.colors?.[i] ?? col, film);
            g.beginPath();
            g.arc(this.X(i), Y(l.values[i]), 2, 0, 7);
            g.fill();
          }
      } else if (l.colors && st === 1) {
        for (let i = Math.max(a, 1); i <= z; i++) {
          if (l.values[i] !== l.values[i] || l.values[i - 1] !== l.values[i - 1] || !l.colors[i]) continue;
          g.strokeStyle = legible(l.colors[i]!, film);
          g.lineWidth = l.width;
          g.beginPath();
          g.moveTo(this.X(i - 1), Y(l.values[i - 1]));
          g.lineTo(this.X(i), Y(l.values[i]));
          g.stroke();
        }
      } else this.stroke(g, l.values, a, z, st, Y, col, Math.max(1.2, l.width));
    });
    const b = this.data.bars,
      [up, dn] = this.colors;
    if (p !== this.main) return;
    g.font = `500 11px ${FONT}`;
    g.textAlign = 'center';
    const arrow = (x: number, y: number, d: number, c: string) => {
      g.fillStyle = c;
      g.beginPath();
      g.moveTo(x, y);
      g.lineTo(x - 4.5, y + 7 * d);
      g.lineTo(x + 4.5, y + 7 * d);
      g.fill();
    };
    if (this.space > 1.2)
      for (const m of q.marks)
        if (m.bar >= a && m.bar <= z) {
          const x = this.X(m.bar),
            y = m.above ? Y(b.h[m.bar]) - 8 : Y(b.l[m.bar]) + 8;
          arrow(x, y, m.above ? -1 : 1, legible(m.color, film));
          if (m.text) g.fillText(m.text, x, y + (m.above ? -14 : 17));
        }
    for (const f of q.fills ?? [])
      if (f.bar >= a && f.bar <= z) {
        const x = this.X(f.bar),
          buy = f.dir > 0,
          y = buy ? Y(b.l[f.bar]) + 7 : Y(b.h[f.bar]) - 7;
        arrow(x, y, buy ? 1 : -1, buy ? up : dn);
        g.fillRect(x - 5, Y(f.price) - 0.75, 10, 1.5);
        if (this.space > 9) g.fillText(f.id, x, y + (buy ? 17 : -13));
      }
  }
  private drawInd(g: CanvasRenderingContext2D, p: Pane) {
    const [a, z, st] = this.range();
    if (p.use) {
      const d = INDICATORS[p.use.id];
      if (d.range && d.hlines && d.hlines.length > 1) {
        const [l, h] = [d.hlines[0], d.hlines[d.hlines.length - 1]];
        g.fillStyle = this.pal.rule;
        g.fillRect(0, this.Y(p, h), this.plotW, this.Y(p, l) - this.Y(p, h));
      }
      g.strokeStyle = this.pal.tick;
      g.lineWidth = 1 / this.dpr;
      g.setLineDash([2, 3]);
      g.beginPath();
      for (const h of d.hlines ?? []) {
        const y = crisp(this.Y(p, h), 1, this.dpr);
        g.moveTo(0, y);
        g.lineTo(this.plotW, y);
      }
      g.stroke();
      g.setLineDash([]);
      this.plotUse(g, p.use, p, a, z, st);
    } else if (p.script) this.plotScript(g, p.script, p, a, z, st);
  }
  private extremes(g: CanvasRenderingContext2D, p: Pane, a0: number, z0: number) {
    const b = this.data.bars,
      a = Math.max(a0, Math.ceil(this.I(0))),
      z = Math.min(z0, Math.floor(this.I(this.plotW)));
    let h = a,
      l = a;
    for (let i = a; i <= z; i++) {
      if (b.h[i] > b.h[h]) h = i;
      if (b.l[i] < b.l[l]) l = i;
    }
    g.font = `500 11px ${FONT}`;
    g.fillStyle = this.pal.soft;
    g.textBaseline = 'middle';
    for (const [i, v, n] of [
      [h, b.h[h], '고'],
      [l, b.l[l], '저'],
    ] as const) {
      const x = this.X(i),
        y = this.Y(p, toS(v, this.scale)),
        left = x > this.plotW * 0.7;
      g.textAlign = left ? 'right' : 'left';
      g.fillRect(left ? x - 14 : x + 2, y - 0.5, 12, 1);
      g.fillText(`${n} ${this.fmt(v)}`, left ? x - 18 : x + 18, y);
    }
  }

  private drawAxes(
    g: CanvasRenderingContext2D,
    T: ({ ticks: { s: number; p: number; big: boolean; mid: boolean }[] } | null)[],
    tt: { i: number; w: number; text: string }[],
  ) {
    const { pal, dpr, plotW: w, plotH: h } = this,
      px = 1 / dpr;
    g.fillStyle = pal.rule;
    g.fillRect(w, 0, this.axisW, this.h);
    g.fillRect(0, h, this.w, AXIS_H);
    g.font = `500 11px ${FONT}`;
    g.textBaseline = 'middle';
    g.textAlign = 'left';
    const under = this.o.countdown && this.data.live && this.data.axis.iv.kind === 'min' ? 28 : 15,
      tag = this.last >= 0 ? this.Y(this.main, toS(this.data.bars.c[this.last], this.scale)) : -99;
    this.panes.forEach((p, i) => {
      if (!p.h) return;
      g.fillStyle = pal.tick;
      g.beginPath();
      for (const t of T[i]!.ticks) {
        const y = crisp(this.Y(p, t.s), 1, dpr);
        if (y >= p.top + 1 && y <= p.top + p.h - 1) g.rect(w, y - px / 2, t.big ? 12 : t.mid ? 8 : 5, px);
      }
      g.fill();
      g.fillStyle = pal.ink;
      for (const t of T[i]!.ticks) {
        if (!t.big) continue;
        const y = crisp(this.Y(p, t.s), 1, dpr);
        // 현재가 꼬리표에 반쯤 가려지는 숫자는 쓰지 않는다
        if (p === this.main && y - tag > -15 && y - tag < under) continue;
        if (t.big && this.last >= 0 && y > p.top + 7 && y < p.top + p.h - 7)
          g.fillText(this.axisText(p, t.p), w + 16, y + 0.5);
      }
    });
    const every = Math.max(1, Math.ceil(5 / this.space));
    g.fillStyle = pal.tick;
    g.beginPath();
    if (every <= 60)
      for (let i = Math.ceil(this.I(0) / every) * every; i <= this.I(w); i += every)
        g.rect(crisp(this.X(i), 1, dpr) - px / 2, h, px, 4);
    for (const t of tt) g.rect(crisp(this.X(t.i), 1, dpr) - px / 2, h, px, t.w >= 4 ? 14 : 9);
    g.fill();
    for (const t of tt) {
      const x = this.X(t.i);
      if (x > w - 24) continue;
      g.fillStyle = t.w >= 4 ? pal.ink : pal.soft;
      g.font = `${t.w === 5 ? 600 : 500} 11px ${FONT}`;
      g.fillText(t.text, x + 4, h + 15);
    }
    g.fillStyle = pal.tick;
    g.fillRect(crisp(w, 1, dpr) - px / 2, 0, px, h);
    g.fillRect(0, crisp(h, 1, dpr) - px / 2, w, px);
    for (const p of this.panes.slice(1))
      if (p.h && !p.full) {
        g.fillStyle = pal.edge;
        g.fillRect(0, p.top - 1, this.w, 1);
      }
    if (this.o.marks) {
      g.textAlign = 'center';
      g.font = `600 10px ${FONT}`;
      for (const m of this.tmarks) {
        const i = this.data.axis.indexOf(m.t),
          x = this.X(i);
        if (x < 6 || x > w - 6) continue;
        g.fillStyle = pal.rule;
        g.strokeStyle = m.kind === '분할' ? pal.warn : m.kind === '실적' ? pal.pencil : pal.tick;
        g.lineWidth = 1;
        g.beginPath();
        g.roundRect(x - 8, h - 19, 16, 15, 3);
        g.fill();
        g.stroke();
        g.fillStyle = pal.ink;
        g.fillText(m.kind[0], x, h - 11);
      }
    }
    if (this.last < 0) return;
    const b = this.data.bars,
      y = this.Y(this.main, toS(b.c[this.last], this.scale)),
      up = b.c[this.last] >= b.o[this.last];
    if (this.main.h) {
      const pc =
        this.o.scale === 'pct'
          ? this.axisText(this.main, (b.c[this.last] / this.pctBase - 1) * 100)
          : this.fmt(b.c[this.last]);
      let sub = '';
      if (this.o.countdown && this.data.live) {
        const left = barEnd(this.data.axis, this.last) - Date.now() / 1000;
        if (left > 0 && left < 864000)
          sub =
            left > 86400
              ? `${Math.floor(left / 86400)}일 ${Math.floor((left % 86400) / 3600)}시간`
              : `${left >= 3600 ? `${Math.floor(left / 3600)}:` : ''}${String(Math.floor((left % 3600) / 60)).padStart(2, '0')}:${String(Math.floor(left % 60)).padStart(2, '0')}`;
      }
      this.tag(g, y, pc, this.colors[up ? 0 : 1], sub);
    }
    if (this.o.scale === 'pct')
      for (const c of this.compare) {
        let e = this.last;
        while (e > 0 && Number.isNaN(c.values[e])) e--;
        const r = c.values[e] / this.baseOf(c.values);
        if (Number.isFinite(r))
          this.tag(
            g,
            this.Y(this.main, r * this.pctBase),
            this.axisText(this.main, (r - 1) * 100),
            legible(c.color, pal.film),
          );
      }
  }
  private tag(g: CanvasRenderingContext2D, y: number, text: string, bg: string, sub = '', pane: Pane = this.main) {
    if (y < pane.top - 12 || y > pane.top + pane.h + 12) return;
    const x = this.plotW,
      w = this.axisW,
      h = sub ? 32 : 20;
    g.fillStyle = bg;
    g.beginPath();
    g.moveTo(x + 1, y);
    g.lineTo(x + 9, y - 10);
    g.lineTo(x + w, y - 10);
    g.lineTo(x + w, y - 10 + h);
    g.lineTo(x + 9, y - 10 + h);
    g.lineTo(x + 9, y + 10);
    g.closePath();
    g.fill();
    const ink = contrast('#ffffff', bg) >= 3.4 ? '#ffffff' : '#0a0b0e';
    g.fillStyle = ink;
    g.font = `600 11px ${FONT}`;
    g.textAlign = 'left';
    g.textBaseline = 'middle';
    g.fillText(text, x + 16, y + 0.5);
    if (sub) {
      g.font = `500 11px ${FONT}`;
      g.globalAlpha = 0.85;
      g.fillText(sub, x + 16, y + 14);
      g.globalAlpha = 1;
    }
  }

  // ── 그림 ──
  geometry(d: Drawing): { prims: Prim[]; P: W[] } | null {
    const p = this.paneOf(d);
    if (!p) return null;
    const w = this.world(p),
      px = toolOf(d.type).group !== '채널' && /^(circle|rotRect|fibCircles|info|arrowUp|arrowDown)$/.test(d.type),
      key = `${this.dataKey}|${w.scale}|${px ? `${w.ux}|${w.uy}` : ''}|${this.pal.film}|${this.o.candles}`,
      hit = this.prims.get(d.id);
    if (hit && hit.d === d && hit.key === key) return hit;
    const r = { d, key, ...build(d, w) };
    this.prims.set(d.id, r);
    return r;
  }
  private shown(d: Drawing) {
    if (!d.visible || this.o.hideDrawings) return false;
    if (!d.range) return true;
    const s = this.data.axis.iv,
      n = s.n * { min: 60, day: 86400, week: 604800, month: 2592000 }[s.kind];
    return n >= d.range[0] && n <= d.range[1];
  }
  private drawDrawings() {
    const g = this.g[1];
    g.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    g.clearRect(0, 0, this.w, this.h);
    if (this.last < 0) return;
    for (const p of this.panes) {
      if (!p.h) continue;
      g.save();
      g.beginPath();
      g.rect(0, p.top, this.plotW, p.h);
      g.clip();
      g.translate(0, p.top);
      const v = this.view(p);
      for (const d0 of this.drawings) {
        const d = this.extra.get(d0.id) ?? (this.editing?.id === d0.id ? this.editing : d0);
        if (this.paneOf(d) !== p || !this.shown(d)) continue;
        const x = this.geometry(d);
        if (x) paint(g, x.prims, v, this.dpr, d.id === this.selected || d.id === this.hover || this.multi.has(d.id));
      }
      if (this.draft && this.paneOf(this.draft) === p) {
        const x = build(this.draft, this.world(p));
        paint(g, x.prims, v, this.dpr);
      }
      g.restore();
    }
  }
  hit(x: number, y: number, r = 7): string | null {
    const p = this.paneAt(y);
    if (!p || x > this.plotW) return null;
    const v = this.view(p);
    let best: string | null = null,
      m = r;
    for (let i = this.drawings.length - 1; i >= 0; i--) {
      const d = this.drawings[i];
      if (!this.shown(d) || this.paneOf(d) !== p) continue;
      const q = this.geometry(d);
      if (!q) continue;
      const n = distance(this.g[1], q.prims, v, x, y - p.top);
      if (n < m - (best ? 2 : 0)) {
        m = n;
        best = d.id;
      }
    }
    return best;
  }
  get sel(): Drawing | null {
    const d = this.drawings.find((q) => q.id === this.selected);
    return d ? (this.editing?.id === d.id ? this.editing : d) : null;
  }
  factor(d: Drawing) {
    return d.pane ? 1 : splitFactor(d.splitAt, this.data.splits);
  }
  handles(d: Drawing): Handle[] {
    const p = this.paneOf(d),
      q = p && this.geometry(d);
    if (!p || !q || this.o.lockDrawings || d.locked || d.type === 'brush' || d.type === 'marker') return [];
    const v = this.view(p),
      at = (w: W) => ({ x: v.x(w.x), y: v.y(w.y) + p.top }),
      f = this.factor(d),
      set = (d1: Drawing, i: number, n: Partial<Point>): Drawing => ({
        ...d1,
        points: d1.points.map((o, j) => (j === i ? { ...o, ...n, ...(n.t === undefined ? {} : { a: undefined }) } : o)),
      });
    if (d.type === 'rect' || d.type === 'gannBox') {
      if (!q.P[1]) return [];
      return [
        [0, 0],
        [1, 1],
        [0, 1],
        [1, 0],
      ].map(([i, j], id) => ({
        ...at({ x: q.P[i].x, y: q.P[j].y }),
        id,
        set: (n, d1) => set(set(d1, i, { t: n.t }), j, { p: n.p / f }),
      }));
    }
    if (d.type === 'long' || d.type === 'short') {
      const [a, b] = q.P,
        dir = d.type === 'long' ? 1 : -1,
        e = d.points[0].p,
        tp = (d.style.target ?? e * (1 + 0.1 * dir)) * f,
        sl = (d.style.stop ?? e * (1 - 0.05 * dir)) * f,
        S = (n: number) => toS(n, this.scaleOf(p));
      return [
        {
          ...at(a),
          id: 0,
          set: (n, d1) => {
            const k = n.p / f - d1.points[0].p;
            return {
              ...set(d1, 0, { t: n.t, p: n.p / f }),
              style: { ...d1.style, target: tp / f + k, stop: sl / f + k },
            };
          },
        },
        { ...at({ x: b.x, y: a.y }), id: 1, set: (n, d1) => set(d1, 1, { t: n.t }) },
        {
          ...at({ x: a.x, y: S(tp) }),
          id: 2,
          set: (n, d1) => ({
            ...d1,
            style: { ...d1.style, target: dir > 0 ? Math.max(n.p / f, e) : Math.min(n.p / f, e) },
          }),
        },
        {
          ...at({ x: a.x, y: S(sl) }),
          id: 3,
          set: (n, d1) => ({
            ...d1,
            style: { ...d1.style, stop: dir > 0 ? Math.min(n.p / f, e) : Math.max(n.p / f, e) },
          }),
        },
      ];
    }
    return q.P.map((w, i) => ({ ...at(w), id: i, set: (n, d1) => set(d1, i, { t: n.t, p: n.p / f }) }));
  }
  /** 화면 위치 → 저장할 점. 봉 번호는 항상 정수로 맞추고, 자석이 켜져 있으면 시·고·저·종에 붙는다. */
  pointAt(x: number, y: number, p: Pane, o: { magnet?: boolean; free?: boolean } = {}): Point & { snap: boolean } {
    const fi = this.I(x),
      i = Math.round(fi),
      sc = this.scaleOf(p);
    let price = fromS(this.S(p, y), sc),
      snap = false;
    const mode = o.magnet === undefined ? this.o.magnet : o.magnet ? 'strong' : 'off';
    if (!o.free && p === this.main && mode !== 'off' && i >= 0 && i <= this.last) {
      const b = this.data.bars;
      let m = mode === 'strong' ? Infinity : 10;
      for (const v of [b.h[i], b.l[i], b.o[i], b.c[i]]) {
        const d = Math.abs(this.Y(p, toS(v, sc)) - y);
        if (d < m) {
          m = d;
          price = v;
          snap = true;
        }
      }
    }
    if (!snap) {
      const k = 10 ** Math.min(10, this.data.digits + 2);
      price = Math.round(price * k) / k;
    }
    return {
      t: this.data.axis.timeAt(i),
      p: price,
      ...(o.free ? { f: Math.round((fi - i) * 1000) / 1000 } : {}),
      snap,
    };
  }
  newDrawing(pts: Point[], p: Pane): Drawing {
    const t = this.tool!,
      d = toolOf(t);
    return {
      id: `d_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`,
      symbol: this.data.symbol,
      type: t,
      points: pts.map(({ t, p, f }) => ({ t, p, ...(f === undefined ? {} : { f }) })),
      style: { ...DEFAULT_STYLE, ...d.style, ...this.toolStyle.style } as Style,
      levels: this.toolStyle.levels ?? d.levels?.map((l) => ({ ...l })),
      text: d.text,
      z: this.drawings.reduce((m, x) => Math.max(m, x.z), 0) + 1,
      visible: true,
      locked: false,
      splitAt: splitNow(this.data.splits),
      createdAt: Math.floor(Date.now() / 1000),
      pane: p === this.main ? undefined : p.use?.id,
    };
  }

  // ── 맨 위 층: 십자선, 손잡이, 알림선, 확대경 ──
  private drawOver() {
    const g = this.g[2],
      { pal, dpr } = this;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, this.w, this.h);
    const main = this.main;
    if (main.h)
      for (const a of this.alerts) {
        const y = this.Y(main, toS(a.price, this.scale));
        if (y < main.top || y > main.top + main.h) continue;
        const hot = this.alertHot === a.id,
          Y = crisp(y, 1, dpr);
        g.strokeStyle = pal.warn;
        g.lineWidth = hot ? 1.5 : 1;
        g.setLineDash([1, 3]);
        g.beginPath();
        g.moveTo(0, Y);
        g.lineTo(this.plotW, Y);
        g.stroke();
        g.setLineDash([]);
        g.fillStyle = pal.warn;
        const x = this.plotW - 14;
        g.save();
        g.translate(x, y);
        g.beginPath();
        g.moveTo(-5, 4);
        g.lineTo(-4, 2);
        g.lineTo(-4, -1);
        g.arc(0, -1, 4, Math.PI, 0);
        g.lineTo(4, 2);
        g.lineTo(5, 4);
        g.closePath();
        g.fill();
        g.beginPath();
        g.arc(0, 5.4, 1.4, 0, 7);
        g.fill();
        g.restore();
        if (hot && a.label) {
          g.font = `500 11px ${FONT}`;
          g.textAlign = 'right';
          g.textBaseline = 'middle';
          g.fillText(a.label, x - 12, y - 9);
        }
      }
    if (this.box) {
      const { x0, y0, x1, y1 } = this.box;
      g.strokeStyle = pal.pencil;
      g.lineWidth = 1;
      g.globalAlpha = 0.1;
      g.fillStyle = pal.pencil;
      g.fillRect(x0, y0, x1 - x0, y1 - y0);
      g.globalAlpha = 1;
      g.strokeRect(x0, y0, x1 - x0, y1 - y0);
    }
    for (const id of this.multi) {
      const d = this.extra.get(id) ?? (this.editing?.id === id ? this.editing : this.drawings.find((q) => q.id === id)),
        p = d && this.paneOf(d),
        q = p?.h ? this.geometry(d!) : null;
      if (!q || !p) continue;
      const v = this.view(p);
      g.fillStyle = pal.pencil;
      for (const w of q.P.slice(0, 12)) {
        const x = v.x(w.x),
          y = v.y(w.y) + p.top;
        if (x > 0 && x < this.plotW && y > p.top && y < p.top + p.h) g.fillRect(x - 3, y - 3, 6, 6);
      }
    }
    const sel = this.multi.size ? null : this.sel;
    if (sel && this.shown(sel)) {
      const p = this.paneOf(sel);
      if (p?.h) {
        g.save();
        g.beginPath();
        g.rect(0, p.top, this.plotW, p.h);
        g.clip();
        const r = this.touch ? 7 : 4.5;
        for (const h of this.handles(sel)) {
          g.beginPath();
          g.arc(h.x, h.y, r, 0, 7);
          g.fillStyle = pal.film;
          g.fill();
          g.lineWidth = 2;
          g.strokeStyle = pal.pencil;
          g.stroke();
        }
        g.restore();
        if (!sel.pane)
          for (const pt of sel.points.slice(0, 5)) {
            const y = this.Y(p, toS(pt.p * this.factor(sel), this.scale));
            if (y > p.top && y < p.top + p.h) {
              g.globalAlpha = 0.9;
              this.tag(g, y, this.fmt(pt.p * this.factor(sel)), pal.pencil, '', p);
              g.globalAlpha = 1;
            }
          }
      }
    }
    if (this.draft && this.draft.type !== 'brush' && this.draft.type !== 'marker') {
      const p = this.paneOf(this.draft)!,
        v = this.view(p),
        P = build(this.draft, this.world(p)).P;
      P.forEach((w) => {
        g.beginPath();
        g.arc(v.x(w.x), v.y(w.y) + p.top, 4, 0, 7);
        g.fillStyle = pal.film;
        g.fill();
        g.lineWidth = 1.8;
        g.strokeStyle = pal.pencil;
        g.stroke();
      });
    }
    if (this.ruler) {
      const p = this.panes.find((q) => q.id === this.ruler!.pane) ?? main,
        v = this.view(p);
      g.save();
      g.beginPath();
      g.rect(0, p.top, this.plotW, p.h);
      g.clip();
      g.translate(0, p.top);
      paint(
        g,
        build(
          {
            id: '',
            symbol: '',
            type: 'measure',
            points: [this.ruler.a, this.ruler.b],
            style: DEFAULT_STYLE,
            z: 0,
            visible: true,
            locked: false,
            splitAt: 1e12,
            createdAt: 0,
          },
          this.world(p),
        ).prims,
        v,
        dpr,
      );
      g.restore();
    }
    const c = this.cross;
    if (this.synced !== null && !c) {
      const x = crisp(this.X(this.data.axis.indexOf(this.synced)), 1, dpr);
      if (x > 0 && x < this.plotW) {
        g.strokeStyle = pal.tick;
        g.lineWidth = 1 / dpr;
        g.setLineDash([4, 4]);
        g.beginPath();
        g.moveTo(x, 0);
        g.lineTo(x, this.plotH);
        g.stroke();
        g.setLineDash([]);
      }
    }
    if (!c) return;
    const x = crisp(c.x, 1, dpr),
      y = crisp(c.y, 1, dpr);
    g.strokeStyle = this.tool ? pal.pencil : pal.soft;
    g.lineWidth = 1 / dpr;
    g.setLineDash(this.tool ? [] : [4, 4]);
    g.beginPath();
    g.moveTo(x, 0);
    g.lineTo(x, this.plotH);
    if (c.pane) {
      g.moveTo(0, y);
      g.lineTo(this.plotW, y);
    }
    g.stroke();
    g.setLineDash([]);
    if (this.replayPick) {
      g.fillStyle = pal.shade;
      g.fillRect(x, 0, this.plotW - x, this.plotH);
    }
    if (c.pane === main && !this.touch && !this.tool && !this.replayPick) {
      const X = this.plotW - 13,
        h = this.plusHot;
      g.fillStyle = h ? pal.pencil : pal.tag;
      g.beginPath();
      g.roundRect(X - 10, c.y - 10, 20, 20, 3);
      g.fill();
      g.strokeStyle = h ? pal.onPencil : pal.onTag;
      g.lineWidth = 1.5;
      g.beginPath();
      g.moveTo(X - 4.5, c.y);
      g.lineTo(X + 4.5, c.y);
      g.moveTo(X, c.y - 4.5);
      g.lineTo(X, c.y + 4.5);
      g.stroke();
    }
    if (c.pane)
      this.tag(
        g,
        c.y,
        c.pane === main && this.o.scale === 'pct'
          ? this.axisText(main, (c.price / this.pctBase - 1) * 100)
          : this.fmt(c.price, c.pane),
        pal.tag,
        '',
        c.pane,
      );
    const s = fullTime(this.data.axis, c.i, this.clock);
    g.font = `600 11px ${FONT}`;
    const w = g.measureText(s).width + 16,
      X = Math.max(0, Math.min(this.plotW - w, c.x - w / 2));
    g.fillStyle = pal.tag;
    g.beginPath();
    g.moveTo(c.x, this.plotH);
    g.lineTo(c.x - 5, this.plotH + 5);
    g.lineTo(c.x + 5, this.plotH + 5);
    g.fill();
    g.fillRect(X, this.plotH + 5, w, 20);
    g.fillStyle = pal.onTag;
    g.textAlign = 'left';
    g.textBaseline = 'middle';
    g.fillText(s, X + 8, this.plotH + 15.5);
    if (this.touch && (this.tool || this.editing) && c.pane) this.loupe(g, c);
  }
  /** 확대경: 손가락에 가려진 자리를 3배로 키워 반대쪽 위에 보여 준다 */
  private loupe(g: CanvasRenderingContext2D, c: Cross) {
    const R = 58,
      Z = 3,
      d = this.dpr,
      left = c.x > this.plotW / 2,
      ox = left ? R + 12 : this.plotW - R - 12,
      oy = R + 44;
    g.save();
    g.beginPath();
    g.arc(ox, oy, R, 0, 7);
    g.fillStyle = this.pal.film;
    g.fill();
    g.clip();
    const q = R / Z;
    for (const l of [0, 1])
      g.drawImage(this.layers[l], (c.x - q) * d, (c.y - q) * d, 2 * q * d, 2 * q * d, ox - R, oy - R, 2 * R, 2 * R);
    g.strokeStyle = this.pal.pencil;
    g.lineWidth = 1;
    g.beginPath();
    g.moveTo(ox - R, oy);
    g.lineTo(ox - 7, oy);
    g.moveTo(ox + 7, oy);
    g.lineTo(ox + R, oy);
    g.moveTo(ox, oy - R);
    g.lineTo(ox, oy - 7);
    g.moveTo(ox, oy + 7);
    g.lineTo(ox, oy + R);
    g.stroke();
    g.restore();
    g.beginPath();
    g.arc(ox, oy, R, 0, 7);
    g.lineWidth = 2;
    g.strokeStyle = this.pal.ink;
    g.stroke();
    g.font = `600 12px ${FONT}`;
    const t = this.fmt(c.price, c.pane!),
      w = g.measureText(t).width + 14;
    g.fillStyle = this.pal.tag;
    g.fillRect(ox - w / 2, oy + R - 10, w, 20);
    g.fillStyle = this.pal.onTag;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(t, ox, oy + R + 0.5);
  }
  setCross(x: number | null, y = 0, snap = false) {
    if (x === null || this.last < 0) {
      if (this.cross) {
        this.cross = null;
        this.ev.cross(null);
        this.mark(OVER);
      }
      return;
    }
    const p = this.paneAt(y),
      i = Math.round(this.I(Math.min(x, this.plotW)));
    let price = p ? this.priceAt(p, y) : 0,
      Y = y;
    if (p && snap) {
      const q = this.pointAt(x, y, p);
      if (q.snap) {
        price = q.p;
        Y = this.Y(p, toS(price, this.scaleOf(p)));
      }
    }
    this.cross = { i, x: this.X(i), y: Y, pane: p, price };
    this.ev.cross(this.cross);
    this.mark(OVER);
  }
  /** 선택한 그림을 방향키로 봉 단위, 최소 가격 단위로 옮긴다 */
  nudge(di: number, dp: number) {
    const b = this.sel;
    if (!b || b.locked) return;
    const p = this.paneOf(b) ?? this.main,
      sc = this.scaleOf(p),
      ax = this.data.axis,
      dy = dp * ((p.hi - p.lo) / p.h),
      k = 10 ** Math.min(10, this.data.digits + 4),
      f = this.factor(b),
      mv = (v: number) => Math.round((fromS(toS(v * f, sc) + dy, sc) / f) * k) / k;
    this.ev.commit(
      {
        ...b,
        points: b.points.map((q) => ({ ...shiftPoint(ax, q, di), p: dp ? mv(q.p) : q.p })),
        style: {
          ...b.style,
          ...(dp && b.style.target != null ? { target: mv(b.style.target) } : {}),
          ...(dp && b.style.stop != null ? { stop: mv(b.style.stop) } : {}),
        },
      },
      b,
    );
  }
  async image(title: string): Promise<Blob> {
    this.flush();
    const c = document.createElement('canvas'),
      H = 34;
    c.width = this.layers[0].width;
    c.height = this.layers[0].height + H * this.dpr;
    const g = c.getContext('2d')!;
    g.fillStyle = this.pal.desk;
    g.fillRect(0, 0, c.width, c.height);
    g.scale(this.dpr, this.dpr);
    g.fillStyle = this.pal.ink;
    g.font = `600 14px ${FONT}`;
    g.textBaseline = 'middle';
    g.fillText(title, 12, H / 2 + 1);
    g.setTransform(1, 0, 0, 1, 0, H * this.dpr);
    g.drawImage(this.layers[0], 0, 0);
    g.drawImage(this.layers[1], 0, 0);
    return new Promise((ok, no) => c.toBlob((b) => (b ? ok(b) : no(new Error('그림을 만들지 못했습니다')))));
  }
}
