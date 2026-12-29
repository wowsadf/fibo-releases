import { randomBytes } from 'node:crypto';
import fs from 'node:fs';
import http, { type IncomingMessage, type ServerResponse } from 'node:http';
import path from 'node:path';
import type { Duplex } from 'node:stream';
import zlib from 'node:zlib';
import { fromQwerty } from '../shared/hangul.ts';
import { WebSocketServer, type WebSocket } from 'ws';
import { calendars, sessionState } from '../shared/calendar.ts';
import { calc } from '../shared/combo.ts';
import { SPECIAL, calOf, canonical, codeOf, isCombo, legsOf } from '../shared/symbols.ts';
import { Alerts, notify, type Alert } from './alerts.ts';
import { Auth } from './auth.ts';
import { config, log, redact, keep } from './config.ts';
import { Directory } from './directory.ts';
import { Info } from './info.ts';
import { Lan, addresses } from './lan.ts';
import { Live, type Quote } from './live.ts';
import { Market } from './market.ts';
import { sourceStatus } from './net.ts';
import { place, readRequest } from './place.ts';
import { CODE, Cloud } from './cloud.ts';
import { Screener } from './screener.ts';
import * as shell from './shell.ts';
import { Updater } from './updater.ts';
import { Store, type Doc, type Kind, KINDS } from './store.ts';

const STARTED = Date.now();
const VERSION = JSON.parse(fs.readFileSync(path.join(config.root, 'package.json'), 'utf8')).version as string;
const store = new Store(config.data, config.backupDir),
  market = new Market(config.data),
  dir = new Directory(market),
  live = new Live(),
  info = new Info(market, dir),
  screener = new Screener(market, info),
  auth = new Auth(store, () => lan.on),
  alerts = new Alerts(store, market),
  cloud = new Cloud(alerts);

// ── 실시간 연결 ──
interface Client {
  ws: WebSocket;
  device: string;
  focus: Set<string>;
  list: Set<string>;
  alive: boolean;
}
const clients = new Set<Client>();
const send = (c: Client, m: unknown) => {
    if (c.ws.readyState === 1 && c.ws.bufferedAmount < 4e6) c.ws.send(JSON.stringify(m));
  },
  cast = (m: unknown) => {
    const s = JSON.stringify(m);
    for (const c of clients) if (c.ws.readyState === 1 && c.ws.bufferedAmount < 4e6) c.ws.send(s);
  };
const updater = new Updater(
  VERSION,
  () => clients.size > 0,
  () => restart(),
);
updater.onReady = (version) => cast({ t: 'update', version });
const watched = () => {
  const s = new Set<string>();
  for (const d of store.list('watchlist'))
    for (const x of d.body.items ?? []) if (typeof x === 'string' && !x.startsWith('#')) s.add(x);
  return [...s];
};
/** 지켜보는 계산 차트와, 종목마다 그 종목이 들어 있는 계산 차트 */
const combos = new Set<string>(),
  feeds = new Map<string, string[]>(),
  primed = new Set<string>();
