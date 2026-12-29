import type { Bars } from './bars.ts';
import { calendars, type Calendar } from './calendar.ts';
import { Broker, DEFAULTS, report, type Order, type Report, type Settings, type Trade } from './broker.ts';
import { sar as sarOf, supertrend as stOf } from './ta.ts';

/**
 * Fibo 스크립트: Pine 문법의 부분집합을 직접 해석한다. eval을 쓰지 않으므로 붙여넣은 코드가 앱 밖을 건드릴 수 없다.
 * 봉마다 위에서 아래로 한 번 실행되고, x[1]은 한 봉 전 값이다.
 */
export class ScriptError extends Error {
  line: number;
  constructor(m: string, line: number) {
    super(line ? `${line}번째 줄: ${m}` : m);
    this.line = line;
  }
}

// ── 낱말 분석 ─────────────────────────────────────────────────────────
type Tok = { t: 'num' | 'str' | 'id' | 'op' | 'color' | 'nl' | 'in' | 'out' | 'eof'; v: string; line: number };
const OPS = [
  '=>',
  ':=',
  '==',
  '!=',
  '<=',
  '>=',
  '+=',
  '-=',
  '*=',
  '/=',
  '%=',
  '+',
  '-',
  '*',
  '/',
  '%',
  '<',
  '>',
  '=',
  '?',
  ':',
  '(',
  ')',
  '[',
  ']',
  ',',
  '.',
];
function lex(src: string): Tok[] {
  const out: Tok[] = [],
    lines = src.replace(/\r\n?/g, '\n').split('\n');
  const ind = [0];
  let depth = 0;
  const cont = () => {
    const p = out.at(-1);
    return (
      depth > 0 ||
      (p && p.t === 'op' && !['=>', ')', ']'].includes(p.v)) ||
      (p?.t === 'id' && ['and', 'or', 'not'].includes(p.v))
    );
  };
  lines.forEach((raw, n) => {
    const line = n + 1;
    let i = 0,
      w = 0;
    while (raw[i] === ' ' || raw[i] === '\t') {
      w += raw[i] === '\t' ? 4 : 1;
      i++;
    }
    if (i >= raw.length || raw.startsWith('//', i)) return;
    const lead = /^(\?|:|and\b|or\b|[+*/%]|-(?!\d)|==|!=|<=|>=|<|>)/.test(raw.slice(i));
    if (!cont() && !(w % 4 !== 0 && w > ind.at(-1)!) && !(lead && w > ind.at(-1)!)) {
      if (out.length) out.push({ t: 'nl', v: '', line });
      if (w > ind.at(-1)!) {
        ind.push(w);
        out.push({ t: 'in', v: '', line });
      }
      while (w < ind.at(-1)!) {
        ind.pop();
        out.push({ t: 'out', v: '', line });
      }
      if (w !== ind.at(-1)) throw new ScriptError('들여쓰기가 맞지 않습니다', line);
    }
    while (i < raw.length) {
      const c = raw[i];
      if (c === ' ' || c === '\t') {
        i++;
        continue;
      }
      if (raw.startsWith('//', i)) break;
      let m = /^(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?/.exec(raw.slice(i));
      if (m) {
        out.push({ t: 'num', v: m[0], line });
        i += m[0].length;
        continue;
      }
      m = /^#[0-9a-fA-F]{6}([0-9a-fA-F]{2})?/.exec(raw.slice(i));
      if (m) {
        out.push({ t: 'color', v: m[0], line });
        i += m[0].length;
        continue;
      }
      m = /^[A-Za-z_\u3131-\uD79D][\w\u3131-\uD79D]*(\.[A-Za-z_]\w*)*/.exec(raw.slice(i));
      if (m) {
        out.push({ t: 'id', v: m[0], line });
        i += m[0].length;
        continue;
      }
      if (c === '"' || c === "'") {
        let s = '';
        i++;
        while (i < raw.length && raw[i] !== c) {
          if (raw[i] === '\\') {
            i++;
            s += raw[i] === 'n' ? '\n' : (raw[i] ?? '');
          } else s += raw[i];
          i++;
        }
        if (i >= raw.length) throw new ScriptError('따옴표가 닫히지 않았습니다', line);
        i++;
        out.push({ t: 'str', v: s, line });
        continue;
      }
      const op = OPS.find((o) => raw.startsWith(o, i));
      if (!op) throw new ScriptError(`알 수 없는 문자 "${c}"`, line);
      if ('(['.includes(op)) depth++;
      if (')]'.includes(op)) depth = Math.max(0, depth - 1);
      out.push({ t: 'op', v: op, line });
      i += op.length;
    }
  });
  const line = lines.length;
  out.push({ t: 'nl', v: '', line });
  while (ind.length > 1) {
    ind.pop();
    out.push({ t: 'out', v: '', line });
  }
  out.push({ t: 'eof', v: '', line });
  return out;
}

// ── 문법 분석 ─────────────────────────────────────────────────────────
type Arg = { name?: string; e: Ex };
type Ex = { line: number } & (
  | { k: 'num'; v: number }
  | { k: 'str'; v: string }
  | { k: 'bool'; v: boolean }
  | { k: 'color'; v: string }
  | { k: 'id'; v: string }
  | { k: 'call'; f: string; a: Arg[] }
  | { k: 'hist'; e: Ex; n: Ex }
  | { k: 'un'; op: string; e: Ex }
  | { k: 'bin'; op: string; a: Ex; b: Ex }
  | { k: 'cond'; c: Ex; a: Ex; b: Ex }
  | { k: 'tuple'; v: Ex[] }
  | { k: 'if'; c: Ex; a: St[]; b?: St[] }
  | { k: 'switch'; on?: Ex; w: { c?: Ex; b: St[] }[] }
  | { k: 'for'; v: string; a: Ex; b: Ex; s?: Ex; body: St[] }
  | { k: 'while'; c: Ex; body: St[] }
);
type St = { line: number } & (
  | { k: 'let'; names: string[]; e: Ex; once: boolean }
  | { k: 'set'; name: string; op: string; e: Ex }
  | { k: 'fn'; name: string; p: { name: string; def?: Ex }[]; body: St[] }
  | { k: 'ex'; e: Ex }
  | { k: 'break' }
  | { k: 'continue' }
);
const TYPES = new Set(['int', 'float', 'bool', 'string', 'color', 'series', 'simple', 'const', 'input']);
const PREC: Record<string, number> = {
  or: 1,
  and: 2,
  '==': 3,
  '!=': 3,
  '<': 4,
  '>': 4,
  '<=': 4,
  '>=': 4,
  '+': 5,
  '-': 5,
  '*': 6,
  '/': 6,
  '%': 6,
};

function parse(toks: Tok[]): St[] {
  let p = 0,
    deep = 0;
  const cur = () => toks[p],
    is = (v: string, t = 'op') => cur().t === t && cur().v === v;
  const fail = (m: string): never => {
    throw new ScriptError(m, cur().line);
  };
  const eat = (v: string) => {
    if (!is(v)) fail(`"${v}"가 와야 하는데 "${cur().v || '줄 끝'}"가 있습니다`);
    p++;
  };
  const skip = () => {
    while (cur().t === 'nl') p++;
  };
  function block(): St[] {
    if (cur().t !== 'nl') return [stmt()];
    skip();
    if (cur().t !== 'in') fail('들여쓴 내용이 있어야 합니다');
    p++;
    const out: St[] = [];
    for (skip(); cur().t !== 'out' && cur().t !== 'eof'; skip()) {
      out.push(stmt());
      ended();
    }
    if (cur().t === 'out') p++;
    return out;
  }
  /** 문장은 줄 끝이나 들여쓴 묶음의 끝에서만 끝난다 */
  function ended() {
    if (cur().t !== 'nl' && cur().t !== 'eof' && cur().t !== 'out' && toks[p - 1].t !== 'out')
      fail(`줄 끝이 와야 하는데 "${cur().v}"가 있습니다`);
  }
  function stmt(): St {
    const line = cur().line;
    if (++deep > 200) fail('너무 깊게 중첩됐습니다');
    try {
      if (is('break', 'id')) {
        p++;
        return { k: 'break', line };
      }
      if (is('continue', 'id')) {
        p++;
        return { k: 'continue', line };
      }
      if (is('[')) {
        // [a, b] = f()
        const s = p;
        p++;
        const names: string[] = [];
        while (cur().t === 'id') {
          names.push(cur().v);
          p++;
          if (is(',')) p++;
        }
        if (is(']') && toks[p + 1].t === 'op' && toks[p + 1].v === '=') {
          p += 2;
          return { k: 'let', names, e: expr(), once: false, line };
        }
        p = s;
      }
      let q = p,
        once = false;
      while (
        toks[q].t === 'id' &&
        (TYPES.has(toks[q].v) || toks[q].v === 'var' || toks[q].v === 'varip') &&
        toks[q + 1].t === 'id'
      ) {
        once ||= toks[q].v.startsWith('var');
        q++;
      }
      if (toks[q].t === 'id' && toks[q + 1].t === 'op') {
        const n = toks[q].v,
          o = toks[q + 1].v;
        if (o === '=') {
          p = q + 2;
          return { k: 'let', names: [n], e: expr(), once, line };
        }
        if (q === p && [':=', '+=', '-=', '*=', '/=', '%='].includes(o)) {
          p += 2;
          return { k: 'set', name: n, op: o, e: expr(), line };
        }
        if (q === p && o === '(') {
          // 함수 정의인지 확인
          let z = p + 2,
            d = 1;
          while (d && toks[z].t !== 'eof') {
            if (toks[z].t === 'op') {
              if ('(['.includes(toks[z].v)) d++;
              else if (')]'.includes(toks[z].v)) d--;
            }
            z++;
          }
          if (toks[z].t === 'op' && toks[z].v === '=>') {
            p += 2;
            const ps: { name: string; def?: Ex }[] = [];
            while (!is(')')) {
              while (cur().t === 'id' && TYPES.has(cur().v) && toks[p + 1].t === 'id') p++;
              const name = cur().v;
              if (cur().t !== 'id') fail('매개변수 이름이 필요합니다');
              p++;
              let def: Ex | undefined;
              if (is('=')) {
                p++;
                def = expr();
              }
              ps.push({ name, def });
              if (is(',')) p++;
            }
            p = z + 1;
            return { k: 'fn', name: n, p: ps, body: block(), line };
          }
        }
      }
      return { k: 'ex', e: expr(), line };
    } finally {
      deep--;
    }
  }
  function expr(): Ex {
    const line = cur().line;
    if (cur().t === 'id')
      switch (cur().v) {
        case 'if': {
          p++;
          const c = tern(),
            a = block();
          let b: St[] | undefined;
          const s = p;
          skip();
          if (is('else', 'id')) {
            p++;
            b = is('if', 'id') ? [{ k: 'ex', e: expr(), line: cur().line }] : block();
          } else p = s;
          return { k: 'if', c, a, b, line };
        }
        case 'for': {
          p++;
          const v = cur().v;
          p++;
          eat('=');
          const a = tern();
          if (!is('to', 'id')) fail('for 문에는 "to"가 필요합니다');
          p++;
          const b = tern();
          let s: Ex | undefined;
          if (is('by', 'id')) {
            p++;
            s = tern();
          }
          return { k: 'for', v, a, b, s, body: block(), line };
        }
        case 'while': {
          p++;
          const c = tern();
          return { k: 'while', c, body: block(), line };
        }
        case 'switch': {
          p++;
          const on = cur().t === 'nl' ? undefined : tern(),
            w: { c?: Ex; b: St[] }[] = [];
          skip();
          if (cur().t !== 'in') fail('switch 아래에 들여쓴 내용이 필요합니다');
          p++;
          for (skip(); cur().t !== 'out' && cur().t !== 'eof'; skip()) {
            const c = is('=>') ? undefined : tern();
            eat('=>');
            w.push({ c, b: block() });
          }
          if (cur().t === 'out') p++;
          return { k: 'switch', on, w, line };
        }
      }
    return tern();
  }
  function tern(): Ex {
    const line = cur().line,
      c = bin(0);
    if (!is('?')) return c;
    p++;
    const a = tern();
    eat(':');
    return { k: 'cond', c, a, b: tern(), line };
  }
  function bin(m: number): Ex {
    if (++deep > 300) fail('수식이 너무 깊습니다');
    let a = un();
    for (;;) {
      const t = cur(),
        o = t.v,
        pr = t.t === 'op' || (t.t === 'id' && (o === 'and' || o === 'or')) ? PREC[o] : 0;
      if (!pr || pr <= m) break;
      p++;
      a = { k: 'bin', op: o, a, b: bin(pr), line: t.line };
    }
    deep--;
    return a;
  }
  function un(): Ex {
    const line = cur().line;
    if (is('-') || is('+') || is('not', 'id')) {
      const op = cur().v;
      p++;
      return { k: 'un', op, e: op === 'not' ? bin(2) : un(), line };
    }
    return post();
  }
  function post(): Ex {
    const t = cur(),
      line = t.line;
    let e: Ex;
    p++;
    if (t.t === 'num') e = { k: 'num', v: +t.v, line };
    else if (t.t === 'str') e = { k: 'str', v: t.v, line };
    else if (t.t === 'color') e = { k: 'color', v: t.v, line };
    else if (t.t === 'op' && t.v === '(') {
      e = tern();
      eat(')');
    } else if (t.t === 'op' && t.v === '[') {
      const v: Ex[] = [];
      while (!is(']')) {
        v.push(tern());
        if (is(',')) p++;
        else if (!is(']')) fail('"]"가 필요합니다');
      }
      p++;
      e = { k: 'tuple', v, line };
    } else if (t.t === 'id') {
      if (t.v === 'true' || t.v === 'false') e = { k: 'bool', v: t.v === 'true', line };
      else if (is('(')) {
        p++;
        const a: Arg[] = [];
        while (!is(')')) {
          if (cur().t === 'eof') fail('괄호가 닫히지 않았습니다');
          let name: string | undefined;
          if (cur().t === 'id' && toks[p + 1].t === 'op' && toks[p + 1].v === '=') {
            name = cur().v;
            p += 2;
          }
          a.push({ name, e: tern() });
          if (is(',')) p++;
          else if (!is(')')) fail(`")"가 필요한데 "${cur().v}"가 있습니다`);
        }
        p++;
        e = { k: 'call', f: t.v, a, line };
      } else e = { k: 'id', v: t.v, line };
    } else {
      p--;
      return fail(`여기에 값이 와야 합니다 ("${t.v || '줄 끝'}")`);
    }
    while (is('[')) {
      p++;
      const n = tern();
      eat(']');
      e = { k: 'hist', e, n, line };
    }
    return e;
  }
  const out: St[] = [];
  for (skip(); cur().t !== 'eof'; skip()) {
    out.push(stmt());
    ended();
    if (cur().t === 'out') p++;
  }
  return out;
}

// ── 실행 ──────────────────────────────────────────────────────────────
type Fn = () => any;
interface Slot {
  v: any;
  h: any[] | null;
}
type Env = Map<string, Slot | { fn: Extract<St, { k: 'fn' }>; env: Env }>;
export interface PlotOut {
  title: string;
  kind: string;
  color: string;
  colors?: (string | null)[];
  width: number;
  values: Float64Array;
  overlay: boolean;
}
export interface InputOut {
  id: string;
  title: string;
  type: string;
  def: any;
  min?: number;
  max?: number;
  step?: number;
  options?: any[];
}
export interface MarkOut {
  bar: number;
  text: string;
  above: boolean;
  color: string;
  shape: string;
}
export interface ScriptResult {
  title: string;
  overlay: boolean;
  strategy: boolean;
  plots: PlotOut[];
  hlines: { price: number; color: string; title: string }[];
  marks: MarkOut[];
  bg: (string | null)[];
  inputs: InputOut[];
  alerts: { title: string; bars: number[] }[];
  last: any;
  warnings: string[];
  trades: Trade[];
  openTrades: Trade[];
  equity: number[];
  fills: { bar: number; price: number; dir: 1 | -1; id: string }[];
  report?: Report;
  settings?: Settings;
}
export interface RunOpts {
  inputs?: Record<string, any>;
  cal?: Calendar;
  settings?: Partial<Settings>;
  budget?: number;
  tick?: number;
  lot?: number;
}
const COLORS: Record<string, string> = {
  red: '#c8503f',
  green: '#2f8f5b',
  blue: '#2f74b5',
  orange: '#c98a1b',
  yellow: '#c9b01b',
  purple: '#9a4f8f',
  teal: '#1f8a8a',
  white: '#ffffff',
  black: '#000000',
  gray: '#7d8b8f',
  silver: '#b4bec0',
  lime: '#4bb36b',
  aqua: '#35a7b8',
  navy: '#2b4a7a',
  maroon: '#8a3a30',
  olive: '#83852f',
  fuchsia: '#b8509f',
};
const isNa = (x: any) => x === undefined || x === null || (typeof x === 'number' && x !== x);
const BRK = { k: 'break' },
  CNT = { k: 'continue' };

export function runScript(source: string, bars: Bars, opt: RunOpts = {}): ScriptResult {
  if (source.length > 200000) throw new ScriptError('스크립트가 너무 깁니다', 0);
  const ast = parse(lex(source)),
    N = bars.c.length,
    cal = opt.cal ?? calendars.us;
  let i = 0,
    budget = opt.budget ?? 3e8,
    broker: Broker | null = null,
    stratSet: Partial<Settings> = {};
  const spend = (n: number, line: number) => {
    if ((budget -= n) < 0)
      throw new ScriptError('계산이 너무 오래 걸려 멈췄습니다. 반복 횟수나 기간을 줄여 주세요.', line);
  };
  const slots: Slot[] = [],
    R: ScriptResult = {
      title: '',
      overlay: false,
      strategy: false,
      plots: [],
      hlines: [],
      marks: [],
      bg: [],
      inputs: [],
      alerts: [],
      last: undefined,
      warnings: [],
      trades: [],
      openTrades: [],
      equity: [],
      fills: [],
    };
  const warn = (m: string) => {
    if (!R.warnings.includes(m)) R.warnings.push(m);
  };
  const slot = (hist = true): Slot => {
    const s: Slot = { v: NaN, h: hist ? [] : null };
    slots.push(s);
    return s;
  };
  const B: Record<string, ArrayLike<number>> = {
    open: bars.o,
    high: bars.h,
    low: bars.l,
    close: bars.c,
    volume: bars.v,
  };
  const der = (f: (i: number) => number) => {
    const o = new Float64Array(N);
    for (let q = 0; q < N; q++) o[q] = f(q);
    return o;
  };
  B.hl2 = der((q) => (bars.h[q] + bars.l[q]) / 2);
  B.hlc3 = der((q) => (bars.h[q] + bars.l[q] + bars.c[q]) / 3);
  B.ohlc4 = der((q) => (bars.o[q] + bars.h[q] + bars.l[q] + bars.c[q]) / 4);
  B.hlcc4 = der((q) => (bars.h[q] + bars.l[q] + 2 * bars.c[q]) / 4);
  B['ta.tr'] = der((q) =>
    q
      ? Math.max(bars.h[q] - bars.l[q], Math.abs(bars.h[q] - bars.c[q - 1]), Math.abs(bars.l[q] - bars.c[q - 1]))
      : bars.h[q] - bars.l[q],
  );
  const local = (q: number) => new Date(cal.dayOf(bars.t[q]) * 864e5);
  const VAR: Record<string, Fn> = {
    na: () => NaN,
    bar_index: () => i,
    last_bar_index: () => N - 1,
    time: () => bars.t[i] * 1000,
    year: () => local(i).getUTCFullYear(),
    month: () => local(i).getUTCMonth() + 1,
    dayofmonth: () => local(i).getUTCDate(),
    dayofweek: () => local(i).getUTCDay() + 1,
    'barstate.islast': () => i === N - 1,
    'barstate.isfirst': () => i === 0,
    'barstate.isconfirmed': () => true,
    'syminfo.mintick': () => opt.tick ?? 0.01,
    'math.pi': () => Math.PI,
    'math.e': () => Math.E,
    'strategy.long': () => 1,
    'strategy.short': () => -1,
    'strategy.position_size': () => broker?.size ?? 0,
    'strategy.position_avg_price': () => broker?.avg ?? NaN,
    'strategy.equity': () => broker?.equityAt(bars.c[i]) ?? NaN,
    'strategy.initial_capital': () => broker?.s.capital ?? NaN,
    'strategy.opentrades': () => broker?.open.length ?? 0,
    'strategy.closedtrades': () => broker?.closed.length ?? 0,
    'strategy.netprofit': () => broker?.closed.reduce((a, t) => a + t.pnl, 0) ?? 0,
    'strategy.openprofit': () => broker?.openPnl(bars.c[i]) ?? 0,
  };
  for (const [k, v] of Object.entries({
    'strategy.percent_of_equity': 'percent',
    'strategy.fixed': 'fixed',
    'strategy.cash': 'cash',
    'strategy.commission.percent': 'percent',
    'strategy.commission.cash_per_order': 'order',
    'strategy.commission.cash_per_contract': 'contract',
  }))
    VAR[k] = () => v;
  for (const k of [
    'plot.style_line',
    'plot.style_histogram',
    'plot.style_columns',
    'plot.style_circles',
    'plot.style_cross',
    'plot.style_area',
    'plot.style_stepline',
    'plot.style_linebr',
    'shape.triangleup',
    'shape.triangledown',
    'shape.arrowup',
    'shape.arrowdown',
    'shape.circle',
    'shape.labelup',
    'shape.labeldown',
    'shape.cross',
    'shape.xcross',
    'shape.diamond',
    'shape.square',
    'shape.flag',
    'location.abovebar',
    'location.belowbar',
    'location.top',
    'location.bottom',
    'location.absolute',
    'size.tiny',
    'size.small',
    'size.normal',
    'size.large',
    'size.huge',
    'size.auto',
    'hline.style_dashed',
    'hline.style_dotted',
    'hline.style_solid',
    'format.price',
    'format.volume',
    'format.percent',
    'scale.right',
    'scale.left',
    'display.all',
    'display.none',
    'alert.freq_once_per_bar',
    'alert.freq_once_per_bar_close',
    'alert.freq_all',
  ])
    VAR[k] = () => k.split('.').pop()!.replace('style_', '');
  for (const [k, v] of Object.entries(COLORS)) VAR[`color.${k}`] = () => v;

  /** 매 봉 인수를 모아 두는 줄 */
  const roll = (f: Fn) => {
    const a: number[] = [];
    return () => {
      const v = f();
      a.push(typeof v === 'number' ? v : v === true ? 1 : v === false ? 0 : NaN);
      return a;
    };
  };
  const win =
    (f: (s: number[], n: number, e: number) => number, cost = true) =>
    (a: Fn[], line: number): Fn => {
      const s = roll(a[0]),
        n = a[1];
      return () => {
        const x = s(),
          k = Math.floor(n());
        if (!(k > 0)) throw new ScriptError('기간은 1 이상이어야 합니다', line);
        if (cost) spend(k, line);
        return x.length < k ? NaN : f(x, k, x.length);
      };
    };
  const every = (s: number[], n: number, e: number) => {
    for (let q = e - n; q < e; q++) if (s[q] !== s[q]) return false;
    return true;
  };
  const avg = (s: number[], n: number, e: number) => {
    if (!every(s, n, e)) return NaN;
    let q = 0;
    for (let j = e - n; j < e; j++) q += s[j];
    return q / n;
  };
  const smoother =
    (al: (n: number) => number) =>
    (a: Fn[], _line?: number): Fn => {
      const s = roll(a[0]);
      let v = NaN;
      return () => {
        const x = s(),
          n = Math.floor(a[1]()),
          c = x[x.length - 1];
        if (v !== v) return (v = x.length < n ? NaN : avg(x, n, x.length));
        if (c === c) v += al(n) * (c - v);
        return v;
      };
    };
  const ema = smoother((n) => 2 / (n + 1)),
    rma = smoother((n) => 1 / n),
    sma = win(avg);
  const sd = win((s, n, e) => {
    const m = avg(s, n, e);
    if (m !== m) return NaN;
    let q = 0;
    for (let j = e - n; j < e; j++) q += (s[j] - m) ** 2;
    return Math.sqrt(q / n);
  });
  const wma = win((s, n, e) => {
    if (!every(s, n, e)) return NaN;
    let q = 0;
    for (let j = 0; j < n; j++) q += s[e - 1 - j] * (n - j);
    return q / ((n * (n + 1)) / 2);
  });
  const hi = win((s, n, e) => {
      let q = -Infinity;
      for (let j = e - n; j < e; j++) q = s[j] > q ? s[j] : q;
      return q === -Infinity ? NaN : q;
    }),
    lo = win((s, n, e) => {
      let q = Infinity;
      for (let j = e - n; j < e; j++) q = s[j] < q ? s[j] : q;
      return q === Infinity ? NaN : q;
    });
  const at = (k: string): Fn => {
    const s = B[k];
    return () => s[i];
  };
  const pre =
    (f: (n: number, ...r: number[]) => Record<string, ArrayLike<number>> | ArrayLike<number>) =>
    (a: Fn[]): Fn => {
      let r: any;
      return () => {
        r ??= f(a[0]?.() ?? NaN, ...a.slice(1).map((x) => x()));
        return ArrayBuffer.isView(r) ? (r as any)[i] : r;
      };
    };
  const crossed =
    (up: boolean | null) =>
    (a: Fn[]): Fn => {
      const x = roll(a[0]),
        y = roll(a[1]);
      return () => {
        const p = x(),
          q = y(),
          e = p.length - 1;
        if (e < 1) return false;
        const u = p[e] > q[e] && p[e - 1] <= q[e - 1],
          d = p[e] < q[e] && p[e - 1] >= q[e - 1];
        return up === null ? u || d : up ? u : d;
      };
    };
  const rsi = (a: Fn[]): Fn => {
    const s = roll(a[0]);
    let d = NaN;
    const U = rma([() => Math.max(d, 0), a[1]], 0),
      D = rma([() => Math.max(-d, 0), a[1]], 0);
    return () => {
      const x = s();
      d = x.length > 1 ? x[x.length - 1] - x[x.length - 2] : NaN;
      const u = U(),
        w = D();
      return u !== u ? NaN : w === 0 ? (u === 0 ? 50 : 100) : 100 - 100 / (1 + u / w);
    };
  };
  const atr = (a: Fn[]) => rma([at('ta.tr'), a[0]], 0);
  const pivot =
    (up: boolean) =>
    (a0: Fn[]): Fn => {
      const a = a0.length > 2 ? a0 : [at(up ? 'high' : 'low'), ...a0],
        s = roll(a[0]);
      return () => {
        const x = s(),
          l = a[1](),
          r = a[2](),
          c = x.length - 1 - r;
        if (c < l) return NaN;
        for (let j = c - l; j <= c + r; j++)
          if (j !== c && (up ? x[j] > x[c] || (j > c && x[j] === x[c]) : x[j] < x[c] || (j > c && x[j] === x[c])))
            return NaN;
        return x[c];
      };
    };
  type Mk = (a: Fn[], line: number) => Fn;
  const TA: Record<string, [string[], Mk]> = {
    sma: [['source', 'length'], sma],
    ema: [['source', 'length'], ema],
    rma: [['source', 'length'], rma],
    wma: [['source', 'length'], wma],
    stdev: [['source', 'length'], sd],
    variance: [
      ['source', 'length'],
      (a, l) => {
        const s = sd(a, l);
        return () => s() ** 2;
      },
    ],
    vwma: [
      ['source', 'length'],
      (a, l) => {
        const x = sma([() => a[0]() * bars.v[i], a[1]], l),
          v = sma([at('volume'), a[1]], l);
        return () => x() / v();
      },
    ],
    hma: [
      ['source', 'length'],
      (a, l) => {
        let c = NaN;
        const s: Fn = () => c,
          p = wma([s, () => Math.max(1, Math.floor(a[1]() / 2))], l),
          q = wma([s, a[1]], l);
        let d = NaN;
        const r = wma([() => d, () => Math.max(1, Math.floor(Math.sqrt(a[1]())))], l);
        return () => {
          c = a[0]();
          const x = p(),
            y = q();
          d = 2 * x - y;
          return r();
        };
      },
    ],
    highest: [['source', 'length'], (a, l) => hi(a.length > 1 ? a : [at('high'), a[0]], l)],
    lowest: [['source', 'length'], (a, l) => lo(a.length > 1 ? a : [at('low'), a[0]], l)],
    highestbars: [
      ['source', 'length'],
      (a) => {
        const s = roll(a[0]);
        return () => {
          const x = s(),
            n = a[1](),
            e = x.length;
          if (e < n) return NaN;
          let q = e - 1;
          for (let j = e - 1; j >= e - n; j--) if (x[j] > x[q]) q = j;
          return q - e + 1;
        };
      },
    ],
    lowestbars: [
      ['source', 'length'],
      (a) => {
        const s = roll(a[0]);
        return () => {
          const x = s(),
            n = a[1](),
            e = x.length;
          if (e < n) return NaN;
          let q = e - 1;
          for (let j = e - 1; j >= e - n; j--) if (x[j] < x[q]) q = j;
          return q - e + 1;
        };
      },
    ],
    rsi: [['source', 'length'], rsi],
    atr: [['length'], atr],
    tr: [['handle_na'], () => at('ta.tr')],
    macd: [
      ['source', 'fastlen', 'slowlen', 'siglen'],
      (a) => {
        let c = NaN,
          m = NaN;
        const f = ema([() => c, a[1]], 0),
          s = ema([() => c, a[2]], 0),
          g = ema([() => m, a[3]], 0);
        return () => {
          c = a[0]();
          const x = f(),
            y = s();
          m = x - y;
          const q = g();
          return [m, q, m - q];
        };
      },
    ],
    bb: [
      ['series', 'length', 'mult'],
      (a, l) => {
        let c = NaN;
        const m = sma([() => c, a[1]], l),
          d = sd([() => c, a[1]], l);
        return () => {
          c = a[0]();
          const x = m(),
            y = d() * a[2]();
          return [x, x + y, x - y];
        };
      },
    ],
    stoch: [
      ['source', 'high', 'low', 'length'],
      (a, l) => {
        const h = hi([a[1], a[3]], l),
          w = lo([a[2], a[3]], l);
        return () => {
          const x = h(),
            y = w();
          return x === y ? 50 : (100 * (a[0]() - y)) / (x - y);
        };
      },
    ],
    cci: [
      ['source', 'length'],
      win((s, n, e) => {
        const m = avg(s, n, e);
        let d = 0;
        for (let j = e - n; j < e; j++) d += Math.abs(s[j] - m);
        return d ? (s[e - 1] - m) / ((0.015 * d) / n) : 0;
      }),
    ],
    mom: [['source', 'length'], win((s, n, e) => (e > n ? s[e - 1] - s[e - 1 - n] : NaN), false)],
    roc: [
      ['source', 'length'],
      win((s, n, e) => (e > n ? (100 * (s[e - 1] - s[e - 1 - n])) / s[e - 1 - n] : NaN), false),
    ],
    change: [
      ['source', 'length'],
      (a, l) => win((s, n, e) => (e > n ? s[e - 1] - s[e - 1 - n] : NaN), false)([a[0], a[1] ?? (() => 1)], l),
    ],
    linreg: [
      ['source', 'length', 'offset'],
      (a, l) =>
        win((s, n, e) => {
          let x = 0,
            y = 0,
            xy = 0,
            xx = 0;
          for (let j = 0; j < n; j++) {
            const v = s[e - n + j];
            x += j;
            y += v;
            xy += j * v;
            xx += j * j;
          }
          const m = (n * xy - x * y) / (n * xx - x * x);
          return (y - m * x) / n + m * (n - 1 - (a[2]?.() ?? 0));
        })(a, l),
    ],
    median: [
      ['source', 'length'],
      win((s, n, e) => {
        const q = s.slice(e - n, e).sort((x, y) => x - y);
        return n % 2 ? q[(n - 1) / 2] : (q[n / 2 - 1] + q[n / 2]) / 2;
      }),
    ],
    percentrank: [
      ['source', 'length'],
      win((s, n, e) => {
        if (e <= n) return NaN;
        let c = 0;
        for (let j = e - 1 - n; j < e - 1; j++) if (s[j] <= s[e - 1]) c++;
        return (100 * c) / n;
      }),
    ],
    crossover: [['source1', 'source2'], crossed(true)],
    crossunder: [['source1', 'source2'], crossed(false)],
    cross: [['source1', 'source2'], crossed(null)],
    rising: [
      ['source', 'length'],
      win((s, n, e) => {
        if (e <= n) return 0;
        for (let j = e - n; j < e; j++) if (!(s[e - 1] > s[j - 1])) return 0;
        return 1;
      }),
    ],
    falling: [
      ['source', 'length'],
      win((s, n, e) => {
        if (e <= n) return 0;
        for (let j = e - n; j < e; j++) if (!(s[e - 1] < s[j - 1])) return 0;
        return 1;
      }),
    ],
    barssince: [
      ['condition'],
      (a) => {
        let n = NaN;
        return () => (n = a[0]() ? 0 : n + 1);
      },
    ],
    valuewhen: [
      ['condition', 'source', 'occurrence'],
      (a) => {
        const v: any[] = [];
        return () => {
          const x = a[1]();
          if (a[0]()) v.push(x);
          return v[v.length - 1 - (a[2]?.() ?? 0)] ?? NaN;
        };
      },
    ],
    cum: [
      ['source'],
      (a) => {
        let s = 0;
        return () => {
          const v = a[0]();
          if (v === v) s += +v;
          return s;
        };
      },
    ],
    pivothigh: [['source', 'leftbars', 'rightbars'], pivot(true)],
    pivotlow: [['source', 'leftbars', 'rightbars'], pivot(false)],
    supertrend: [
      ['factor', 'atrPeriod'],
      (a) => {
        let r: ReturnType<typeof stOf>;
        return () => {
          r ??= stOf(bars, a[1](), a[0]());
          return [r.line[i], r.dir[i]];
        };
      },
    ],
    sar: [['start', 'inc', 'max'], pre((s, n, m) => sarOf(bars, s, n, m))],
    dmi: [
      ['diLength', 'adxSmoothing'],
      (a) => {
        let u = NaN,
          d = NaN,
          x = NaN;
        const T = rma([() => (i ? B['ta.tr'][i] : NaN), a[0]], 0),
          U = rma([() => u, a[0]], 0),
          D = rma([() => d, a[0]], 0),
          X = rma([() => x, a[1]], 0);
        return () => {
          if (i) {
            const p = bars.h[i] - bars.h[i - 1],
              q = bars.l[i - 1] - bars.l[i];
            u = p > q && p > 0 ? p : 0;
            d = q > p && q > 0 ? q : 0;
          }
          const t = T(),
            p = (100 * U()) / t,
            q = (100 * D()) / t;
          x = p + q ? (100 * Math.abs(p - q)) / (p + q) : p !== p ? NaN : 0;
          return [p, q, X()];
        };
      },
    ],
    mfi: [
      ['series', 'length'],
      (a, l) => {
        const s = roll(a[0]);
        let u = 0,
          d = 0;
        const U = win(avg)([() => u, a[1]], l),
          D = win(avg)([() => d, a[1]], l);
        return () => {
          const x = s(),
            e = x.length - 1,
            m = x[e] * bars.v[i];
          u = e < 1 ? NaN : x[e] > x[e - 1] ? m : 0;
          d = e < 1 ? NaN : x[e] < x[e - 1] ? m : 0;
          const p = U(),
            q = D();
          return p + q ? (100 * p) / (p + q) : p !== p ? NaN : 50;
        };
      },
    ],
    vwap: [
      ['source'],
      (a) => {
        let v = 0,
          q = 0,
          k = NaN;
        return () => {
          const d = cal.dayOf(bars.t[i]);
          if (d !== k) {
            k = d;
            v = q = 0;
          }
          q += a[0]() * bars.v[i];
          v += bars.v[i];
          return v ? q / v : NaN;
        };
      },
    ],
  };
  TA.obv = [
    [],
    () => {
      let s = 0;
      return () => (s += i ? Math.sign(bars.c[i] - bars.c[i - 1]) * bars.v[i] : 0);
    },
  ];
  const M: Record<string, (...a: number[]) => number> = {
    abs: Math.abs,
    max: (...a) => (a.some((x) => x !== x) ? NaN : Math.max(...a)),
    min: (...a) => (a.some((x) => x !== x) ? NaN : Math.min(...a)),
    floor: Math.floor,
    ceil: Math.ceil,
    sqrt: Math.sqrt,
    pow: Math.pow,
    exp: Math.exp,
    log: Math.log,
    log10: Math.log10,
    sign: Math.sign,
    sin: Math.sin,
    cos: Math.cos,
    tan: Math.tan,
    asin: Math.asin,
    acos: Math.acos,
    atan: Math.atan,
    avg: (...a) => a.reduce((x, y) => x + y, 0) / a.length,
    round: (x, d = 0) => {
      const k = 10 ** d;
      return Math.round(x * k) / k;
    },
    round_to_mintick: (x) => {
      const t = opt.tick ?? 0.01;
      return Math.round(x / t) * t;
    },
  };
  const strOf = (x: any, f?: string): string => {
    if (isNa(x)) return '없음';
    if (typeof x !== 'number') return String(x);
    const m = /^#*0?(?:\.([0#]+))?$/.exec(f ?? '');
    if (m) return x.toFixed(m[1]?.length ?? 0);
    return String(+x.toFixed(6));
  };
  const truth = (x: any) => x === true || (typeof x === 'number' && x === x && x !== 0);

  const find = (env: Env, n: string) => env.get(n);
  function compile(e: Ex, env: Env): Fn {
    const line = e.line;
    switch (e.k) {
      case 'num':
      case 'bool':
      case 'color':
      case 'str': {
        const v = e.v;
        return () => v;
      }
      case 'id': {
        const s = find(env, e.v);
        if (s && 'v' in s) return () => s.v;
        if (B[e.v]) return at(e.v);
        if (VAR[e.v]) return VAR[e.v];
        if (e.v === 'ta.obv') return TA.obv[1]([], line);
        if (e.v === 'ta.vwap') return TA.vwap[1]([at('hlc3')], line);
        throw new ScriptError(`"${e.v}"를 찾을 수 없습니다`, line);
      }
      case 'tuple': {
        const f = e.v.map((x) => compile(x, env));
        return () => f.map((x) => x());
      }
      case 'un': {
        const f = compile(e.e, env);
        return e.op === '-' ? () => -f() : e.op === '+' ? f : () => !truth(f());
      }
      case 'cond': {
        const c = compile(e.c, env),
          a = compile(e.a, env),
          b = compile(e.b, env);
        return () => {
          const x = a(),
            y = b();
          return truth(c()) ? x : y;
        };
      } // 두 갈래를 모두 계산해 지표 상태가 끊기지 않게 한다
      case 'bin': {
        const a = compile(e.a, env),
          b = compile(e.b, env);
        switch (e.op) {
          case '+':
            return () => {
              const x = a(),
                y = b();
              return typeof x === 'string' || typeof y === 'string' ? strOf(x) + strOf(y) : x + y;
            };
          case '-':
            return () => a() - b();
          case '*':
            return () => a() * b();
          case '/':
            return () => {
              const x = a(),
                y = b();
              return y === 0 ? NaN : x / y;
            };
          case '%':
            return () => {
              const x = a(),
                y = b();
              return y === 0 ? NaN : x % y;
            };
          case '<':
            return () => a() < b();
          case '>':
            return () => a() > b();
          case '<=':
            return () => a() <= b();
          case '>=':
            return () => a() >= b();
          case '==':
            return () => {
              const x = a(),
                y = b();
              return !isNa(x) && !isNa(y) && x === y;
            };
          case '!=':
            return () => {
              const x = a(),
                y = b();
              return !isNa(x) && !isNa(y) && x !== y;
            };
          case 'and':
            return () => {
              const x = truth(a()),
                y = truth(b());
              return x && y;
            };
          default:
            return () => {
              const x = truth(a()),
                y = truth(b());
              return x || y;
            };
        }
      }
      case 'hist': {
        const n = compile(e.n, env),
          off = () => {
            const q = n();
            if (q < 0) throw new ScriptError('미래 봉은 볼 수 없습니다 (음수 인덱스)', line);
            return Math.floor(q);
          };
        if (e.e.k === 'id') {
          const nm = e.e.v,
            s = find(env, nm);
          if (s && 'v' in s && s.h) {
            const h = s.h;
            return () => {
              const q = off();
              return q === 0 ? s.v : (h[h.length - q] ?? NaN);
            };
          }
          if (!s && B[nm]) {
            const a = B[nm];
            return () => {
              const q = i - off();
              return q >= 0 ? a[q] : NaN;
            };
          }
        }
        const f = compile(e.e, env),
          h: any[] = [];
        return () => {
          h[i] = f();
          return h[i - off()] ?? NaN;
        };
      }
      case 'if': {
        const c = compile(e.c, env),
          a = body(e.a, env),
          b = e.b ? body(e.b, env) : () => NaN;
        return () => (truth(c()) ? a() : b());
      }
      case 'switch': {
        const on = e.on && compile(e.on, env),
          w = e.w.map((x) => [x.c && compile(x.c, env), body(x.b, env)] as const);
        return () => {
          const v = on?.();
          for (const [c, b] of w) if (!c || (on ? c() === v : truth(c()))) return b();
          return NaN;
        };
      }
      case 'for':
      case 'while': {
        const inner: Env = new Map(env);
        let v: Slot | undefined;
        if (e.k === 'for') {
          v = slot(false);
          inner.set(e.v, v);
        }
        const b = body(e.body, inner);
        if (e.k === 'while') {
          const c = compile(e.c, env);
          return () => {
            let r: any = NaN;
            while (truth(c())) {
              spend(5, line);
              const x = b();
              if (x === BRK) break;
              if (x !== CNT) r = x;
            }
            return r;
          };
        }
        const a = compile(e.a, env),
          z = compile(e.b, env),
          st = e.s && compile(e.s, env);
        return () => {
          const from = a(),
            to = z(),
            s = Math.abs(st?.() ?? 1) * (from <= to ? 1 : -1);
          let r: any = NaN;
          if (!s || from !== from || to !== to) return r;
          for (let q = from; s > 0 ? q <= to : q >= to; q += s) {
            spend(5, line);
            v!.v = q;
            const x = b();
            if (x === BRK) break;
            if (x !== CNT) r = x;
          }
          return r;
        };
      }
      case 'call':
        return call(e, env);
    }
  }
  function body(st: St[], env: Env): Fn {
    const inner: Env = new Map(env),
      f = st.map((s) => stmt(s, inner));
    return () => {
      let r: any = NaN;
      for (const x of f) {
        r = x();
        if (r === BRK || r === CNT) return r;
      }
      return r;
    };
  }
  function stmt(s: St, env: Env): Fn {
    switch (s.k) {
      case 'break':
        return () => BRK;
      case 'continue':
        return () => CNT;
      case 'ex':
        return compile(s.e, env);
      case 'fn': {
        const own: Env = new Map(env),
          d = { fn: s, env: own };
        own.set(s.name, d);
        env.set(s.name, d);
        return () => NaN;
      }
      case 'let': {
        const f = compile(s.e, env),
          v = s.names.map(() => slot());
        s.names.forEach((n, q) => {
          if (n !== '_') env.set(n, v[q]);
        });
        if (s.names.length > 1)
          return () => {
            const r = f();
            if (!Array.isArray(r)) throw new ScriptError('여러 값을 돌려주는 함수가 아닙니다', s.line);
            v.forEach((x, q) => (x.v = r[q]));
            return r;
          };
        if (s.once) {
          let done = false;
          return () => {
            if (!done) {
              v[0].v = f();
              done = true;
            }
            return v[0].v;
          };
        }
        return () => (v[0].v = f());
      }
      case 'set': {
        const x = find(env, s.name);
        if (!x || !('v' in x)) throw new ScriptError(`"${s.name}"를 먼저 선언해야 합니다`, s.line);
        const f = compile(s.e, env);
        switch (s.op) {
          case ':=':
            return () => (x.v = f());
          case '+=':
            return () => (x.v = typeof x.v === 'string' ? x.v + strOf(f()) : x.v + f());
          case '-=':
            return () => (x.v -= f());
          case '*=':
            return () => (x.v *= f());
          case '/=':
            return () => (x.v /= f());
          default:
            return () => (x.v %= f());
        }
      }
    }
  }
  const pick = (e: Extract<Ex, { k: 'call' }>, names: string[], env: Env) => {
    const o: Record<string, Fn | undefined> = {};
    let q = 0;
    for (const a of e.a) o[a.name ?? names[q++] ?? `_${q}`] = compile(a.e, env);
    return o;
  };
  const live = new Set<string>();
  function call(e: Extract<Ex, { k: 'call' }>, env: Env): Fn {
    const { f, line } = e,
      user = find(env, f);
    if (user && 'fn' in user) {
      // 함수는 부르는 자리마다 따로 펼친다 → 자리마다 지표 상태가 독립적이다
      if (live.has(f)) throw new ScriptError('함수가 자기 자신을 부를 수 없습니다', line);
      const inner: Env = new Map(user.env),
        P = user.fn.p,
        a = pick(
          e,
          P.map((x) => x.name),
          env,
        ),
        S = P.map((x) => {
          const s = slot();
          inner.set(x.name, s);
          const g = a[x.name] ?? (x.def && compile(x.def, user.env));
          if (!g) throw new ScriptError(`${f}()에 "${x.name}" 값이 필요합니다`, line);
          return [s, g] as const;
        });
      live.add(f);
      const b = body(user.fn.body, inner);
      live.delete(f);
      return () => {
        for (const [s, g] of S) s.v = g();
        return b();
      };
    }
    const [ns, nm] = f.includes('.') ? [f.slice(0, f.indexOf('.')), f.slice(f.indexOf('.') + 1)] : ['', f];
    if (ns === 'ta' && Object.hasOwn(TA, nm)) {
      const [names, mk] = TA[nm],
        o = pick(e, names, env),
        a = names.map((n) => o[n]).filter((x): x is Fn => !!x);
      if (['pivothigh', 'pivotlow', 'highest', 'lowest'].includes(nm) && e.a.length < names.length)
        return mk(
          e.a.map((x) => compile(x.e, env)),
          line,
        );
      const need = names.filter(
        (n) => !['offset', 'occurrence', 'handle_na'].includes(n) && !(nm === 'change' && n === 'length'),
      );
      for (const n of need) if (!o[n]) throw new ScriptError(`${f}()에 "${n}" 값이 필요합니다`, line);
      return mk(a, line);
    }
    if (ns === 'math') {
      if (nm === 'sum')
        return win((s, n, x) => avg(s, n, x) * n)(
          e.a.map((x) => compile(x.e, env)),
          line,
        );
      const g = Object.hasOwn(M, nm) ? M[nm] : undefined;
      if (g) {
        const a = e.a.map((x) => compile(x.e, env));
        return () => g(...a.map((x) => +x()));
      }
    }
    if (ns === 'input' || f === 'input') {
      const o = pick(
          e,
          ['defval', 'title', nm === 'string' || nm === 'bool' ? 'options' : 'minval', 'maxval', 'step'],
          env,
        ),
        q = R.inputs.length,
        def = o.defval?.();
      const type =
          nm === 'input' ? (typeof def === 'boolean' ? 'bool' : typeof def === 'number' ? 'float' : 'string') : nm,
        title = String(o.title?.() ?? `입력 ${q + 1}`),
        id = `${q}:${title}`;
      if (type === 'source') {
        const k = e.a[0]?.e,
          dn = k?.k === 'id' ? k.v : 'close';
        R.inputs.push({ id, title, type, def: dn });
        const v = opt.inputs?.[id];
        return at(typeof v === 'string' && B[v] ? v : B[dn] ? dn : 'close');
      }
      const min = o.minval?.(),
        max = o.maxval?.();
      R.inputs.push({
        id,
        title,
        type,
        def,
        min,
        max,
        step: o.step?.(),
        options: Array.isArray(o.options?.()) ? o.options!() : undefined,
      });
      let v = opt.inputs?.[id] ?? def;
      if (type === 'int' || type === 'float') {
        v = Number(v);
        if (min !== undefined) v = Math.max(min, v);
        if (max !== undefined) v = Math.min(max, v);
        if (type === 'int') v = Math.round(v);
      }
      return () => v;
    }
    switch (f) {
      case 'indicator':
      case 'study':
      case 'strategy': {
        const o = pick(e, ['title', 'shorttitle', 'overlay'], env);
        R.title = String(o.title?.() ?? '이름 없는 스크립트');
        R.overlay = !!o.overlay?.();
        if (f === 'strategy') {
          R.strategy = true;
          const g = (k: string) => o[k]?.();
          stratSet = Object.fromEntries(
            Object.entries({
              capital: g('initial_capital'),
              qtyType: g('default_qty_type'),
              qty: g('default_qty_value'),
              commission: g('commission_value'),
              commissionType: g('commission_type'),
              slippage: g('slippage'),
              pyramiding: g('pyramiding'),
              onClose: g('process_orders_on_close'),
            }).filter(([, v]) => v !== undefined),
          );
          for (const k of ['calc_on_every_tick', 'calc_on_order_fills', 'use_bar_magnifier'])
            if (o[k]?.()) warn(`${k}는 지원하지 않습니다. 봉 마감에 한 번만 계산합니다.`);
        }
        return () => NaN;
      }
      case 'na': {
        const a = compile(e.a[0].e, env);
        return () => isNa(a());
      }
      case 'nz': {
        const a = compile(e.a[0].e, env),
          b = e.a[1] ? compile(e.a[1].e, env) : () => 0;
        return () => {
          const x = a(),
            y = b();
          return isNa(x) ? y : x;
        };
      }
      case 'fixnan': {
        const a = compile(e.a[0].e, env);
        let v: any = NaN;
        return () => {
          const x = a();
          if (!isNa(x)) v = x;
          return v;
        };
      }
      case 'int':
      case 'float':
      case 'bool': {
        const a = compile(e.a[0].e, env);
        return f === 'int' ? () => Math.trunc(a()) : f === 'bool' ? () => truth(a()) : () => +a();
      }
      case 'str.tostring': {
        const a = e.a.map((x) => compile(x.e, env));
        return () => strOf(a[0](), a[1]?.());
      }
      case 'color.new': {
        const a = e.a.map((x) => compile(x.e, env));
        return () => {
          const c = String(a[0]()).slice(0, 7),
            t = Math.min(100, Math.max(0, a[1]?.() ?? 0));
          return (
            c +
            Math.round((1 - t / 100) * 255)
              .toString(16)
              .padStart(2, '0')
          );
        };
      }
      case 'color.rgb': {
        const a = e.a.map((x) => compile(x.e, env));
        return () => {
          const h = (n: number) =>
            Math.min(255, Math.max(0, Math.round(n)))
              .toString(16)
              .padStart(2, '0');
          return `#${h(a[0]())}${h(a[1]())}${h(a[2]())}${h((1 - (a[3]?.() ?? 0) / 100) * 255)}`;
        };
      }
      case 'timestamp': {
        const a = e.a.map((x) => compile(x.e, env));
        return () => {
          const v = a.map((x) => x());
          return typeof v[0] === 'string' ? Date.parse(v[0]) : Date.UTC(v[0], v[1] - 1, v[2], v[3] ?? 0, v[4] ?? 0);
        };
      }
      case 'plot': {
        const o = pick(e, ['series', 'title', 'color', 'linewidth', 'style'], env),
          p: PlotOut = {
            title: String(o.title?.() ?? `선 ${R.plots.length + 1}`),
            kind: String(o.style?.() ?? 'line'),
            color: '',
            colors: [],
            width: +(o.linewidth?.() ?? 1),
            values: new Float64Array(N).fill(NaN),
            overlay: true,
          };
        R.plots.push(p);
        return () => {
          const v = o.series!();
          p.values[i] = typeof v === 'number' ? v : NaN;
          const c = o.color?.();
          p.colors![i] = typeof c === 'string' ? c : null;
          if (!p.color && typeof c === 'string') p.color = c;
          return p;
        };
      }
      case 'hline': {
        const o = pick(e, ['price', 'title', 'color'], env);
        R.hlines.push({
          price: o.price!(),
          title: String(o.title?.() ?? ''),
          color: String(o.color?.() ?? COLORS.gray),
        });
        return () => NaN;
      }
      case 'plotshape':
      case 'plotchar':
      case 'plotarrow': {
        const o = pick(e, ['series', 'title', f === 'plotchar' ? 'char' : 'style', 'location', 'color'], env);
        return () => {
          if (truth(o.series!()))
            R.marks.push({
              bar: i,
              text: String(o.text?.() ?? (f === 'plotchar' ? (o.char?.() ?? '') : '')),
              above: (o.location?.() ?? 'abovebar') !== 'belowbar',
              color: String(o.color?.() ?? COLORS.blue),
              shape: String(o.style?.() ?? 'circle'),
            });
          return NaN;
        };
      }
      case 'bgcolor': {
        const o = pick(e, ['color'], env);
        return () => {
          const c = o.color!();
          if (typeof c === 'string') R.bg[i] = c;
          return NaN;
        };
      }
      case 'alertcondition': {
        const o = pick(e, ['condition', 'title', 'message'], env),
          a = { title: String(o.title?.() ?? '알림'), bars: [] as number[] };
        R.alerts.push(a);
        return () => {
          if (truth(o.condition!())) a.bars.push(i);
          return NaN;
        };
      }
      case 'fill':
      case 'barcolor':
      case 'alert':
      case 'label.new':
      case 'line.new':
      case 'box.new':
      case 'table.new': {
        const a = e.a.map((x) => compile(x.e, env));
        warn(`${f}()는 표시하지 않고 넘어갑니다`);
        return () => {
          for (const x of a) x();
          return NaN;
        };
      }
      case 'max_bars_back':
        return () => NaN;
    }
    if (ns === 'strategy') {
      const sig: Record<string, string[]> = {
        entry: ['id', 'direction', 'qty', 'limit', 'stop'],
        order: ['id', 'direction', 'qty', 'limit', 'stop'],
        close: ['id', 'comment', 'qty', 'qty_percent'],
        close_all: ['comment'],
        exit: [
          'id',
          'from_entry',
          'qty',
          'qty_percent',
          'profit',
          'limit',
          'loss',
          'stop',
          'trail_price',
          'trail_points',
          'trail_offset',
        ],
        cancel: ['id'],
        cancel_all: [],
      };
      if (sig[nm]) {
        const o = pick(e, sig[nm], env);
        R.strategy = true;
        const n = (k: string) => {
          const v = o[k]?.();
          return typeof v === 'number' && v === v ? v : undefined;
        };
        return () => {
          if (o.when && !truth(o.when())) return NaN;
          const id = String(o.id?.() ?? '');
          if (!broker) return NaN;
          const base = { id, placed: i, qty: n('qty') ?? null };
          if (nm === 'entry' || nm === 'order') {
            const d = o.direction!();
            broker.submit({
              ...base,
              kind: nm,
              dir: d === 1 || d === true || d === 'long' ? 1 : -1,
              limit: n('limit'),
              stop: n('stop'),
            });
          } else if (nm === 'close') {
            if (broker.open.some((t) => t.id === id))
              broker.submit({ ...base, kind: 'close', dir: 1, from: id, pct: n('qty_percent'), note: `${id} 청산` });
          } else if (nm === 'close_all') {
            if (broker.size) broker.submit({ ...base, id: '모두 청산', kind: 'close', dir: 1 });
          } else if (nm === 'cancel') broker.cancel(id);
          else if (nm === 'cancel_all') broker.cancel();
          else {
            const x: Order = {
              ...base,
              kind: 'exit',
              dir: 1,
              from: o.from_entry ? String(o.from_entry()) : undefined,
              pct: n('qty_percent'),
              profit: n('profit'),
              limit: n('limit'),
              loss: n('loss'),
              stop: n('stop'),
              trailPrice: n('trail_price'),
              trailPoints: n('trail_points'),
              trailOffset: n('trail_offset'),
            };
            const has = [x.profit, x.limit, x.loss, x.stop, x.trailPrice, x.trailPoints].some((q) => q !== undefined);
            if (has && (broker.size || broker.orders.some((q) => q.kind === 'entry' || q.kind === 'order')))
              broker.submit(x);
          }
          return NaN;
        };
      }
    }
    if (f.startsWith('request.'))
      throw new ScriptError('다른 종목·봉 간격 불러오기(request)는 아직 지원하지 않습니다', line);
    throw new ScriptError(`"${f}" 함수는 지원하지 않습니다`, line);
  }

  const env: Env = new Map(),
    prog = ast.map((s) => stmt(s, env));
  if (R.strategy)
    broker = new Broker(bars, { ...DEFAULTS, tick: opt.tick ?? 0.01, lot: opt.lot ?? 1, ...stratSet, ...opt.settings });
  for (i = 0; i < N; i++) {
    broker?.step(i);
    R.last = undefined;
    for (const f of prog) {
      const v = f();
      if (v !== undefined) R.last = v;
    }
    broker?.settle(i);
    for (const s of slots) if (s.h) s.h.push(s.v);
  }
  for (const p of R.plots) if (!p.colors!.some((c, q) => c !== p.colors![q - 1] && q > 0)) p.colors = undefined;
  if (broker) {
    R.trades = broker.closed;
    R.openTrades = broker.open;
    R.equity = broker.equity;
    R.fills = broker.fills;
    R.settings = broker.s;
    R.report = report(broker);
    if (broker.maxLeverage > 1.0001)
      warn(`가진 돈의 최대 ${broker.maxLeverage.toFixed(2)}배까지 매수했습니다. 실제로는 빌린 돈이 필요합니다.`);
  }
  return R;
}
/** 조건식 한 줄(스크리너·알림)을 계산해 봉마다의 참·거짓을 돌려준다 */
/** 조건식이 봉마다 맞았는지 */
export function conditionSeries(expr: string, bars: Bars, cal?: Calendar): { hits: boolean[]; value: any } {
  const lines = expr.trim().split('\n'),
    last = lines.pop() ?? '',
    r = runScript(`${lines.join('\n')}\n__r = ${last.trim()}\nplot(__r ? 1 : 0)`, bars, { cal, budget: 5e7 });
  return { hits: Array.from(r.plots.at(-1)!.values, (x) => x === 1), value: r.last };
}
export function runCondition(expr: string, bars: Bars, cal?: Calendar): { now: boolean; before: boolean; value: any } {
  const { hits, value } = conditionSeries(expr, bars, cal);
  return { now: !!hits.at(-1), before: !!hits.at(-2), value };
}
