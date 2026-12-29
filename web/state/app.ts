import { batch, computed, effect, signal, untracked } from '@preact/signals';
import type { Alert, Fired } from '../../server/alerts.ts';
import { emptyBars, intervalLabel, parseInterval, type Bars } from '../../shared/bars.ts';
import { calendars } from '../../shared/calendar.ts';
import {
  shiftPoint,
  TOOLS,
  levelsAt,
  splitFactor,
  splitNow,
  toolOf,
  type Drawing,
  type Level,
  type Scale,
  type Style,
  type ToolType,
} from '../../shared/drawing.ts';
import { withJosa } from '../../shared/hangul.ts';
import { longer } from '../../shared/higher.ts';
import { INDICATORS, labelOf, tfOf, type IndicatorUse } from '../../shared/indicators.ts';
import type { ScriptResult } from '../../shared/script.ts';
import { calOf, codeOf, digitsOf, formatPrice, hasExt, isCombo, isCrypto } from '../../shared/symbols.ts';
import { TimeAxis, barEnd } from '../../shared/timeaxis.ts';
import { follow } from '../../shared/combo.ts';
import { clockOf } from '../engine/ticks.ts';
import { Chart, type ChartKind, type Cross, type Magnet, type Overlay } from '../engine/chart.ts';
import { PALETTES, applyPalette, type CandleStyle } from '../theme.ts';
import * as docs from './docs.ts';
import {
  applyQuote,
  baseKey,
  changed,
  extendHours,
  live,
  load,
  quoteOf,
  series,
  type Info,
  type Quote,
  type Series,
} from './market.ts';
import { ApiError, api, connect, link, on, watch } from './net.ts';

const phoneMq = matchMedia('(max-width: 760px), (pointer: coarse) and (max-height: 500px)');
export const PHONE = phoneMq.matches;
/** 창 크기가 바뀌어 화면 종류가 달라지면 새로 연다. 바뀐 내용은 모두 기기에 먼저 저장되므로 잃는 것이 없다. */
let turn = 0;
phoneMq.addEventListener('change', () => {
  clearTimeout(turn);
  turn = window.setTimeout(() => {
    if (phoneMq.matches !== PHONE) location.reload();
  }, 400);
});
// ── 설정 ──
export interface Settings {
  theme: 'system' | 'light' | 'dark';
  candles: CandleStyle;
  magnet: Magnet;
  tz: string;
  grid: boolean;
  countdown: boolean;
  marks: boolean;
  sessions: boolean;
  extremes: boolean;
  stay: boolean;
  sound: boolean;
  intervals: string[];
  styles: Record<string, { style?: Partial<Style>; levels?: Level[] }>;
  last: Record<string, ToolType>;
  favTools: ToolType[];
  seenHelp?: boolean;
}
export const SETTINGS: Settings = {
  theme: 'system',
  candles: 'basic',
  magnet: 'weak',
  tz: '',
  grid: true,
  countdown: true,
  marks: true,
  sessions: false,
  extremes: false,
  stay: false,
  sound: true,
  intervals: ['5', '15', '60', '240', '1D', '1W', '1M'],
  styles: {},
  last: {},
  favTools: [],
};
export const settings = computed<Settings>(() => {
  const s = { ...SETTINGS, ...(docs.get('setting', 'main') ?? {}) };
  return s.tz === 'Asia/Seoul' ? { ...s, tz: '' } : s;
});
export const setSetting = (p: Partial<Settings>) => docs.put('setting', 'main', { ...settings.value, ...p });
const sysDark = signal(matchMedia('(prefers-color-scheme: dark)').matches);
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', (e) => (sysDark.value = e.matches));
export const dark = computed(() =>
    settings.value.theme === 'system' ? sysDark.value : settings.value.theme === 'dark',
  ),
  palette = computed(() => PALETTES[dark.value ? 'dark' : 'light']);
effect(() => applyPalette(palette.value, dark.value));

// ── 알림말 ──
export interface Toast {
  id: number;
  text: string;
  tone: 'info' | 'good' | 'bad';
  action?: { label: string; run: () => void };
  keep?: boolean;
}
export const toasts = signal<Toast[]>([]);
let tid = 0;
export function toast(text: string, tone: Toast['tone'] = 'info', action?: Toast['action'], ms = 4200) {
  const id = ++tid;
  toasts.value = [...toasts.value.filter((t) => t.text !== text).slice(-3), { id, text, tone, action }];
  if (ms) setTimeout(() => dismiss(id), action ? ms + 3500 : ms);
  return id;
}
export const dismiss = (id: number) => {
  toasts.value = toasts.value.filter((t) => t.id !== id);
};

// ── 되돌리기 ──
interface Step {
  label: string;
  ch: { kind: docs.Change['kind']; id: string; a: any | null; b: any | null }[];
}
const undoS = signal<Step[]>([]),
  redoS = signal<Step[]>([]);
export const canUndo = computed(() => undoS.value.at(-1)?.label ?? ''),
  canRedo = computed(() => redoS.value.at(-1)?.label ?? '');
export function change(label: string, ch: docs.Change[]) {
  const s: Step = {
    label,
    ch: ch.map((c) => ({ kind: c.kind, id: c.id, a: docs.peek(c.kind, c.id) ?? null, b: c.body })),
  };
  docs.write(ch);
  undoS.value = [...undoS.value.slice(-199), s];
  redoS.value = [];
}
export function undo() {
  const s = undoS.value.at(-1);
  if (!s) return toast('되돌릴 작업이 없습니다');
  undoS.value = undoS.value.slice(0, -1);
  redoS.value = [...redoS.value, s];
  docs.write(s.ch.map((c) => ({ kind: c.kind, id: c.id, body: c.a })));
  toast(`되돌림: ${s.label}`, 'info', undefined, 1800);
}
export function redo() {
  const s = redoS.value.at(-1);
  if (!s) return;
  redoS.value = redoS.value.slice(0, -1);
  undoS.value = [...undoS.value, s];
  docs.write(s.ch.map((c) => ({ kind: c.kind, id: c.id, body: c.b })));
  toast(`다시 실행: ${s.label}`, 'info', undefined, 1800);
}