/** 계산한 차트의 현재가. 때와 상태는 봉의 기준이 되는 종목을 따른다 */
function quoteCombo(id: string) {
  const { ids, ops } = legsOf(id)!,
    Q = ids.map((x) => live.quotes.get(x));
  if (!Q.every((q): q is Quote => !!q)) return;
  const cal = calOf(id),
    lead = Q[ids.findIndex((x) => calOf(x) === cal)],
    open = lead.state === 'open',
    of = (f: (q: Quote) => number) => calc(Q.map(f), ops),
    b = market.peek(id, '1d')?.bars,
    n = b?.t.length ?? 0,
    dayOf = calendars[cal].dayOf,
    // 기준 시장이 닫혔으면 마지막 봉의 종가에 멈춘다. 다른 시장이 움직여도 끝난 봉은 바뀌지 않는다
    price = !open && n && dayOf(b!.t[n - 1]) === dayOf(lead.time) ? b!.c[n - 1] : of((q) => q.price);
  if (!Number.isFinite(price)) return;
  const old = live.quotes.get(id),
    q: Quote = {
      symbol: id,
      price,
      prev: market.prevClose(id, lead.time) ?? of((x) => x.prev),
      time: lead.time,
      // 장이 열려 있는데 시세가 늦는 종목이 있으면 그만큼 늦은 값이다
      oldest: Math.min(lead.time, ...Q.filter((x) => x.state === 'open').map((x) => x.time)),
      at: Math.min(...Q.map((x) => x.at)),
      state: open ? 'open' : 'closed',
      source: [...new Set(Q.map((x) => x.source))].join(', '),
      error: Q.find((x) => x.error)?.error,
    };
  if (old && (['price', 'prev', 'time', 'oldest', 'state', 'error'] as const).every((k) => old[k] === q[k])) return;
  live.quotes.set(id, q);
  live.onQuote(q);
}
function rewatch() {
  const m = new Map<string, boolean>();
  for (const s of watched()) m.set(s, false);
  for (const c of clients) {
    for (const s of c.list) if (!m.has(s)) m.set(s, false);
    for (const s of c.focus) m.set(s, true);
  }
  for (const a of alerts.active()) if (a.kind !== 'condition') m.set(a.symbol, true);
  // 계산한 차트는 그 안의 종목들을 대신 지켜본다
  combos.clear();
  feeds.clear();
  for (const [s, f] of [...m])
    if (isCombo(s)) {
      m.delete(s);
      combos.add(s);
      for (const x of new Set(legsOf(s)!.ids)) {
        m.set(x, f || !!m.get(x));
        feeds.set(x, [...(feeds.get(x) ?? []), s]);
      }
    }
  live.watch(m);
  for (const s of combos) {
    quoteCombo(s);
    // 등락률의 기준이 되는 일봉을 한 번 받아 둔다. 다 받으면 onUpdate가 시세를 다시 계산한다
    if (!primed.has(s) && primed.add(s)) market.fresh(s, '1d').catch(() => primed.delete(s));
  }
}
let pend = new Map<string, Quote>(),
  flush: NodeJS.Timeout | null = null;
live.prevClose = (id, t) => market.prevClose(id, t);
live.lastDaily = async (id) => {
  const b = (await market.fresh(id, '1d')).bars,
    n = b.t.length;
  return n ? { price: b.c[n - 1], prev: b.c[Math.max(0, n - 2)], time: b.t[n - 1] } : null;
};
live.onLost = (ids) => alerts.lost(ids);
live.onQuote = (q) => {
  if (!q.error) market.touch(q.symbol, q.price, q.time, q.high, q.low, q.vol);
  pend.set(q.symbol, q);
  flush ??= setTimeout(() => {
    const a = [...pend.values()];
    pend = new Map();
    flush = null;
    for (const c of clients) {
      const m = a.filter((x) => c.focus.has(x.symbol) || c.list.has(x.symbol));
      if (m.length) send(c, { t: 'q', q: m });
    }
  }, 120);
  for (const s of feeds.get(q.symbol) ?? []) quoteCombo(s);
  void alerts.quote(q).catch((e) => log('알림 확인 실패', e));
};
market.onUpdate = (symbol, base) => {
  cast({ t: 'bars', symbol, base });
  if (base === '1d' && combos.has(symbol)) quoteCombo(symbol);
};
store.onChange((docs, device) => {
  cast({ t: 'docs', docs, device });
  for (const d of docs) {
    if (d.kind === 'alert' && device !== '알림') alerts.reset(d.id);
    if (d.kind === 'drawing') alerts.resetDrawing(d.id);
  }
  if (docs.some((d) => d.kind === 'watchlist' || d.kind === 'alert')) rewatch();
  if (docs.some((d) => d.kind === 'alert' || d.kind === 'drawing')) cloud.touch();
});
alerts.onFire = (f) => cast({ t: 'fired', f });
alerts.onProblem = () => cast({ t: 'alertProblems', p: alerts.problems() });
screener.onProgress = (u, done, all) => cast({ t: 'screen', u, done, all });

