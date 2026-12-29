import {
  DEFAULT_STYLE,
  toolOf,
  alpha,
  rgba,
  type Drawing,
  type Level,
  type Point,
  type Split,
  type Style,
  type ToolType,
} from './drawing.ts';
import { calendars } from './calendar.ts';
import { intervalSeconds, parseInterval, keyOf, type Bars } from './bars.ts';
import { TimeAxis } from './timeaxis.ts';
import { calOf, canonical, isCrypto } from './symbols.ts';
import { MAX_OFFSET, RULE, scaleOf, type Placed, type PlaceItem, type Seen, type Wait } from './tvplace.ts';

/**
 * TradingView에서 복사한 그림(text/html) 해석기.
 * 붙여넣은 내용은 믿을 수 없는 외부 자료다. HTML로 해석하지 않고 문자열에서 속성값만 꺼내며, 쓰는 값은 하나씩 검사한다.
 */
const MAX_BYTES = 8e6,
  MAX_ITEMS = 5000;
const ENT: Record<string, string> = { quot: '"', amp: '&', lt: '<', gt: '>', apos: "'", nbsp: ' ' };
const decode = (s: string) =>
  s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e: string) => {
    if (e[0] !== '#') return ENT[e.toLowerCase()] ?? m;
    const n = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
    return n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : '';
  });

/** TradingView 종류 이름 → 우리 도구. VERIFIED에 있는 것만 실제 복사 자료로 확인했고 나머지는 추정이다. */
const TYPES: Record<string, ToolType> = {
  LineToolFibChannel: 'fibChannel',
  LineToolTrendLine: 'trend',
  LineToolRay: 'ray',
  LineToolExtended: 'extended',
  LineToolInfoLine: 'info',
  LineToolArrow: 'arrow',
  LineToolHorzLine: 'hline',
  LineToolHorzRay: 'hray',
  LineToolVertLine: 'vline',
  LineToolCrossLine: 'cross',
  LineToolParallelChannel: 'channel',
  LineToolRegressionTrend: 'regression',
  LineToolFlatBottom: 'flat',
  LineToolFibRetracement: 'fibRetr',
  LineToolTrendBasedFibExtension: 'fibExt',
  LineToolFibTimeZone: 'fibTime',
  LineToolFibSpeedResistanceFan: 'fibFan',
  LineToolFibCircles: 'fibCircles',
  LineToolPitchfork: 'pitchfork',
  LineToolSchiffPitchfork: 'mschiff',
  LineToolSchiffPitchfork2: 'schiff',
  LineToolGannFan: 'gannFan',
  LineToolGannSquare: 'gannBox',
  LineToolRectangle: 'rect',
  LineToolRotatedRectangle: 'rotRect',
  LineToolEllipse: 'ellipse',
  LineToolCircle: 'circle',
  LineToolTriangle: 'triangle',
  LineToolPolyline: 'path',
  LineToolPath: 'path',
  LineToolBrush: 'brush',
  LineToolHighlighter: 'marker',
  LineToolText: 'text',
  LineToolNote: 'text',
  LineToolCallout: 'note',
  LineToolPriceLabel: 'priceLabel',
  LineToolArrowMarkUp: 'arrowUp',
  LineToolArrowMarkDown: 'arrowDown',
  LineToolRiskRewardLong: 'long',
  LineToolRiskRewardShort: 'short',
  LineToolPriceRange: 'priceRange',
  LineToolDateRange: 'dateRange',
  LineToolDateAndPriceRange: 'measure',
  LineToolVbPAnchored: 'vprofile',
  LineToolFixedRangeVolumeProfile: 'vprofile',
  LineToolAnchoredVWAP: 'avwap',
  LineTool5PointsPattern: 'xabcd',
  LineToolABCD: 'abcd',
  LineToolHeadAndShoulders: 'hs',
  LineToolElliottImpulse: 'elliott5',
  LineToolElliottCorrection: 'elliott3',
};
const VERIFIED = new Set(['LineToolFibChannel', 'LineToolTrendLine']);