// ── 배치 ──
export type Grid = '1' | '2h' | '2v' | '3' | '4' | '6' | '8';
export const GRIDS: [Grid, string, number][] = [
  ['1', '차트 1개', 1],
  ['2h', '좌우 2개', 2],
  ['2v', '위아래 2개', 2],
  ['3', '큰 것 하나와 작은 것 둘', 3],
  ['4', '4개', 4],
  ['6', '6개', 6],
  ['8', '8개', 8],
];
export interface CellCfg {
  symbol: string;
  interval: string;
  ext: boolean;
  kind: ChartKind;
  uses: IndicatorUse[];
  weights: Record<string, number>;
  compare: string[];
  scripts: { id: string; inputs?: Record<string, any> }[];
}
export type PanelId = 'watch' | 'alerts' | 'drawings' | 'news' | 'none';
export type BottomId = 'strategy' | 'screener' | 'none';
export interface Layout {
  grid: Grid;
  cells: CellCfg[];
  active: number;
  sync: { symbol: boolean; interval: boolean; cross: boolean; time: boolean };
  panel: PanelId;
  bottom: BottomId;
  panelW: number;
  bottomH: number;
  list: string;
  /** 마지막에 열었던 옆 패널. 손잡이로 다시 열 때 쓴다 */
  lastPanel?: PanelId;
}
const uid = () => Math.random().toString(36).slice(2, 9);
export const defaultCell = (symbol = 'US:AAPL', interval = '1W'): CellCfg => ({
  symbol,
  interval,
  ext: false,
  kind: 'candle',
  uses: [{ uid: uid(), id: 'vol', inputs: {} }],
  weights: {},
  compare: [],
  scripts: [],
});
const LAYOUT: Layout = {
  grid: '1',
  cells: [defaultCell()],
  active: 0,
  sync: { symbol: false, interval: false, cross: true, time: false },
  panel: 'none',
  bottom: 'none',
  panelW: 320,
  bottomH: 340,
  list: 'main',
};
/** 옆 패널을 여닫는다. 열린 것을 다시 누르면 닫힌다 */
export const togglePanel = (k?: PanelId) => {
  const l = layout.peek(),
    to = k ?? l.lastPanel ?? 'watch';
  bare.value = false;
  setLayout({ panel: k ? (l.panel === k ? 'none' : k) : l.panel === 'none' ? to : 'none' });
};
export const toggleBottom = (k: BottomId) => {
  bare.value = false;
  setLayout({ bottom: layout.peek().bottom === k ? 'none' : k });
};
export const DEVICE = PHONE ? 'phone' : 'pc';
export const layout = signal<Layout>(LAYOUT);
let laySave = 0;
/** 차트만 보기: 막대와 패널을 모두 숨긴다. 새로 열면 풀린다 */
export const bare = signal(false);
export function setLayout(p: Partial<Layout>, save = true) {
  if (p.panel && p.panel !== 'none') p = { ...p, lastPanel: p.panel };
  layout.value = { ...layout.value, ...p };
  if (save) saveLayout();
}
const putLayout = () => {
  clearTimeout(laySave);
  laySave = 0;
  docs.put('layout', DEVICE, {
    ...layout.value,
    cells: cells.value.length
      ? [...cells.value.map((c) => c.cfg.value), ...layout.value.cells.slice(cells.value.length)]
      : layout.value.cells,
    name: PHONE ? '휴대폰 화면' : '컴퓨터 화면',
  });
};
const saveLayout = () => {
  clearTimeout(laySave);
  laySave = window.setTimeout(putLayout, 500);
};
addEventListener('pagehide', () => {
  if (laySave) putLayout();
});
export const cells = signal<Cell[]>([]),
  active = computed(() => cells.value[Math.min(layout.value.active, cells.value.length - 1)] ?? null);
export const tool = signal<ToolType | null>(null),
  draft = signal<{ n: number; need: number }>({ n: 0, need: 0 }),
  selected = signal<string | null>(null),
  selMany = signal<string[]>([]),
  hideAll = signal(false),
  lockAll = signal(false),
  dialog = signal<{ k: string; [x: string]: any } | null>(null),
  menuAt = signal<{ x: number; y: number; at: any } | null>(null);
export const watchlists = computed(() => {
  const l = docs
    .list<{ name: string; items: string[]; order: number; flags?: Record<string, number> }>('watchlist')
    .sort((a, b) => (a.body.order ?? 0) - (b.body.order ?? 0));
  return l.length
    ? l
    : [
        {
          id: 'main',
          body: {
            name: '관심종목',
            items: [
              '#미국',
              'US:AAPL',
              'US:NVDA',
              'US:MSFT',
              'US:TSLA',
              'US:QQQ',
              '#한국',
              'KR:005930',
              'KR:000660',
              '#코인',
              'BINANCE:BTCUSDT',
              'BINANCE:ETHUSDT',
            ],
            order: 0,
          },
        },
      ];
});
export const curList = computed(() => watchlists.value.find((l) => l.id === layout.value.list) ?? watchlists.value[0]);
export const drawCount = computed(() => {
  const m = new Map<string, number>();
  for (const d of docs.list<Drawing>('drawing')) m.set(d.body.symbol, (m.get(d.body.symbol) ?? 0) + 1);
  return m;
});

// ── 종목 이름 ──
export interface Sym {
  id: string;
  code: string;
  name: string;
  ko?: string;
  ex: string;
  type: string;
}
const names = signal(new Map<string, Sym>());
let ask = new Set<string>(),
  askT = 0;
export function symOf(id: string): Sym {
  const s = names.value.get(id);
  if (s) return s;
  if (!ask.has(id)) {
    ask.add(id);
    clearTimeout(askT);
    askT = window.setTimeout(() => {
      const a = [...ask];
      void api<{ items: Sym[] }>(`symbols?ids=${encodeURIComponent(a.join(','))}`)
        .then((r) => {
          names.value = new Map([...names.value, ...r.items.map((x) => [x.id, x] as const)]);
        })
        .catch(() => {})
        .finally(() => {
          ask = new Set();
        });
    }, 30);
  }
  return { id, code: codeOf(id), name: codeOf(id), ex: '', type: '' };
}
export const nameOf = (id: string) => {
  const s = symOf(id);
  return s.ko ?? s.name;
};
export const learn = (l: Sym[]) => {
  names.value = new Map([...names.value, ...l.map((x) => [x.id, x] as const)]);
};