// ── HTTP ──
class Bad extends Error {
  status: number;
  constructor(m: string, status = 400) {
    super(m);
    this.status = status;
  }
}
const HEAD = {
  'content-security-policy':
    "default-src 'none'; script-src 'self'; style-src 'self'; font-src 'self'; img-src 'self' data: blob:; connect-src 'self'; worker-src 'self'; manifest-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'no-referrer',
  'x-frame-options': 'DENY',
  'cross-origin-opener-policy': 'same-origin',
  'cross-origin-resource-policy': 'same-origin',
  'permissions-policy': 'camera=(), microphone=(), geolocation=()',
};
function reply(r: IncomingMessage, w: ServerResponse, status: number, body: unknown, h: Record<string, string> = {}) {
  let b = Buffer.from(JSON.stringify(body));
  const head: Record<string, string> = {
    ...HEAD,
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    ...h,
  };
  if (b.length > 4096 && /\bgzip\b/.test(String(r.headers['accept-encoding'])) && !auth.isLocal(r)) {
    b = zlib.gzipSync(b, { level: 4 });
    head['content-encoding'] = 'gzip';
  }
  w.writeHead(status, head);
  w.end(b); // 같은 컴퓨터에서는 압축하지 않는 편이 빠르다
}
async function body(r: IncomingMessage, max: number): Promise<any> {
  const a: Buffer[] = [];
  let n = 0;
  for await (const c of r) {
    n += c.length;
    if (n > max) throw new Bad('보낸 내용이 너무 큽니다', 413);
    a.push(c);
  }
  try {
    return JSON.parse(Buffer.concat(a).toString('utf8'));
  } catch {
    throw new Bad('내용을 읽을 수 없습니다');
  }
}
const sym = (s: string | null) => {
  const c = canonical(s ?? '');
  if (!c) throw new Bad('종목 이름이 올바르지 않습니다');
  return c;
};
const entry = (id: string) => {
  if (isCombo(id)) return dir.combo(id);
  const e = dir.get(id),
    s = SPECIAL[id];
  return (
    e ?? {
      id,
      code: codeOf(id),
      name: s?.name ?? market.peek(id, '1d')?.info.name ?? codeOf(id),
      ex: market.peek(id, '1d')?.info.exchange ?? '',
      type: '주식',
      w: 0,
    }
  );
};
type Ctx = { r: IncomingMessage; w: ServerResponse; q: URLSearchParams; device: string; local: boolean };
const localOnly = (c: Ctx) => {
  if (!c.local) throw new Bad('이 작업은 Fibo가 실행 중인 컴퓨터에서만 할 수 있습니다', 403);
};
const routes: Record<string, (c: Ctx) => unknown> = {
  'GET /api/boot': (c) => ({
    version: VERSION,
    managed: c.local && !!process.env.FIBO_LAUNCH_ROOT,
    update: c.local ? updater.ready : '',
    started: STARTED,
    build: fs.statSync(path.join(config.dist, 'index.html'), { throwIfNoEntry: false })?.mtimeMs ?? 0,
    seq: store.seq,
    recovery: store.recovery,
    device: c.device,
    local: c.local,
    lan: lan.on,
    channels: {
      toast: config.toast,
      ntfy: !!config.secrets.ntfy,
      telegram: !!config.secrets.telegramToken,
    },
    earnings: !!config.secrets.alphaVantage,
  }),
  'GET /api/sync': (c) => ({ seq: store.seq, home: store.home, docs: store.since(Number(c.q.get('since')) || 0) }),
  'POST /api/sync': async (c) => {
    const b = await body(c.r, 32e6);
    if (!Array.isArray(b?.ops) || b.ops.length > 6000) throw new Bad('저장할 내용이 올바르지 않습니다');
    return { results: store.apply(b.ops, c.device), seq: store.seq };
  },
  'POST /api/older': async (c) => {
    const s = sym(c.q.get('s'));
    try {
      return { added: await market.extend(s) };
    } catch (e) {
      throw new Bad((e as Error).message, 502);
    }
  },
  'GET /api/bars': async (c) => {
    const s = sym(c.q.get('s'));
    let r;
    try {
      r = await market.get(s, c.q.get('i') ?? '1D');
    } catch (e) {
      // 503이면 화면이 잠시 뒤 스스로 다시 시도한다. 없는 종목처럼 다시 해도 같은 실패는 502다
      throw new Bad((e as Error).message, (e as { temporary?: boolean }).temporary ? 503 : 502);
    }
    if (!market.peek(s, '1d')) await market.refresh(s, '1d').catch(() => {});
    const b = r.bars,
      d = market.peek(s, '1d');
    return {
      t: b.t,
      o: b.o,
      h: b.h,
      l: b.l,
      c: b.c,
      v: b.v,
      info: {
        ...r.info,
        ...(r.info.archive
          ? {
              depth: new Date(b.t[0] * 1000).toISOString().slice(0, 10) + '부터',
              source: [...new Set([r.info.source, r.info.archive])].join(', '),
              note: s.startsWith('US:')
                ? '과거는 Syncster 거래 분봉을 합산했습니다. 거래가 없거나 일봉과 가격 단위가 맞지 않는 날은 비어 있을 수 있습니다.'
                : r.info.note,
            }
          : {}),
        splits: d?.info.splits ?? r.info.splits,
        dividends: d?.info.dividends ?? r.info.dividends,
      },
      refreshing: r.refreshing,
      days: r.info.base === '1d' ? undefined : market.days(s),
      quote: live.quotes.get(s),
    };
  },
  /** TradingView 그림의 점을 실제 봉으로 센다 */
  'POST /api/place': async (c) => {
    const b = await body(c.r, 16e6),
      s = sym(b?.symbol);
    let q;
    try {
      q = readRequest(b);
    } catch (e) {
      throw new Bad((e as Error).message);
    }
    try {
      return { items: await place(market, s, q.known, q.items) };
    } catch (e) {
      throw new Bad((e as Error).message, 502);
    }
  },
  'GET /api/search': async (c) => {
    const q = (c.q.get('q') ?? '').slice(0, 60),
      type = c.q.get('type') ?? '';
    if (!q.trim()) return { items: dir.browse(type).map(({ w: _, ...e }) => e), ready: dir.size > 5000 };
    let a = dir.search(q, type);
    if (!a.length) {
      await Promise.race([dir.ready, new Promise((r) => setTimeout(r, 3000))]);
      a = dir.search(q, type);
    }
    if (/^[a-z]{2,}$/i.test(q)) {
      const ko = fromQwerty(q);
      if (/^[가-힣ㄱ-ㅎ]+$/.test(ko))
        for (const e of dir.search(ko, type).slice(0, 8)) if (!a.some((x) => x.id === e.id)) a.push(e);
    }
    if (a.length < 12 && !a.some((e) => isCombo(e.id)))
      for (const e of await dir.more(q, type)) if (!a.some((x) => x.id === e.id)) a.push(e);
    return { items: a.map(({ w: _, ...e }) => e), ready: dir.size > 5000 };
  },
  'GET /api/symbols': async (c) => {
    await Promise.race([dir.ready, new Promise((r) => setTimeout(r, 3000))]);
    return {
      items: (c.q.get('ids') ?? '')
        .split(',')
        .filter(Boolean)
        .slice(0, 500)
        .map((s) => entry(sym(s))),
    };
  },
  'GET /api/quotes': (c) => ({
    q: (c.q.get('ids') ?? '')
      .split(',')
      .map((s) => live.quotes.get(s))
      .filter(Boolean),
  }),
  'GET /api/news': (c) =>
    info.news(sym(c.q.get('s'))).catch((e) => {
      throw new Bad(e.message, 502);
    }),
  'GET /api/events': (c) => info.events([...new Set([...watched(), ...(c.q.get('s') ? [sym(c.q.get('s'))] : [])])]),
  'GET /api/history': (c) => {
    const k = c.q.get('kind') as Kind;
    if (!KINDS.includes(k)) throw new Bad('알 수 없는 자료 종류입니다');
    return { items: store.history(k, c.q.get('id') ?? '') };
  },
  'GET /api/trash': (c) => ({ items: store.trash(c.q.get('s') ? sym(c.q.get('s')) : undefined) }),
  'GET /api/backup': (c) => {
    const f = store.exportFile();
    c.w.setHeader('content-disposition', `attachment; filename="fibo-backup-${f.createdAt.slice(0, 10)}.json"`);
    return f;
  },
  'GET /api/backups': () => ({
    items: store.listBackups().reverse(),
    last: store.lastBackup,
    folder: store.backups,
    mirror: !!config.backupDir,
  }),
  'POST /api/backup-now': async () => ({ name: await store.backup('직접') }),
  'POST /api/restore': async (c) => {
    const b = await body(c.r, 256e6);
    let f;
    try {
      f = Store.verify(b);
    } catch (e) {
      throw new Bad((e as Error).message);
    }
    return store.restore(f, c.q.get('mode') === 'replace' ? 'replace' : 'merge', c.q.get('dry') === '1');
  },
  'GET /api/fired': () => ({ items: alerts.log(), problems: alerts.problems() }),
  'POST /api/fired/seen': () => {
    alerts.seen();
    return {};
  },
  'POST /api/notify-test': async () => ({
    results: await notify('Fibo 알림 시험', '이 알림이 보이면 정상입니다.', true),
  }),
  'POST /api/screener': async (c) => {
    const b = await body(c.r, 1e5),
      u = String(b.u);
    if (!['watch', 'sp500', 'ndx', 'kospi', 'kosdaq', 'crypto'].includes(u))
      throw new Bad('알 수 없는 종목 묶음입니다');
    try {
      return await screener.run(u, watched(), String(b.expr ?? '').slice(0, 5000));
    } catch (e) {
      throw new Bad((e as Error).message, 502);
    }
  },
  'GET /api/status': () => ({
    sources: sourceStatus(),
    streams: live.status(),
    backup: store.lastBackup,
    now: Date.now(),
  }),
  // ── 컴퓨터가 꺼져도 오는 알림 ──
  'GET /api/cloud': (c) => ({ ...cloud.status(), local: c.local }),
  /** 구글 스크립트에 붙여넣을 글. 비밀 값은 들어 있지 않다 */
  'GET /api/cloud/code': () => ({ code: fs.readFileSync(CODE, 'utf8') }),
  'POST /api/cloud': async (c) => {
    localOnly(c);
    const b = await body(c.r, 5000);
    try {
      if (b?.do === 'connect') return await cloud.connect(String(b.url ?? ''));
      if (b?.do === 'test') return await cloud.test();
      if (b?.do === 'mail') return (cloud.setMail(b.on === true), {});
      if (b?.do === 'off') return (await cloud.off(), {});
    } catch (e) {
      throw new Bad((e as Error).message, 502);
    }
    throw new Bad('할 수 없는 일입니다');
  },
  /** 휴대폰의 ntfy 앱에서 받을 주제를 만든다. 이름을 아는 사람은 누구나 볼 수 있으므로 짐작할 수 없게 짓는다 */
  'POST /api/ntfy': async (c) => {
    localOnly(c);
    if ((await body(c.r, 1000))?.fresh === true || !config.secrets.ntfy) {
      config.secrets.ntfy = `fibo-${randomBytes(12).toString('base64url').replace(/[-_]/g, 'x')}`;
      keep('NTFY_TOPIC', config.secrets.ntfy);
      cloud.touch();
    }
    return { topic: config.secrets.ntfy };
  },
  'POST /api/pair/code': (c) => {
    localOnly(c);
    return { ...auth.newCode(), urls: addresses() };
  },
  'GET /api/devices': () => ({
    items: auth.devices(),
    lan: lan.on,
    fixed: lan.fixed,
    error: lan.error,
    urls: lan.on ? addresses() : [],
  }),
  /** 열고 닫기. 이 컴퓨터에서만 */
  'GET /api/app': async (c) => {
    if (!c.local || !shell.WIN)
      return {
        win: false,
        mac: c.local && process.platform === 'darwin',
        background: !!process.env.FIBO_BACKGROUND,
        window: shell.appPref().window,
      };
    const [icon, start] = await Promise.all([shell.icon('has'), shell.autostart('has')]);
    return { win: true, icon, start, window: shell.appPref().window, background: !!process.env.FIBO_BACKGROUND };
  },
  'POST /api/update': async (c) => {
    localOnly(c);
    const root = process.env.FIBO_LAUNCH_ROOT;
    if (!root) throw new Bad('배포판에서만 사용할 수 있습니다');
    const chunks: Buffer[] = [];
    let bytes = 0;
    for await (const chunk of c.r) {
      if ((bytes += chunk.length) > 34 * 1024 * 1024) throw new Bad('업데이트 크기 초과', 413);
      chunks.push(chunk);
    }
    const buffer = Buffer.concat(chunks);
    // @ts-expect-error 실행기와 같은 서명 검증 모듈
    const { localPackage } = await import('../scripts/update.mjs');
    const { publicKey } = JSON.parse(fs.readFileSync(path.join(root, 'channel.json'), 'utf8'));
    let version;
    try {
      version = localPackage(buffer, publicKey, VERSION).m.version;
    } catch {
      throw new Bad('이 배포자의 서명된 최신 Fibo 파일을 선택하세요');
    }
    const file = path.join(config.data, 'pending.fibo'),
      tmp = file + '.' + randomBytes(8).toString('hex');
    fs.writeFileSync(tmp, buffer, { flag: 'wx' });
    fs.renameSync(tmp, file);
    return { version };
  },
  'POST /api/app': async (c) => {
    localOnly(c);
    const b = await body(c.r, 1000);
    switch (b?.do) {
      case 'open':
        shell.openWindow(`http://localhost:${config.port}`);
        break;
      case 'quit':
        setTimeout(() => void close(), 150);
        break;
      case 'restart':
        restart();
        break;
      case 'icon':
        await shell.icon('make');
        break;
      case 'start':
        await shell.autostart(b.on === true ? 'make' : 'drop');
        break;
      case 'window':
        shell.setAppPref({ window: b.on === true });
        break;
      default:
        throw new Bad('할 수 없는 일입니다');
    }
    return {};
  },
  /** 휴대폰에서 쓰기 스위치. 이 컴퓨터에서만 켜고 끈다 */
  'POST /api/lan': async (c) => {
    localOnly(c);
    if (lan.fixed) throw new Bad('.env의 FIBO_HOST로 정해져 있어 여기서 바꿀 수 없습니다');
    const on = (await body(c.r, 1000)).on === true;
    await lan.set(on);
    if (!on) for (const x of clients) if (x.device !== '이 컴퓨터') x.ws.close(1001);
    return { on, error: lan.error };
  },
  'POST /api/devices/remove': async (c) => {
    localOnly(c);
    auth.remove(Number((await body(c.r, 1000)).id));
    for (const x of clients) if (x.device !== '이 컴퓨터') x.ws.close(4401);
    return {};
  },
};
const MIME: Record<string, string> = {
    '.html': 'text/html; charset=utf-8',
    '.js': 'text/javascript',
    '.css': 'text/css',
    '.woff2': 'font/woff2',
    '.svg': 'image/svg+xml',
    '.ico': 'image/x-icon',
    '.png': 'image/png',
    '.webmanifest': 'application/manifest+json',
    '.json': 'application/json',
  },
  zip = new Map<string, Buffer>();