export interface ImportItem {
  drawing?: Drawing;
  tvType: string;
  id: string;
  problem?: string;
  warnings: string[];
}
export interface ClipResult {
  items: ImportItem[];
  found: boolean;
  /** 복사한 묶음 그대로. 지원하지 않는 그림까지 통째로 보관해 두면 나중에 다시 해석할 수 있다 */
  clips: ClipDoc[];
  /** 복사할 때 TradingView 화면의 세로 눈금 (종목별, 알 수 있을 때만) */
  scale: Record<string, 'lin' | 'log'>;
}
export interface ClipDoc {
  id: string;
  sources: unknown[];
}

const isObj = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x);
const num = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x);
const str = (x: unknown, max = 2000) => (typeof x === 'string' ? x.slice(0, max) : undefined);
const COLOR = /^(#[0-9a-f]{3,8}|rgba?\(\s*[\d.]+\s*,\s*[\d.]+\s*,\s*[\d.]+\s*(,\s*[\d.]+\s*)?\))$/i;
const color = (x: unknown) => (typeof x === 'string' && COLOR.test(x.trim()) ? x.trim() : undefined);

/** 같은 그림인지 판별하는 지문 (종류·종목·점·모양) */
export function fingerprint(v: unknown): string {
  const s = JSON.stringify(v, (_, x) =>
    isObj(x) ? Object.fromEntries(Object.entries(x).sort(([a], [b]) => (a < b ? -1 : 1))) : x,
  );
  let a = 0x811c9dc5,
    b = 0x9e3779b9;
  for (let i = 0; i < s.length; i++) {
    a = Math.imul(a ^ s.charCodeAt(i), 0x01000193);
    b = Math.imul(b ^ s.charCodeAt(i), 0x85ebca6b) ^ (b >>> 13);
  }
  return (a >>> 0).toString(16).padStart(8, '0') + (b >>> 0).toString(16).padStart(8, '0');
}

export function readClips(html: string): unknown[] {
  if (html.length > MAX_BYTES) throw new Error('붙여넣은 내용이 너무 큽니다 (8MB 초과). 그림을 나눠서 복사해 주세요.');
  const out: unknown[] = [];
  for (const m of html.matchAll(/data-tradingview-clip\s*=\s*(?:"([^"]*)"|'([^']*)')/gi))
    out.push(JSON.parse(decode(m[1] ?? m[2])));
  return out;
}

export function parseClip(html: string, now = Date.now() / 1000): ClipResult {
  let clips: unknown[];
  try {
    clips = readClips(html);
  } catch (e) {
    if (e instanceof SyntaxError)
      throw new Error('TradingView 그림 자료가 중간에 잘렸거나 손상됐습니다. TradingView에서 다시 복사해 주세요.');
    throw e;
  }
  const items: ImportItem[] = [],
    kept = new Map<string, ClipDoc>(),
    ys = new Map<string, { p: number; y: number }[]>();
  for (const clip of clips) {
    const list = isObj(clip) && Array.isArray(clip.sources) ? clip.sources : [];
    for (const part of pack(list)) {
      const id = `clip_${fingerprint(part)}`;
      kept.set(id, { id, sources: part });
      for (const s of part) {
        if (items.length >= MAX_ITEMS)
          throw new Error(`한 번에 ${MAX_ITEMS}개까지 가져올 수 있습니다. 나눠서 복사해 주세요.`);
        const it = convert(s, now, id);
        items.push(it);
        const d = it.drawing,
          g = d && geometry(s);
        if (d && g) {
          const a = ys.get(d.symbol) ?? [];
          g.forEach((q, i) => d.points[i] && a.push({ p: d.points[i].p, y: q.y }));
          ys.set(d.symbol, a);
        }
      }
    }
  }
  const scale: ClipResult['scale'] = {};
  for (const [s, a] of ys) {
    const k = scaleOf(a);
    if (k) scale[s] = k;
  }
  return { items, found: clips.length > 0, clips: [...kept.values()], scale };
}
/** 저장소가 한 번에 받는 크기를 넘지 않게 묶음을 나눈다 */
function pack(list: unknown[]): unknown[][] {
  const out: unknown[][] = [];
  let size = Infinity;
  for (const s of list) {
    const n = JSON.stringify(s)?.length ?? 0;
    if (size + n > 1_000_000) {
      out.push([]);
      size = 0;
    }
    out.at(-1)!.push(s);
    size += n;
  }
  return out;
}
const sourceOf = (item: unknown): Record<string, unknown> => (isObj(item) && isObj(item.source) ? item.source : {});
/** 복사 당시 화면에서 점들이 있던 자리 (가로·세로 0~1). 점마다 하나씩 온전할 때만 쓴다 */
function geometry(item: unknown): { x: number; y: number }[] | null {
  const g = isObj(item) ? item.geometry : null,
    p = sourceOf(item).points;
  if (!Array.isArray(g) || !Array.isArray(p) || g.length !== p.length) return null;
  return g.every((q) => isObj(q) && num(q.x) && num(q.y)) ? g : null;
}
const rawPoints = (src: Record<string, unknown>) =>
  (Array.isArray(src.points) ? src.points : []).filter(
    (p): p is Record<string, unknown> & { time_t: number } => isObj(p) && num(p.time_t),
  );
const offsetOf = (p: Record<string, unknown>) => (num(p.offset) ? Math.round(p.offset) : 0);
const intervalOf = (p: Record<string, unknown>, st: unknown) =>
  str(p.interval, 10) ?? (isObj(st) ? str(st.interval, 10) : undefined) ?? '?';
const normal = (iv: string) => {
  try {
    return parseInterval(iv).id;
  } catch {
    return iv;
  }
};

/** 자리를 다시 찾아야 하는 그림이면 그 재료를, 아니면(offset이 모두 0) null을 준다 */
export function placeItem(d: Drawing): PlaceItem | null {
  if (d.origin?.src !== 'tv') return null;
  const raw = d.origin.raw,
    src = isObj(raw) && isObj(raw.source) ? raw.source : isObj(raw) ? raw : {},
    P = rawPoints(src).slice(0, d.points.length);
  if (P.length !== d.points.length || P.every((p) => !offsetOf(p))) return null;
  const g = geometry(raw);
  return {
    id: d.id,
    points: P.map((p) => ({ t: p.time_t, n: offsetOf(p), iv: normal(intervalOf(p, src.state)) })),
    ...(g ? { x: g.slice(0, P.length).map((q) => q.x) } : {}),
  };
}
/** 한 묶음에서 자리가 확실한 점들. 음수 offset을 검산하는 자가 된다 */
export function seenIn(sources: unknown[], symbol: string): Seen[] {
  const out: Seen[] = [];
  for (const s of sources) {
    const src = sourceOf(s),
      g = geometry(s),
      st = isObj(src.state) ? src.state : {};
    if (!g || canonical(str(st.symbol, 400) ?? '') !== symbol) continue;
    (src.points as unknown[]).forEach((p, i) => {
      if (isObj(p) && num(p.time_t) && !offsetOf(p)) out.push({ t: p.time_t, x: g[i].x });
    });
  }
  return out;
}
/** 규칙 1(예전 해석)이 내놓던 점의 시각. 이미 저장된 그림을 사용자가 옮겼는지 가려내는 데만 쓴다 */
function ruleOne(item: PlaceItem, symbol: string): number[] {
  const cal = calendars[calOf(symbol)];
  return item.points.map((p) => {
    if (!p.n) return p.t;
    try {
      const iv = parseInterval(p.iv);
      return new TimeAxis([keyOf(p.t, iv, cal, false)], [p.t], iv, cal, false).timeAt(p.n);
    } catch {
      return NaN;
    }
  });
}
/** 가져온 뒤 Fibo에서 점을 옮겼는가 */
export function isMoved(d: Drawing, item = placeItem(d)): boolean {
  const at = d.origin?.at ?? (item ? ruleOne(item, d.symbol) : null);
  return !!at && d.points.some((p, i) => Math.abs(p.t - at[i]) > 1);
}
/** 지금 규칙으로 자리를 (다시) 찾아야 하는 그림인가 */
export const isDue = (d: Drawing) =>
  d.origin?.src === 'tv' && (d.wait?.k === 'check' || d.origin.rule !== RULE) && !!placeItem(d);
/** 찾은 자리를 그림에 적는다. 사용자가 고친 모양은 건드리지 않고, 사용자가 옮긴 점은 그대로 둔다 */
export function applyPlaced(d: Drawing, r: Placed): Drawing {
  const item = placeItem(d);
  if (!item || !d.origin) return d;
  const { how: _h, bars: _b, cal: _c, view: _v, lack: _l, sure: _s, ...keep } = d.origin,
    { wait: _w, ...body } = d;
  // 쉬는 날이 없는 시장에서는 우리 봉과 거래소의 봉이 같으므로, 같은 간격의 차트에서 봉 수를 그대로 쓴다.
  // 주식은 공급원이 봉을 빠뜨리는 일이 있어 시각을 기준으로 놓는다.
  const exact = isCrypto(d.symbol);
  if (isMoved(d, item)) return { ...body, origin: { ...keep, at: keep.at ?? ruleOne(item, d.symbol), rule: RULE } };
  return {
    ...body,
    points: d.points.map(({ a: _a, ...p }, i) => {
      const q = item.points[i];
      return { ...p, t: r.t[i], ...(q.n && !r.wait && exact ? { a: { ...q, ...(r.ext ? { ext: true } : {}) } } : {}) };
    }),
    origin: {
      ...keep,
      rule: RULE,
      at: r.t,
      how: r.how,
      ...(r.bars ? { bars: r.bars, cal: r.cal } : {}),
      ...(r.view ? { view: r.view } : {}),
      ...(r.lack ? { lack: r.lack } : {}),
      ...(r.sure ? { sure: r.sure } : {}),
    },
    ...(r.wait ? { wait: r.wait } : {}),
  };
}

function convert(item: unknown, now: number, clip: string): ImportItem {
  const src = sourceOf(item),
    kind = isObj(item) ? str(item.type) : undefined,
    tvType = str(src.type, 80) ?? '알 수 없음',
    id = str(src.id, 80) ?? '',
    warnings: string[] = [];
  const fail = (problem: string): ImportItem => ({ tvType, id, problem, warnings });
  if (kind !== undefined && kind !== 'drawing') return fail('그림이 아닌 항목입니다 (지표 등)');
  const type = Object.hasOwn(TYPES, tvType) ? TYPES[tvType] : undefined;
  if (!type) return fail('아직 지원하지 않는 그림 종류입니다');
  const st = isObj(src.state) ? src.state : {};
  const tvSym = str(st.symbol, 400) ?? '',
    symbol = canonical(tvSym);
  if (!symbol) return fail('종목 정보를 읽을 수 없습니다');
  if (!id) return fail('그림 번호가 없습니다');
  if (!Array.isArray(src.points) || !src.points.length || src.points.length > 20000) return fail('점 정보가 없습니다');

  const points: Point[] = [];
  let wait: Wait | undefined;
  for (const p of src.points) {
    if (!isObj(p) || !num(p.time_t) || !num(p.price) || p.time_t < -2e9 || p.time_t > 1e10)
      return fail('점의 시각이나 가격이 잘못됐습니다');
    if (Math.abs(offsetOf(p)) > MAX_OFFSET) return fail('점의 위치가 잘못됐습니다');
    // 봉을 세려면 시세가 필요하다. 여기서는 자리를 비워 두고 applyPlaced가 채운다.
    if (offsetOf(p)) wait = { k: 'check', iv: intervalOf(p, st) };
    points.push({ t: p.time_t, p: p.price });
  }
  const def = toolOf(type);
  if (def.n > 0 && points.length < def.n) return fail(`점이 ${def.n}개 필요한데 ${points.length}개뿐입니다`);
  if (def.n > 0) points.length = def.n;

  const ls = isObj(st.levelsStyle) ? st.levelsStyle : {};
  const style: Style = { ...DEFAULT_STYLE, ...def.style };
  const n = (v: unknown, a: number, b: number) => (num(v) ? Math.min(b, Math.max(a, v)) : undefined);
  const set = <K extends keyof Style>(k: K, v: Style[K] | undefined) => {
    if (v !== undefined) style[k] = v;
  };
  set('color', color(st.linecolor) ?? color(st.linesColor) ?? color(st.color));
  set('width', n(ls.linewidth, 1, 40) ?? n(st.linewidth, 1, 40));
  const dash = num(ls.linestyle) ? ls.linestyle : st.linestyle;
  if (num(dash)) style.dash = dash === 1 ? 1 : dash >= 2 ? 2 : 0;
  const bool = (v: unknown) => (typeof v === 'boolean' ? v : undefined);
  set('extL', bool(st.extendLeft));
  set('extR', bool(st.extendRight));
  if (num(st.leftEnd)) style.arrowL = st.leftEnd === 1;
  if (num(st.rightEnd)) style.arrowR = st.rightEnd === 1;
  set('showLevels', bool(st.showCoeffs));
  set('showPrices', bool(st.showPrices));
  set('percent', bool(st.coeffsAsPercents));
  set('reverse', bool(st.reverse));
  if (st.horzLabelsAlign === 'right') style.labelRight = true;
  set('fillOn', bool(st.fillBackground));
  if (def.levels && num(st.transparency)) style.fillA = (100 - Math.min(100, Math.max(0, st.transparency))) / 100;
  const bg = color(st.backgroundColor);
  if (bg) style.fill = num(st.transparency) ? alpha(bg, 1 - Math.min(100, Math.max(0, st.transparency)) / 100) : bg;
  set('textColor', color(st.textcolor) ?? color(st.textColor));
  set('fontSize', n(st.fontsize, 6, 96) ?? n(st.fontSize, 6, 96) ?? n(st.labelFontSize, 6, 96));
  set('bold', bool(st.bold));
  set('italic', bool(st.italic));
  if (type === 'long' || type === 'short') {
    const dir = type === 'long' ? 1 : -1;
    if (num(st.profitLevel)) style.target = points[0].p + dir * st.profitLevel * 0.01;
    if (num(st.stopLevel)) style.stop = points[0].p - dir * st.stopLevel * 0.01;
  }
  const levels: Level[] = [];
  for (let i = 1; i <= 60; i++) {
    const l = st[`level${i}`];
    if (Array.isArray(l) && num(l[0])) levels.push({ v: l[0], color: color(l[1]) ?? style.color, on: l[2] !== false });
  }
  if (levels.length && def.levels) {
    const first = levels.find((l) => l.on);
    if (first && !color(st.linecolor)) style.color = `rgba(${rgba(first.color).join(', ')})`;
  }
  const verified = VERIFIED.has(tvType);
  if (!verified) warnings.push('이 종류는 실제 TradingView 자료로 확인하기 전입니다. 모양을 한번 확인해 주세요.');
  const text = str(st.text) ?? str(st.title);
  const hash = fingerprint({ tvType, symbol, points: src.points, st: { ...st, adjustedToSplitTime: undefined } });
  return {
    tvType,
    id,
    warnings,
    drawing: {
      id: `tv_${symbol}_${id}`.replace(/[^\w:.\-]/g, '_'),
      symbol,
      type,
      points,
      style,
      levels: levels.length && def.levels ? levels : def.levels?.map((l) => ({ ...l })),
      text: text || undefined,
      name: str(st.title, 200) || undefined,
      z: num(src.zorder) ? src.zorder : 0,
      visible: st.visible !== false,
      locked: st.frozen === true,
      splitAt: num(st.adjustedToSplitTime) ? st.adjustedToSplitTime : now,
      createdAt: Math.floor(now),
      origin: { src: 'tv', id, symbol: tvSym, hash, verified, raw: item, clip, rule: RULE, at: points.map((p) => p.t) },
      ...(wait ? { wait } : {}),
    },
  };
}

/**
 * 분할 기준 확인. 복사한 그림에는 언제의 분할까지 반영한 가격인지가 적혀 있지만(adjustedToSplitTime), 없거나 가격과 맞지 않을 수 있다.
 * 점들이 실제 봉에 닿는지로 가린다. 적힌 기준으로는 모두 크게 벗어나고 다른 기준으로는 모두 닿을 때만 바꾼다.
 */
export function checkSplit(d: Drawing, splits: Split[], daily: Bars): Drawing {
  if (d.origin?.src !== 'tv' || d.wait || !splits.length || d.points.length < 2 || !daily.t.length) return d;
  const src = sourceOf(d.origin.raw),
    P = rawPoints(src);
  if (d.points.some((p, i) => P[i]?.price !== p.p)) return d; // 여기서 가격을 고친 그림
  const S = [...splits].sort((a, b) => a.t - b.t),
    ranges = d.points.map((p, i) => {
      let len = 86400;
      try {
        const iv = parseInterval(intervalOf(P[i], src.state));
        len = iv.kind === 'min' ? 86400 : intervalSeconds(iv);
      } catch {
        /* 모르는 간격이면 그날의 봉과 견준다 */
      }
      // 주봉·월봉에서 찍은 점은 그 기간 안 어느 날의 고가·저가일 수 있다
      let a = daily.t.findLastIndex((t) => t <= p.t + 43200),
        h = -Infinity,
        l = Infinity;
      if (a < 0 || p.t > daily.t.at(-1)! + 86400) return null;
      for (; a < daily.t.length && daily.t[a] < p.t + len; a++) {
        h = Math.max(h, daily.h[a]);
        l = Math.min(l, daily.l[a]);
      }
      return h > 0 && l > 0 ? { h, l } : null;
    });
  if (ranges.some((r) => !r)) return d;
  const off = (f: number) =>
      d.points.map((p, i) => {
        const v = p.p * f,
          { h, l } = ranges[i]!;
        return v > h ? v / h - 1 : v < l ? l / v - 1 : 0;
      }),
    now = off(S.reduce((f, s) => (s.t > d.splitAt ? f / s.ratio : f), 1));
  if (now.some((x) => x < 0.15)) return d;
  let f = 1;
  // 가장 나중 분할까지 반영한 가격부터 차례로 본다
  for (let i = S.length; i >= 0; i--) {
    if (off(f).every((x) => x < 0.03))
      return { ...d, splitAt: i ? S[i - 1].t : 0, origin: { ...d.origin, split: true } };
    if (i) f /= S[i - 1].ratio;
  }
  return d;
}

export interface MergePlan {
  add: Drawing[];
  update: Drawing[];
  same: number;
  /** 이미 있지만 예전 방식으로 저장돼 원본(화면 위치 포함)과 자리를 새로 채워야 하는 그림 */
  refresh: Drawing[];
}
/** 이미 있는 그림과 비교한다. 같은 자료를 몇 번 가져와도 그림은 하나다. */
export function planImport(incoming: Drawing[], existing: Drawing[]): MergePlan {
  const byId = new Map(existing.map((d) => [d.id, d])),
    byHash = new Map(existing.filter((d) => d.origin).map((d) => [d.origin!.hash, d]));
  const plan: MergePlan = { add: [], update: [], same: 0, refresh: [] };
  for (const d of incoming) {
    const old = byId.get(d.id) ?? byHash.get(d.origin!.hash);
    if (!old) plan.add.push(d);
    else if (old.origin?.hash === d.origin!.hash) {
      plan.same++;
      const o = old.origin!,
        n = d.origin!;
      if (!o.clip || (old.wait && old.wait.k !== 'check')) {
        // 원본만 온전한 것으로 바꾼다. 여기서 고친 모양과 옮긴 점은 그대로다
        const u: Drawing = {
          ...old,
          origin: { ...o, raw: n.raw, clip: n.clip, rule: undefined },
          ...(old.wait ? { wait: { k: 'check', iv: old.wait.iv } as Wait } : {}),
        };
        plan.refresh.push(u);
        byId.set(old.id, u);
      }
      continue;
    } // 여기서 고친 모양은 건드리지 않는다
    else {
      const u = { ...d, id: old.id };
      plan.update.push(u);
      byId.set(old.id, u);
      byHash.set(d.origin!.hash, u);
      continue;
    }
    byId.set(d.id, d);
    byHash.set(d.origin!.hash, d);
  }
  return plan;
}