// ── 차트 한 칸 ──
export class Cell {
  cfg: ReturnType<typeof signal<CellCfg>>;
  status = signal<'loading' | 'slow' | 'ready' | 'error'>('loading');
  error = signal('');
  info = signal<Info | null>(null);
  cross = signal<Cross | null>(null);
  /** 비교 자료가 도착한 횟수. rev에 더하면 비교를 다시 불러 끝없이 돈다 */
  compared = signal(0);
  rev = signal(0);
  auto = signal(true);
  replay = signal<{ cut: number; playing: boolean; speed: number } | null>(null);
  picking = signal(false);
  lay = signal('');
  results = signal<Record<string, { r?: ScriptResult; error?: string; running?: boolean }>>({});
  chart: Chart | null = null;
  s: Series | null = null;
  private seq = 0;
  private vol = { v: 0 };
  private off: (() => void)[] = [];
  private timer = 0;
  private shown = '';
  constructor(c: CellCfg) {
    this.cfg = signal({ ...defaultCell(), ...c }) as any;
  }
  get c(): CellCfg {
    return this.cfg.value!;
  }
  set(p: Partial<CellCfg>) {
    this.cfg.value = { ...this.c, ...p };
    saveLayout();
  }
  mount(host: HTMLElement) {
    const iv = parseInterval(this.c.interval),
      ch = (this.chart = new Chart(
        host,
        palette.peek(),
        dark.peek(),
        new TimeAxis([], [], iv, calendars[calOf(this.c.symbol)], false),
        {
          cross: (c) => {
            this.cross.value = c;
            if (layout.peek().sync.cross)
              for (const o of cells.peek())
                if (o !== this && o.chart) {
                  o.chart.synced = c && this.s ? this.s.axis.timeAt(c.i) : null;
                  o.chart.mark(4);
                }
          },
          select: (id) => {
            if (active.peek() === this || id) selected.value = id;
          },
          commit: (n, p, copy) => this.commit(n, p, copy),
          toolDone: () => {
            tool.value = null;
            draft.value = { n: 0, need: 0 };
            for (const o of cells.peek()) if (o !== this) o.chart?.setTool(null);
          },
          base: () => queueMicrotask(() => this.compared.value++),
          view: () => {
            if (this.chart && this.chart.I(0) < 150) void this.moreHours();
            if (layout.peek().sync.time && this.chart && this.s && !syncing) {
              syncing = true;
              const a = this.s.axis.timeAt(Math.round(this.chart.right));
              for (const o of cells.peek())
                if (o !== this && o.chart && o.s) {
                  o.chart.right = o.s.axis.indexOf(a) + (this.chart.right - Math.round(this.chart.right));
                  if (o.c.interval === this.c.interval) o.chart.space = this.chart.space;
                  o.chart.mark(7);
                }
              syncing = false;
            }
          },
          menu: (x, y, at) => {
            menuAt.value = { x, y, at };
          },
          open: (id) => {
            selected.value = id;
            dialog.value = { k: 'drawing', id };
          },
          alertMove: (id, price) => {
            const a = docs.peek<Alert>('alert', id);
            if (a)
              change('알림 가격 변경', [{ kind: 'alert', id, body: { ...a, price, splitAt: priceBasis(a.symbol) } }]);
          },
          paneSize: (w) => this.set({ weights: w }),
          draft: (n, need) => {
            draft.value = { n, need };
          },
          text: (d) => {
            dialog.value = { k: 'text', id: d.id };
          },
          focus: () => {
            const i = cells.peek().indexOf(this);
            if (i !== layout.peek().active) {
              setLayout({ active: i });
              selected.value = this.chart?.selected ?? null;
            }
          },
          pickBar: (i) => this.startReplay(i),
          scaleAuto: (a) => {
            this.auto.value = a;
          },
          multi: (ids) => {
            selMany.value = ids;
          },
          commitMany: (L) =>
            change(
              `그림 ${L.length}개 옮기기`,
              L.map(([n]) => ({ kind: 'drawing' as const, id: n.id, body: n })),
            ),
          plus: (price, x, y) => {
            menuAt.value = { x, y, at: { price, zone: 'plus' } };
          },
        },
      ));
    ch.space = PHONE ? 6 : 7;
    ch.touch = PHONE;
    ch.onLayout = () => {
      this.lay.value = ch.panes.map((p) => `${p.id}:${p.top}:${p.h}`).join() + `|${ch.plotW}`;
    };
    this.off.push(
      effect(() => ch.setPalette(palette.value, dark.value)),
      effect(() => {
        const s = settings.value;
        ch.setOptions({
          candles: s.candles,
          magnet: s.magnet,
          tz: s.tz,
          grid: s.grid,
          countdown: s.countdown,
          marks: s.marks,
          sessions: s.sessions,
          extremes: s.extremes,
          stay: s.stay,
          hideDrawings: hideAll.value,
          lockDrawings: lockAll.value,
          kind: this.c.kind,
          scale: this.c.compare.length ? 'pct' : (docs.get('chart', this.c.symbol)?.scale ?? 'lin'),
          invert: !!docs.get('chart', this.c.symbol)?.invert,
        });
      }),
      effect(() => {
        const { symbol, interval } = this.c,
          ext = this.ext;
        untracked(() => void this.load(symbol, interval, ext));
      }),
      effect(() => {
        ch.setDrawings(docs.drawingsOf(this.c.symbol).filter((d) => !d.wait));
      }),
      effect(() => {
        ch.setUses(this.c.uses, this.c.weights);
        untracked(() => void this.loadHigher());
      }),
      effect(() => {
        void docs.version('alert');
        void docs.version('drawing');
        this.rev.value;
        untracked(() => this.alertLines());
      }),
      effect(() => {
        const r = this.results.value;
        const L: Overlay[] = this.c.scripts
          .map((x) => r[x.id]?.r)
          .filter((x): x is ScriptResult => !!x && !this.replay.value)
          .map((x) => ({
            title: x.title,
            plots: x.plots,
            marks: x.marks,
            hlines: x.hlines,
            bg: x.bg,
            own: !x.overlay && !x.strategy && x.plots.length > 0,
            fills: x.strategy ? x.fills : undefined,
          }));
        ch.setScripts(L, this.c.weights);
      }),
      effect(() => {
        const t = tool.value;
        if (ch.tool !== t) ch.setTool(t, (t ? (settings.peek().styles[t] ?? {}) : {}) as Partial<Drawing>);
      }),
      effect(() => {
        ch.replayPick = this.picking.value;
        ch.mark(4);
      }),
      effect(() => {
        const c = this.c.compare;
        this.rev.value;
        untracked(() => void this.loadCompare(c));
      }),
    );
    const lq = (q: Quote) => {
        if (q.symbol === this.c.symbol) this.tick(q);
      },
      chg = (s: string, b: string) => {
        if (s === this.c.symbol && b === baseKey(this.c.interval)) this.show('same');
        else if (s === this.c.symbol) void this.loadHigher();
        else if (this.c.compare.includes(s)) this.rev.value++;
      };
    live.add(lq);
    changed.add(chg);
    this.off.push(
      () => live.delete(lq),
      () => changed.delete(chg),
    );
  }
  get shownKey() {
    return this.shown;
  }
  unmount() {
    for (const f of this.off) f();
    this.off = [];
    clearInterval(this.timer);
    this.chart?.destroy();
    this.chart = null;
    this.shown = '';
  }
  /** 장외 봉을 함께 보는가. 장외 봉이 없는 시장으로 옮기면 저절로 꺼진다 */
  get ext() {
    return this.c.ext && hasExt(this.c.symbol);
  }
  async load(symbol: string, interval: string, ext: boolean) {
    const n = ++this.seq,
      hit = series(symbol, interval, ext);
    this.error.value = '';
    this.historyStatus.value = '';
    this.lastRequest = '';
    if (this.replay.peek()) this.stopReplay(false);
    if (hit) {
      this.show('auto');
      this.after(symbol, interval);
      void load(symbol, baseKey(interval), Date.now() - hit.raw.at > 20000).catch(() => {});
      return;
    }
    this.status.value = 'loading';
    const slow = setTimeout(() => {
      if (n === this.seq) {
        this.status.value = 'slow';
        if (this.chart && this.shown !== `${symbol}|${interval}|${ext}`) {
          this.s = null;
          this.chart.setData(
            {
              symbol,
              bars: emptyBars(),
              axis: new TimeAxis([], [], parseInterval(interval), calendars[calOf(symbol)], ext),
              splits: [],
              digits: 2,
              live: false,
              ext,
            },
            'same',
          );
        }
      }
    }, 180);
    try {
      await load(symbol, baseKey(interval));
      if (n === this.seq) {
        this.show('auto');
        this.after(symbol, interval);
      }
    } catch (e) {
      if (n === this.seq) {
        batch(() => {
          this.status.value = 'error';
          this.error.value = (e as Error).message;
        });
        // 공급원이나 서버가 잠시 막힌 것이면 사람이 누르지 않아도 스스로 다시 연다
        if ([0, 503].includes((e as ApiError).status))
          setTimeout(
            () => n === this.seq && this.status.peek() === 'error' && void this.load(symbol, interval, ext),
            20000,
          );
        this.s = null;
        this.info.value = null;
        this.chart?.setData(
          {
            symbol,
            bars: emptyBars(),
            axis: new TimeAxis([], [], parseInterval(interval), calendars[calOf(symbol)], ext),
            splits: [],
            digits: 2,
            live: false,
            ext,
          },
          'same',
        );
      }
    } finally {
      clearTimeout(slow);
    }
  }
  historyStatus = signal('');
  private lastRequest = '';
  async moreHours(retry = false) {
    const { symbol, interval } = this.c;
    if (
      !this.s ||
      isCombo(symbol) ||
      this.replay.peek() ||
      this.status.peek() !== 'ready' ||
      !this.shown.startsWith(symbol + '|') ||
      baseKey(interval) !== '60' ||
      (!symbol.startsWith('US:') && !isCrypto(symbol))
    )
      return;
    if (symbol.startsWith('US:') && this.s.info.archive) return;
    const key = symbol + '|' + this.s.bars.t[0];
    if (!retry && key === this.lastRequest) return;
    this.lastRequest = key;
    this.historyStatus.value = '이전 시간봉 불러오는 중';
    try {
      const n = await extendHours(symbol);
      if (this.lastRequest === key) this.historyStatus.value = n ? '' : '이전 자료 없음';
    } catch (e) {
      if (this.lastRequest === key) this.historyStatus.value = (e as Error).message + ' · 재시도';
    }
  }
  /** 같은 종목의 다른 간격, 목록의 앞뒤 종목을 미리 받는다. */
  private after(symbol: string, interval: string) {
    setTimeout(() => {
      if (this.c.symbol !== symbol || !this.chart) return;
      if (baseKey(interval) === '60' && symbol.startsWith('US:')) void this.moreHours();
      for (const b of ['1D', '60']) void load(symbol, b).catch(() => {});
      const L = curList.peek().body.items.filter((x) => x[0] !== '#'),
        i = L.indexOf(symbol);
      if (i >= 0)
        for (const d of [1, -1, 2]) {
          const s = L[(i + d + L.length) % L.length];
          if (s) void load(s, baseKey(interval)).catch(() => {});
        }
    }, 350);
  }
  show(keep: 'auto' | 'same') {
    const { symbol, interval } = this.c,
      ext = this.ext,
      s = series(symbol, interval, ext),
      ch = this.chart;
    if (!s || !ch) return;
    const k = `${symbol}|${interval}|${ext}`,
      prev = this.shown,
      r = this.replay.peek();
    let bars = s.bars,
      axis = s.axis;
    if (r) {
      if (prev === k && this.s && this.s.bars.t[0] !== s.bars.t[0]) {
        const idx = s.bars.t.indexOf(this.s.bars.t.at(-1)!);
        if (idx >= 0) {
          r.cut = idx;
          this.replay.value = { ...r };
        }
      }
      const n = Math.min(r.cut + 1, s.bars.t.length),
        cut = (a: number[]) => a.slice(0, n);
      bars = Object.fromEntries(Object.entries(s.bars).map(([x, v]) => [x, cut(v as number[])])) as unknown as Bars;
      axis = new TimeAxis(bars.k, bars.t, s.axis.iv, s.axis.cal, ext, s.raw.days);
    }
    this.s = { ...s, bars, axis };
    this.shown = k;
    this.vol.v = quoteOf(symbol).peek()?.vol ?? 0;
    const q = quoteOf(symbol).peek();
    if (q && !r) applyQuote(this.s, q, ext, { v: 0 });
    const d = digitsOf(symbol, bars.c.at(-1) ?? 1),
      first = !prev || prev.split('|')[0] !== symbol;
    if (first) ch.setTool(tool.peek(), {});
    ch.setData(
      {
        symbol,
        bars,
        axis,
        splits: s.info.splits,
        digits: d,
        live: !r && quoteOf(symbol).peek()?.state === 'open',
        ext,
      },
      prev === k ? 'same' : first ? 'home' : 'time',
    );
    ch.tmarks = [
      ...(s.info.dividends ?? []).map((x) => ({ t: x.t, kind: '배당' as const, text: `배당락 ${x.amount}` })),
      ...(isCombo(symbol) ? [] : s.info.splits).map((x) => ({
        t: x.t,
        kind: '분할' as const,
        text: `주식분할 ${x.ratio}:1`,
      })),
    ];
    batch(() => {
      this.status.value = bars.t.length ? 'ready' : 'error';
      if (!bars.t.length) this.error.value = '이 기간의 봉이 없습니다. 다른 봉 간격을 골라 보세요.';
      this.info.value = s.info;
      this.rev.value++;
    });
    this.runScripts();
    void this.loadHigher();
  }
  /** 지표가 쓰는 상위 봉을 받아 차트에 넘긴다 */
  private async loadHigher(force = false) {
    const ch = this.chart,
      s = this.s,
      { symbol, interval, uses } = this.c,
      ext = this.ext,
      T = [...new Set(uses.map((u) => tfOf(u, interval)).filter((t): t is string => !!t && longer(t, interval)))];
    if (!ch || !s || !T.length) return;
    const L = new Map<string, Series>();
    await Promise.all(
      T.map(async (t) => {
        try {
          await load(symbol, baseKey(t), force);
          const h = series(symbol, t, ext);
          if (h) L.set(t, h);
        } catch {
          /* 지표 이름 옆에 받지 못했다고 나온다 */
        }
      }),
    );
    if (this.chart === ch && this.s === s) {
      ch.setHigher(L);
      this.rev.value++;
    }
  }
  private higherAt = 0;
  private tick(q: Quote) {
    if (!this.s || !this.chart || this.replay.peek()) return;
    const r = applyQuote(this.s, q, this.ext, this.vol);
    this.chart.data.live = q.state === 'open';
    if (r === 'none') return;
    const c = this.chart;
    if (r === 'new' && c.right > this.s.bars.t.length - 2) c.right += 1;
    // 새 봉이 생기면 상위 봉도 마감됐을 수 있다. 너무 자주 묻지는 않는다
    if (r === 'new' && Date.now() - this.higherAt > 60e3 && this.c.uses.some((u) => tfOf(u, this.c.interval))) {
      this.higherAt = Date.now();
      setTimeout(() => void this.loadHigher(true), 3000);
    }
    c.tickData();
    this.rev.value++;
  }
  private async loadCompare(ids: string[]) {
    const ch = this.chart,
      s = this.s;
    if (!ch) return;
    if (!ids.length || !s) {
      if (ch.compare.length) {
        ch.compare = [];
        ch.mark(1);
      }
      return;
    }
    const out = await Promise.all(
      ids.map(async (id, i) => {
        try {
          await load(id, baseKey(this.c.interval));
          const o = series(id, this.c.interval, this.ext)!,
            min = s.axis.iv.kind === 'min',
            v = follow(s.bars, o.bars, min ? { me: (i) => barEnd(s.axis, i), o: (i) => barEnd(o.axis, i) } : undefined);
          return { symbol: id, name: nameOf(id), color: PALETTES.light.c[(i * 3 + 1) % 8], values: v };
        } catch (e) {
          toast(`${codeOf(id)} 비교를 불러오지 못했습니다: ${(e as Error).message}`, 'bad');
          return null;
        }
      }),
    );
    if (this.chart === ch && this.s === s) {
      ch.compare = out.filter((x) => x !== null);
      ch.mark(1);
      this.compared.value++;
    }
  }
  private alertLines() {
    const ch = this.chart,
      s = this.s;
    if (!ch) return;
    ch.alerts =
      !s || this.replay.peek()
        ? []
        : docs
            .list<Alert>('alert')
            .filter((a) => a.body.active && a.body.symbol === this.c.symbol && a.body.kind === 'price')
            .map((a) => ({
              id: a.id,
              price: a.body.price!,
              label: a.body.name || `${formatPrice(a.body.price!, digitsOf(a.body.symbol, a.body.price!))}`,
              movable: true,
            }));
    ch.mark(4);
  }
  runScripts() {
    const s = this.s;
    if (!s || !this.c.scripts.length) {
      if (Object.keys(this.results.peek()).length) this.results.value = {};
      return;
    }
    for (const u of this.c.scripts) {
      const d = docs.peek<{ source: string }>('script', u.id);
      if (!d) continue;
      this.results.value = { ...this.results.peek(), [u.id]: { ...this.results.peek()[u.id], running: true } };
      void runInWorker(d.source, s.bars, calOf(this.c.symbol), u.inputs ?? {}, this.c.symbol).then((r) => {
        if (this.s === s) this.results.value = { ...this.results.peek(), [u.id]: r };
      });
    }
  }
  commit(n: Drawing, p: Drawing | null, copy = false) {
    if (copy) {
      const id = `d_${Date.now().toString(36)}${uid()}`;
      change('그림 복제', [{ kind: 'drawing', id, body: { ...n, id, origin: undefined, name: undefined } }]);
      this.chart?.select(id);
      return;
    }
    change(p ? `${toolOf(n.type).name} 수정` : `${toolOf(n.type).name} 그리기`, [
      { kind: 'drawing', id: n.id, body: n },
    ]);
  }
  // ── 바 리플레이 ──
  startReplay(cut: number) {
    if (!this.s) return;
    const n = series(this.c.symbol, this.c.interval, this.ext)!.bars.t.length;
    this.picking.value = false;
    this.replay.value = {
      cut: Math.max(20, Math.min(n - 2, cut)),
      playing: false,
      speed: this.replay.peek()?.speed ?? 1,
    };
    this.show('same');
    if (this.chart && this.chart.right > this.s!.bars.t.length + 60) this.chart.home();
  }
  step(d: number) {
    const r = this.replay.peek(),
      full = series(this.c.symbol, this.c.interval, this.ext);
    if (!r || !full) return;
    const cut = Math.max(20, Math.min(full.bars.t.length - 1, r.cut + d));
    if (cut === full.bars.t.length - 1) {
      toast('마지막 봉까지 왔습니다');
      this.play(false);
    }
    this.replay.value = { ...this.replay.peek()!, cut };
    const ch = this.chart!,
      end = ch.right > this.s!.bars.t.length - 2;
    this.show('same');
    if (end) ch.right = Math.max(ch.right, this.s!.bars.t.length + 1);
  }
  play(on2: boolean, speed = this.replay.peek()?.speed ?? 1) {
    clearInterval(this.timer);
    const r = this.replay.peek();
    if (!r) return;
    this.replay.value = { ...r, playing: on2, speed };
    if (on2) this.timer = window.setInterval(() => this.step(1), 1000 / speed);
  }
  stopReplay(show = true) {
    clearInterval(this.timer);
    this.picking.value = false;
    if (!this.replay.peek()) return;
    this.replay.value = null;
    if (show) {
      this.show('same');
      this.chart?.home();
    }
  }
}
let syncing = false;
// ── 스크립트 일꾼 ──
let worker: Worker | null = null,
  wid = 0;