function statics(r: IncomingMessage, w: ServerResponse, p: string) {
  let name;
  try {
    name = decodeURIComponent(p);
  } catch {
    throw new Bad('주소가 올바르지 않습니다');
  }
  let f = path.join(config.dist, path.normalize(name));
  if (!f.startsWith(config.dist + path.sep) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) {
    if (path.extname(p)) {
      w.writeHead(404, HEAD);
      w.end();
      return;
    }
    f = path.join(config.dist, 'index.html');
  }
  if (!fs.existsSync(f)) {
    w.writeHead(503, { 'content-type': 'text/plain; charset=utf-8' });
    w.end('화면 파일이 없습니다. "npm run build"를 먼저 실행해 주세요.');
    return;
  }
  const x = path.extname(f),
    h: Record<string, string> = {
      ...HEAD,
      'content-type': MIME[x] ?? 'application/octet-stream',
      'cache-control': f.includes(`${path.sep}assets${path.sep}`) ? 'public, max-age=31536000, immutable' : 'no-cache',
    },
    st = fs.statSync(f),
    tag = `"${st.size.toString(36)}-${st.mtimeMs.toString(36)}"`;
  h.etag = tag;
  if (r.headers['if-none-match'] === tag) {
    w.writeHead(304, h);
    w.end();
    return;
  }
  let b = fs.readFileSync(f);
  if (/\bgzip\b/.test(String(r.headers['accept-encoding'])) && ['.js', '.css', '.html', '.svg'].includes(x)) {
    const k = f + tag;
    let z = zip.get(k);
    if (!z) {
      z = zlib.gzipSync(b);
      zip.set(k, z);
    }
    b = z as Buffer<ArrayBuffer>;
    h['content-encoding'] = 'gzip';
  }
  w.writeHead(200, h);
  w.end(r.method === 'HEAD' ? undefined : b);
}
async function handle(r: IncomingMessage, w: ServerResponse) {
  if (!auth.hostOk(r)) {
    w.writeHead(421, { 'content-type': 'text/plain; charset=utf-8' });
    w.end('허용되지 않은 주소입니다. 설명서의 FIBO_HOSTS 항목을 확인해 주세요.');
    return;
  }
  const u = URL.parse(r.url ?? '/', 'http://x');
  if (!u) throw new Bad('주소가 올바르지 않습니다');
  if (!u.pathname.startsWith('/api/')) {
    if (r.method !== 'GET' && r.method !== 'HEAD') {
      w.writeHead(405, HEAD);
      w.end();
      return;
    }
    return statics(r, w, u.pathname);
  }
  // 다른 사이트에 심어 둔 주소로 이 컴퓨터의 Fibo를 두드리지 못하게 한다
  if (r.headers['sec-fetch-site'] === 'cross-site')
    return reply(r, w, 403, { error: '다른 사이트에서 보낸 요청은 받지 않습니다' });
  if (r.method !== 'GET' && (!auth.originOk(r) || r.headers['x-fibo'] !== '1'))
    return reply(r, w, 403, { error: '다른 사이트에서 보낸 요청은 받지 않습니다' });
  if (r.method === 'POST' && u.pathname === '/api/pair') {
    const b = await body(r, 2000),
      x = auth.pair(b.code, b.name, r.headers['x-forwarded-proto'] === 'https');
    return reply(
      r,
      w,
      x.error ? 403 : 200,
      x.error ? { error: x.error } : {},
      x.cookie ? { 'set-cookie': x.cookie } : {},
    );
  }
  const device = auth.device(r);
  if (!device) return reply(r, w, 401, { error: '이 기기를 먼저 연결해 주세요' });
  const f = Object.hasOwn(routes, `${r.method} ${u.pathname}`) ? routes[`${r.method} ${u.pathname}`] : undefined;
  if (!f) return reply(r, w, 404, { error: '없는 주소입니다' });
  reply(r, w, 200, await f({ r, w, q: u.searchParams, device, local: auth.isLocal(r) }));
}
const onRequest = (r: IncomingMessage, w: ServerResponse) => {
  handle(r, w).catch((e) => {
    const s = e instanceof Bad ? e.status : (e as { temporary?: boolean }).temporary ? 503 : 500;
    if (s === 500) log('처리 오류', r.url?.split('?')[0], e);
    if (!w.headersSent)
      reply(r, w, s, {
        error: s === 500 ? '서버에서 문제가 생겼습니다. 실행 창의 기록을 확인해 주세요.' : redact(e.message),
      });
    else w.end();
  });
};
const wss = new WebSocketServer({ noServer: true, maxPayload: 1e6 });
const onUpgrade = (r: IncomingMessage, s: Duplex, h: Buffer) => {
  // 이 소켓은 더 이상 http가 돌보지 않는다. 듣는 곳이 없으면 상대가 갑자기 끊는 것만으로 서버가 죽는다
  s.on('error', () => s.destroy());
  const d = auth.hostOk(r) && r.headers.origin && auth.originOk(r) && r.url === '/ws' ? auth.device(r) : null;
  if (!d) {
    s.end('HTTP/1.1 401 Unauthorized\r\n\r\n');
    return;
  }
  wss.handleUpgrade(r, s, h, (ws) => join(ws, d));
};
const makeServer = () => {
  const s = http.createServer(onRequest);
  s.requestTimeout = 120000;
  s.on('upgrade', onUpgrade);
  return s;
};
const server = makeServer(),
  lan = new Lan(makeServer);