const waits = new Map<number, (r: any) => void>();
export function runInWorker(
  source: string,
  bars: Bars,
  cal: string,
  inputs: Record<string, any>,
  symbol: string,
): Promise<{ r?: ScriptResult; error?: string }> {
  if (!worker) {
    worker = new Worker(new URL('../worker.ts', import.meta.url), { type: 'module' });
    worker.onmessage = (e) => {
      waits.get(e.data.id)?.(e.data);
      waits.delete(e.data.id);
    };
  }
  const id = ++wid;
  return new Promise((ok) => {
    const t = setTimeout(() => {
      waits.delete(id);
      worker?.terminate();
      worker = null;
      for (const f of waits.values()) f({ error: '계산을 다시 시작했습니다' });
      waits.clear();
      ok({ error: '계산이 20초를 넘어 멈췄습니다. 반복문이나 기간을 줄여 주세요.' });
    }, 20000);
    waits.set(id, (m) => {
      clearTimeout(t);
      ok({ r: m.r, error: m.error });
    });
    worker!.postMessage({
      id,
      source,
      bars,
      cal,
      inputs,
      lot: isCrypto(symbol) ? 1e-6 : 1,
      tick: 10 ** -digitsOf(symbol, bars.c.at(-1) ?? 1),
    });
  });
}

// ── 하는 일 ──
export function setGrid(g: Grid) {
  const n = GRIDS.find((x) => x[0] === g)![2],
    cur = cells.value,
    base = active.value?.c ?? LAYOUT.cells[0],
    more = layout.value.cells.slice(cur.length),
    next = [...cur];
  const L = curList.value.body.items.filter((x) => x[0] !== '#');
  while (next.length < n) {
    const saved = more.shift();
    next.push(
      new Cell(
        saved ?? {
          ...structuredClone(base),
          uses: base.uses.map((u) => ({ ...u, uid: uid() })),
          compare: [],
          scripts: [],
          symbol: layout.value.sync.symbol
            ? base.symbol
            : (L.find((s) => !next.some((c) => c.c.symbol === s)) ?? base.symbol),
          interval: base.interval,
          weights: {},
        },
      ),
    );
  }
  batch(() => {
    layout.value = {
      ...layout.value,
      grid: g,
      cells: [...cur.map((c) => c.c), ...more],
      active: Math.min(layout.value.active, n - 1),
    };
    cells.value = next.slice(0, n);
  });
  saveLayout();
}
export function openSymbol(id: string, interval?: string) {
  const a = active.value;
  if (!a) return;
  for (const c of layout.value.sync.symbol ? cells.value : [a])
    c.set({ symbol: id, ...(interval ? { interval } : {}) });
  selected.value = null;
}
export function setInterval_(i: string) {
  const a = active.value;
  if (!a) return;
  try {
    parseInterval(i);
  } catch (e) {
    return toast((e as Error).message, 'bad');
  }
  for (const c of layout.value.sync.interval ? cells.value : [a]) c.set({ interval: parseInterval(i).id });
}
export function nextSymbol(d: number) {
  const L = curList.value.body.items.filter((x) => x[0] !== '#'),
    i = L.indexOf(active.value?.c.symbol ?? '');
  if (L.length) openSymbol(L[(i + d + L.length) % L.length]);
}
export function pickTool(t: ToolType | null) {
  tool.value = t;
  if (t) {
    const g = TOOLS[t].group;
    if (settings.peek().last[g] !== t) setSetting({ last: { ...settings.peek().last, [g]: t } });
    if (hideAll.value) {
      hideAll.value = false;
      toast('숨긴 그림을 다시 표시했습니다');
    }
  }
}
export const selDrawing = computed(() => {
  void docs.version('drawing');
  return selected.value ? (docs.peek<Drawing>('drawing', selected.value) ?? null) : null;
});
export function editDrawing(
  id: string,
  p: Partial<Drawing> | ((d: Drawing) => Drawing),
  label = '그림 모양 변경',
  remember = false,
) {
  const d = docs.peek<Drawing>('drawing', id);
  if (!d) return;
  const n = typeof p === 'function' ? p(d) : { ...d, ...p };
  change(label, [{ kind: 'drawing', id, body: n }]);
  if (remember) {
    const { target: _, stop: __, ...style } = n.style;
    setSetting({ styles: { ...settings.peek().styles, [d.type]: { style, levels: n.levels } } });
  }
}
export function removeDrawing(id: string) {
  const d = docs.peek<Drawing>('drawing', id);
  if (!d) return;
  if (d.locked)
    return void toast('잠긴 그림입니다. 잠금을 풀고 지워 주세요.', 'info', {
      label: '잠금 풀기',
      run: () => editDrawing(id, { locked: false }, '잠금 해제'),
    });
  change(`${toolOf(d.type).name} 지우기`, [{ kind: 'drawing', id, body: null }]);
  selected.value = null;
  toast(`${withJosa(toolOf(d.type).name, '을', '를')} 지웠습니다`, 'info', { label: '되돌리기', run: undo });
}
/** 여러 그림을 한 번에 고치거나 지운다. 잠긴 그림은 건드리지 않는다. */
export function editMany(ids: string[], f: (d: Drawing) => Drawing | null, label: string) {
  const L = ids.map((i) => docs.peek<Drawing>('drawing', i)).filter((d): d is Drawing => !!d),
    ok = L.filter((d) => !d.locked || label.includes('잠금'));
  if (ok.length)
    change(
      label,
      ok.map((d) => ({ kind: 'drawing', id: d.id, body: f(d) })),
    );
  if (ok.length < L.length) toast(`잠긴 그림 ${L.length - ok.length}개는 그대로 두었습니다`);
}
export function removeMany(ids: string[]) {
  editMany(ids, () => null, `그림 ${ids.length}개 지우기`);
  active.peek()?.chart?.select(null);
  toast(`${ids.length}개를 지웠습니다`, 'info', { label: '되돌리기', run: undo });
}
export function cloneDrawing(id: string) {
  const d = docs.peek<Drawing>('drawing', id),
    a = active.value;
  if (!d || !a?.s) return;
  const ax = a.s.axis,
    n = `d_${Date.now().toString(36)}${uid()}`,
    sh = Math.max(2, Math.round((a.chart?.plotW ?? 800) / (a.chart?.space ?? 7) / 40));
  change('그림 복제', [
    {
      kind: 'drawing',
      id: n,
      body: {
        ...d,
        id: n,
        origin: undefined,
        points: d.points.map((p) => shiftPoint(ax, p, sh)),
      },
    },
  ]);
  a.chart?.select(n);
}
let clip: Drawing[] = [];
export function copyDrawing(e?: ClipboardEvent) {
  const many = selMany.value.map((i) => docs.peek<Drawing>('drawing', i)).filter((x): x is Drawing => !!x),
    d = selDrawing.value;
  if (!d) return false;
  clip = many.length > 1 ? many : [d];
  const t = 'fibo-drawings:' + JSON.stringify(clip);
  if (e) {
    e.clipboardData?.setData('text/plain', t);
    e.preventDefault();
  }
  toast(clip.length > 1 ? `그림 ${clip.length}개를 복사했습니다` : '그림을 복사했습니다');
  return true;
}
export function pasteOwn(text: string) {
  let L = clip;
  if (text.startsWith('fibo-drawings:'))
    try {
      L = JSON.parse(text.slice(14));
    } catch {
      L = [];
    }
  if (!Array.isArray(L) || !L.length) return false;
  const a = active.value;
  if (!a) return false;
  const ok = L.filter(
    (d) =>
      d &&
      Object.hasOwn(TOOLS, d.type) &&
      Array.isArray(d.points) &&
      d.points.length &&
      d.points.every((p) => Number.isFinite(p.t) && Number.isFinite(p.p)),
  );
  change(
    '그림 붙여넣기',
    ok.map((d) => {
      const id = `d_${Date.now().toString(36)}${uid()}`,
        f = d.symbol === a.c.symbol ? splitFactor(d.splitAt, a.s?.info.splits ?? []) : 1;
      return {
        kind: 'drawing' as const,
        id,
        body: {
          ...d,
          id,
          symbol: a.c.symbol,
          origin: undefined,
          splitAt: priceBasis(a.c.symbol),
          style: {
            ...d.style,
            ...(d.style.target != null ? { target: d.style.target * f } : {}),
            ...(d.style.stop != null ? { stop: d.style.stop * f } : {}),
          },
          points: d.points.map(({ a: anchor, ...p }) => ({
            ...p,
            p: p.p * f,
            ...(anchor && d.symbol === a.c.symbol ? { a: anchor } : {}),
          })),
        },
      };
    }),
  );
  return ok.length > 0;
}