function join(ws: WebSocket, device: string) {
  const c: Client = { ws, device, focus: new Set(), list: new Set(), alive: true };
  clients.add(c);
  send(c, { t: 'hello', seq: store.seq, version: VERSION });
  ws.on('message', (d) => {
    c.alive = true;
    let m: any;
    try {
      m = JSON.parse(d.toString());
    } catch {
      return;
    }
    if (m.t === 'watch') {
      const ok = (a: unknown) =>
        new Set(
          (Array.isArray(a) ? a : [])
            .slice(0, 600)
            .map((x) => (typeof x === 'string' ? canonical(x) : null))
            .filter((x): x is string => !!x),
        );
      c.focus = ok(m.focus);
      c.list = ok(m.list);
      rewatch();
      const q = [...new Set([...c.focus, ...c.list])].map((s) => live.quotes.get(s)).filter(Boolean);
      if (q.length) send(c, { t: 'q', q });
    } else if (m.t === 'ping') send(c, { t: 'pong' });
  });
  ws.on('pong', () => (c.alive = true));
  ws.on('error', () => {});
  ws.on('close', () => {
    clients.delete(c);
    rewatch();
  });
}
setInterval(() => {
  for (const c of clients) {
    if (!c.alive) {
      c.ws.terminate();
      continue;
    }
    c.alive = false;
    c.ws.ping();
  }
}, 20000).unref();