// ── 지표 ──
export function addIndicator(id: string) {
  const a = active.value;
  if (!a) return;
  if (id === 'vol' && a.c.uses.some((u) => u.id === 'vol')) return toast('거래량은 이미 있습니다');
  a.set({ uses: [...a.c.uses, { uid: uid(), id, inputs: {} }] });
  toast(`${INDICATORS[id].name} 추가`, 'good', undefined, 1600);
}
export const setUse = (c: Cell, u: string, p: Partial<IndicatorUse>) =>
    c.set({ uses: c.c.uses.map((x) => (x.uid === u ? { ...x, ...p } : x)) }),
  dropUse = (c: Cell, u: string) => c.set({ uses: c.c.uses.filter((x) => x.uid !== u) });
export const useLabel = (u: IndicatorUse, interval = active.peek()?.c.interval ?? '1D') =>
  labelOf(u, interval) + (u.tf ? ` · ${intervalLabel(u.tf)}` : '');
// ── 눈금 ──
export const chartPref = (s: string) =>
  docs.get<{ scale?: Scale | 'pct'; invert?: boolean; note?: string }>('chart', s) ?? {};
export const setChartPref = (s: string, p: object) => docs.put('chart', s, { ...(docs.peek('chart', s) ?? {}), ...p });
export function toggleScale(k: 'log' | 'pct') {
  const s = active.value?.c.symbol;
  if (s) setChartPref(s, { scale: chartPref(s).scale === k ? 'lin' : k });
}

// ── 알림 ──
export const fired = signal<Fired[]>([]),
  alertProblems = signal<Record<string, string>>({}),
  unseen = computed(() => fired.value.filter((f) => !f.seen).length);
export const loadFired = () =>
  api('fired')
    .then((r) => {
      fired.value = r.items;
      alertProblems.value = r.problems;
    })
    .catch(() => {});
/** 화면에 떠 있는 종목이면 이미 알려진 분할까지 반영된 가격이다 */
const priceBasis = (symbol: string) => splitNow(cells.peek().find((x) => x.c.symbol === symbol)?.s?.info.splits);
export function saveAlert(a: Alert) {
  if (a.kind === 'price' && docs.peek<Alert>('alert', a.id)?.price !== a.price)
    a = { ...a, splitAt: priceBasis(a.symbol) };
  const L = a.list && !docs.peek('watchlist', a.list) ? watchlists.peek().find((l) => l.id === a.list) : null;
  change('알림 저장', [
    { kind: 'alert', id: a.id, body: a },
    // 처음 주는 목록은 고치기 전에는 저장돼 있지 않다. 서버가 볼 수 있게 함께 저장한다
    ...(L ? [{ kind: 'watchlist' as const, id: L.id, body: L.body }] : []),
  ]);
}
export const newAlert = (p: Partial<Alert> = {}): Alert => ({
  id: `a_${Date.now().toString(36)}${uid()}`,
  symbol: active.value?.c.symbol ?? '',
  name: '',
  kind: 'price',
  op: 'cross',
  interval: active.value?.c.interval ?? '1D',
  scale: 'lin',
  repeat: 'once',
  active: true,
  push: true,
  createdAt: Date.now(),
  ...p,
});
export function quickAlert(price: number) {
  const s = active.value!.c.symbol,
    d = digitsOf(s, price);
  saveAlert(newAlert({ price: +price.toFixed(d + 1) }));
  toast(`${codeOf(s)} ${formatPrice(price, d)} 알림을 만들었습니다`, 'good');
}
export function levelNow(d: Drawing) {
  const c = cells.value.find((x) => x.c.symbol === d.symbol),
    s = c?.s;
  if (!s) return [];
  const sc: Scale = chartPref(d.symbol).scale === 'log' ? 'log' : 'lin',
    w = { axis: s.axis, bars: s.bars, scale: sc, splits: s.info.splits };
  return levelsAt(d, w, s.bars.t.length - 1);
}
let ac: AudioContext | null = null;
addEventListener(
  'pointerdown',
  () => {
    ac ??= new AudioContext();
    void ac.resume();
  },
  { once: true },
);
export function chime() {
  if (!ac || !settings.peek().sound) return;
  [0, 0.16, 0.32].forEach((t, i) => {
    const o = ac!.createOscillator(),
      g = ac!.createGain(),
      n = ac!.currentTime + t;
    o.frequency.value = [659, 784, 988][i];
    o.type = 'triangle';
    g.gain.setValueAtTime(0, n);
    g.gain.linearRampToValueAtTime(0.22, n + 0.012);
    g.gain.exponentialRampToValueAtTime(0.001, n + 0.5);
    o.connect(g).connect(ac!.destination);
    o.start(n);
    o.stop(n + 0.55);
  });
}
on('fired', (m) => {
  const f = m.f as Fired;
  fired.value = [f, ...fired.value];
  chime();
  toast(`${f.title}. ${f.detail}`, 'good', { label: '차트 열기', run: () => openSymbol(f.symbol) }, 15000);
  if (document.hidden && 'Notification' in window && Notification.permission === 'granted' && PHONE)
    new Notification(f.title, { body: f.detail, tag: String(f.id) });
});
on('alertProblems', (m) => {
  alertProblems.value = m.p;
});

// ── 시작 ──
export const boot = signal<any>(null);
/** 찾기 화면에 펼쳐 놓은 종목. 보고 있는 동안만 시세를 받는다 */
export const glance = signal<string[]>([]);
/** 받아 둔 새 버전으로 다시 켠다. 하던 일을 끊지 않도록 단추를 누를 때만 한다. 창을 닫아 두면 저절로 바뀐다 */
export async function applyUpdate() {
  if (docs.pending.peek() || docs.saveError.peek()) return toast('저장이 끝난 뒤 다시 눌러 주세요', 'info');
  try {
    await api('app', { body: { do: 'restart' } });
    toast('새 버전으로 다시 켜고 있습니다. 몇 초 걸립니다', 'info', undefined, 8000);
  } catch (e) {
    toast((e as Error).message, 'bad');
  }
}
const offerUpdate = (v: string) =>
  toast(`새 버전 ${v}이 준비됐습니다`, 'info', { label: '지금 바꾸기', run: () => void applyUpdate() }, 0);
export async function startApp() {
  on('update', () => {
    // 휴대폰에서는 컴퓨터의 프로그램을 다시 켤 수 없다
    if (boot.peek()?.managed)
      void api('boot').then(
        (b) => b.update && offerUpdate(b.update),
        () => {},
      );
  });
  connect();
  await docs.start();
  const l = docs.peek<Layout>('layout', DEVICE),
    L: Layout = l ? { ...LAYOUT, ...l, sync: { ...LAYOUT.sync, ...l.sync } } : LAYOUT;
  const n = PHONE ? 1 : (GRIDS.find((x) => x[0] === L.grid)?.[2] ?? 1),
    C = L.cells?.length ? L.cells : LAYOUT.cells;
  batch(() => {
    layout.value = PHONE ? { ...L, grid: '1', active: 0 } : L;
    cells.value = Array.from({ length: n }, (_, i) => new Cell(C[i] ?? defaultCell()));
  });
  effect(() => {
    const f = cells.value.flatMap((c) => [c.c.symbol, ...c.c.compare]),
      w = [...new Set(watchlists.value.flatMap((x) => x.body.items).filter((x) => x[0] !== '#'))];
    watch([...new Set(f)], [...new Set([...w, ...glance.value])]);
  });
  effect(() => {
    if (link.value === 'on') {
      void api('boot')
        .then((b) => {
          const was = boot.peek();
          boot.value = b;
          // 서버가 새 버전으로 바뀌었는데 화면은 예전 것이다
          if (was?.build && b.build && was.build !== b.build)
            toast('Fibo가 새 버전으로 바뀌었습니다', 'info', { label: '새로 고침', run: () => location.reload() }, 0);
          if (b.update) offerUpdate(b.update);
          if (b.recovery) toast(b.recovery, 'bad', undefined, 20000);
        })
        .catch(() => {});
      void loadFired();
      for (const c of cells.peek())
        if (c.status.peek() === 'error') void c.load(c.c.symbol, c.c.interval, c.ext);
        else if (c.s)
          void load(c.c.symbol, baseKey(c.c.interval), true)
            .then(() => c.show('same'))
            .catch(() => {});
    }
  });
}