// ── 뒤에서 하는 일 ──
/** 관심종목의 일봉·시간봉을 미리 받아 둬서 종목을 바꿀 때 기다리지 않게 한다 */
async function warm() {
  if (config.offline) return;
  for (const s of watched()) for (const b of ['1d', '60m'] as const) await market.fresh(s, b).catch(() => {});
}
/** 장중에는 보고 있는 종목의 봉을 확정값으로 갱신한다 (실시간 체결가로 만든 봉의 오차를 지운다) */
setInterval(() => {
  for (const c of clients)
    for (const s of c.focus) {
      if (sessionState(calendars[calOf(s)], Date.now() / 1000) === 'closed') continue;
      for (const b of ['1m', '5m', '15m', '30m', '60m', '1d'] as const)
        if (market.peek(s, b))
          void market
            .get(s, b === '1d' ? '1D' : String({ '1m': 1, '5m': 5, '15m': 15, '30m': 30, '60m': 60 }[b]))
            .catch(() => {});
    }
}, 30000).unref();
setInterval(() => void store.autoBackup().catch((e) => log('자동 백업 실패', e)), 10 * 60e3).unref();
setInterval(() => void warm(), 30 * 60e3).unref();

server.on('error', (e: NodeJS.ErrnoException) => {
  log(
    e.code === 'EADDRINUSE'
      ? `포트 ${config.port}를 다른 프로그램이 쓰고 있습니다. Fibo가 이미 켜져 있거나, .env의 FIBO_PORT를 바꿔야 합니다.`
      : redact(e.message),
  );
  process.exit(1);
});
server.listen(config.port, config.host, () => {
  log(`Fibo ${VERSION} 실행 중: http://localhost:${config.port}`);
  if (lan.fixed) for (const u of addresses()) log(`휴대폰에서 접속: ${u.url}`);
  else lan.start();
  if (!config.trustLocal || config.extraHosts.length) log(`연결 코드: ${auth.newCode().code} (10분 동안 유효)`);
  rewatch();
  void store.autoBackup().catch((e) => log('자동 백업 실패', e));
  void dir.ready.then(() => warm());
  void alerts.catchUp().then(() => cloud.start());
  if (process.env.FIBO_BACKGROUND) shell.tray();
  updater.start();
});
/** 새 실행기가 이 프로그램이 끝나기를 기다렸다가 켠다 */
function restart() {
  updater.mark();
  shell.relaunch();
  setTimeout(() => void close(), 150);
}
let closing = false;
async function close() {
  if (closing) return;
  closing = true;
  log('저장하고 종료합니다');
  live.stop();
  await cloud.stop();
  alerts.stop();
  for (const c of clients) c.ws.close(1001);
  server.close();
  lan.stop();
  try {
    if (Date.now() - store.lastBackup > 36e5) await store.backup();
  } catch (e) {
    log('종료 백업 실패', e as Error);
  }
  store.close();
  market.close();
  process.exit(0);
}
process.on('SIGINT', close);
process.on('SIGTERM', close);
process.on('SIGHUP', close);
process.on('unhandledRejection', (e) => log('처리하지 못한 오류', e as Error));
export type { Alert, Doc };