export const codeName = (id: string) => symOf(id).code || codeOf(id);
export const allCells = () => [
  ...cells.peek().map((c) => c.cfg.peek()!),
  ...layout.peek().cells.slice(cells.peek().length),
];
export function openLayout(l: Layout) {
  const n = GRIDS.find((x) => x[0] === l.grid)?.[2] ?? 1;
  batch(() => {
    layout.value = { ...LAYOUT, ...l, sync: { ...LAYOUT.sync, ...l.sync } };
    cells.value = Array.from({ length: n }, (_, i) => new Cell(structuredClone(l.cells[i] ?? defaultCell())));
    selected.value = null;
  });
  saveLayout();
}
export function replayPick() {
  const a = active.value;
  if (!a) return;
  if (a.replay.value) a.stopReplay();
  else {
    pickTool(null);
    a.picking.value = !a.picking.value;
  }
}
/** 기간 단추: 간격을 바꾸고, 자료가 오면 그 기간이 화면에 꼭 차게 맞춘다 */
export async function goRange(interval: string, days: number) {
  const a = active.value;
  if (!a?.chart) return;
  const s = a.c.symbol;
  if (a.c.interval !== interval) {
    a.set({ interval });
    for (let i = 0; i < 100 && !(a.s && a.shownKey === `${s}|${interval}|${a.ext}`); i++) {
      if (a.status.value === 'error') return;
      await new Promise((r) => setTimeout(r, 50));
    }
  }
  const S = a.s;
  if (!S || a.c.symbol !== s || !S.bars.t.length) return;
  const T = S.bars.t,
    end = T.length - 1,
    day = S.axis.dayAt(end);
  let from = 0;
  if (days === -1) {
    const y = new Date(day * 864e5).getUTCFullYear();
    from = T.findIndex((_, i) => new Date(S.axis.dayAt(i) * 864e5).getUTCFullYear() === y);
  } else if (days === 1 || days === 5) {
    let d = 0,
      last = -1;
    for (let i = end; i >= 0; i--) {
      const x = S.axis.dayAt(i);
      if (x !== last) {
        if (++d > days) break;
        last = x;
      }
      from = i;
    }
  } else if (days)
    from = Math.max(
      0,
      S.bars.k.findIndex((_, i) => S.axis.dayAt(i) >= day - days),
    );
  a.chart.setAuto(a.chart.panes[0], true);
  a.chart.show(from - 1, end + Math.max(2, (end - from) * 0.05));
}
export async function snapshot(copy = false) {
  const a = active.value;
  if (!a?.chart || !a.s) return;
  const b = await a.chart.image(
    `${nameOf(a.c.symbol)} (${codeName(a.c.symbol)}) ${intervalLabel(a.c.interval)}  ${new Date().toLocaleString('ko-KR')}`,
  );
  if (copy) {
    try {
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': b })]);
      toast('차트 그림을 복사했습니다', 'good');
    } catch {
      toast('이 브라우저에서는 그림 복사를 할 수 없습니다. 파일로 저장해 주세요.', 'bad');
    }
    return;
  }
  const u = URL.createObjectURL(b),
    l = document.createElement('a');
  l.href = u;
  l.download = `${codeName(a.c.symbol)}-${a.c.interval}-${new Date().toISOString().slice(0, 10)}.png`;
  l.click();
  setTimeout(() => URL.revokeObjectURL(u), 5000);
  toast('차트 그림을 저장했습니다', 'good', { label: '복사도 하기', run: () => void snapshot(true) });
}
/** 차트의 봉과 지표 값을 표 계산 프로그램에서 열 수 있게 저장한다 */
export function exportCsv() {
  const a = active.value,
    ch = a?.chart,
    b = a?.s?.bars;
  if (!a || !ch || !a.s || !b?.t.length) return;
  const min = a.s.axis.iv.kind === 'min',
    off = clockOf(a.s.axis.cal, settings.peek().tz),
    q = (s: string) => `"${s.replaceAll('"', '""')}"`,
    U = a.c.uses.filter((u) => !u.hidden && ch.value(u.uid) && INDICATORS[u.id].plots.length),
    head = [
      min ? `시각 (${TZ_NAME[settings.peek().tz] ?? settings.peek().tz})` : '날짜',
      ...['시가', '고가', '저가', '종가', '거래량'],
      ...U.flatMap((u) => INDICATORS[u.id].plots.map((p) => `${useLabel(u)} ${p.name}`)),
    ].map(q),
    V = U.flatMap((u) => INDICATORS[u.id].plots.map((p) => ch.value(u.uid)![p.id])),
    num = (x: number) => (Number.isFinite(x) ? String(+x.toPrecision(12)) : ''),
    rows = b.t.map((t, i) =>
      [
        min
          ? new Date((t + off.off(t)) * 1000).toISOString().slice(0, 16).replace('T', ' ')
          : new Date(b.k[i] * 864e5).toISOString().slice(0, 10),
        ...[b.o[i], b.h[i], b.l[i], b.c[i], b.v[i], ...V.map((v) => v?.[i])].map(num),
      ].join(','),
    ),
    // 앞의 표시가 있어야 엑셀이 한글을 바르게 읽는다
    u = URL.createObjectURL(new Blob(['\ufeff' + [head.join(','), ...rows].join('\r\n')], { type: 'text/csv' })),
    l = document.createElement('a');
  l.href = u;
  l.download = `${codeName(a.c.symbol).replace(/[\\/:*?"<>|]/g, '_')}-${a.c.interval}.csv`;
  l.click();
  setTimeout(() => URL.revokeObjectURL(u), 5000);
  toast(`봉 ${rows.length.toLocaleString('ko-KR')}개를 저장했습니다`, 'good');
}
export const TZ_NAME: Record<string, string> = {
  '': '한국 시간',
  exchange: '거래소 시간',
  'America/New_York': '뉴욕',
  UTC: 'UTC',
};
export function saveList(
  id: string,
  p: Partial<{ name: string; items: string[]; order: number; flags: Record<string, number> }>,
  label = '관심종목 변경',
) {
  const cur = watchlists.peek().find((l) => l.id === id)?.body ?? { name: '관심종목', items: [], order: 0 };
  change(label, [{ kind: 'watchlist', id, body: { ...cur, ...p } }]);
}
export const startTour = () => {
  setSetting({ seenHelp: false });
};
/** 그 가격에 수평선을 바로 긋는다 */
export function addLine(price: number) {
  const c = active.peek(),
    ch = c?.chart;
  if (!c?.s || !ch) return;
  ch.tool = 'hline';
  ch.toolStyle = (settings.peek().styles.hline ?? {}) as Partial<Drawing>;
  const d = ch.newDrawing(
    [{ t: c.s.axis.timeAt(c.s.bars.t.length - 1), p: +price.toFixed(digitsOf(c.c.symbol, price) + 1) }],
    ch.panes[0],
  );
  ch.tool = null;
  change('수평선 그리기', [{ kind: 'drawing', id: d.id, body: d }]);
  ch.select(d.id);
}
