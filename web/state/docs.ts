import { batch, signal, type Signal } from '@preact/signals';
import type { Doc, Kind, Op, OpResult } from '../../server/store.ts';
import { ApiError, api, link, on } from './net.ts';

/**
 * 사용자 자료의 화면 쪽 사본.
 * 고치면: 화면 → 이 기기의 보관함(IndexedDB) → 서버 순서로 기록한다. 서버가 꺼져 있어도 보관함에 남아 있다가 연결되면 올라간다.
 */
export const KINDS: Kind[] = [
  'drawing',
  'watchlist',
  'layout',
  'alert',
  'script',
  'setting',
  'preset',
  'event',
  'chart',
  'import',
];
const data = Object.fromEntries(KINDS.map((k) => [k, new Map<string, Doc>()])) as Record<Kind, Map<string, Doc>>,
  ver = Object.fromEntries(KINDS.map((k) => [k, signal(0)])) as Record<Kind, Signal<number>>;
export const pending = signal(0),
  saveError = signal(''),
  ready = signal(false),
  orphans = signal<Doc[]>([]);
let outbox: Op[] = [],
  seq = 0,
  /** 어느 자료 폴더의 seq인지 */
  home = '',
  /** 실시간 변경이 seq 바로 뒤부터 빠짐없이 오고 있다 */
  live = false,
  opened = 0,
  busy = false,
  retry = 0;

// ── 기기 보관함 ──
let idb: Promise<IDBDatabase | null> | null = null;
const open = () =>
  (idb ??= new Promise((ok) => {
    try {
      const r = indexedDB.open('fibo', 1);
      r.onupgradeneeded = () => {
        r.result.createObjectStore('docs');
        r.result.createObjectStore('outbox', { keyPath: 'op' });
        r.result.createObjectStore('meta');
      };
      r.onsuccess = () => ok(r.result);
      r.onerror = () => ok(null);
    } catch {
      ok(null);
    }
  }));
async function tx(stores: string[], f: (t: IDBTransaction) => void) {
  const db = await open();
  if (!db) return;
  await new Promise<void>((ok, no) => {
    const t = db.transaction(stores, 'readwrite');
    f(t);
    t.oncomplete = () => ok();
    t.onerror = () => no(t.error);
  });
}
async function all<T>(store: string): Promise<T[]> {
  const db = await open();
  if (!db) return [];
  return new Promise((ok) => {
    const r = db.transaction(store).objectStore(store).getAll();
    r.onsuccess = () => ok(r.result);
    r.onerror = () => ok([]);
  });
}
async function meta(k: string): Promise<any> {
  const db = await open();
  if (!db) return;
  return new Promise((ok) => {
    const r = db.transaction('meta').objectStore('meta').get(k);
    r.onsuccess = () => ok(r.result);
    r.onerror = () => ok(undefined);
  });
}

// ── 일지 ──
// IndexedDB 기록은 몇 ms 뒤에 끝난다. 그 사이 창이 닫히면 잃을 수 있으므로, 끝날 때까지 바로 기록되는 localStorage에도 적어 둔다.
const JOURNAL = 'fibo-journal:';
function journal(ops: Op[]): () => void {
  const key = JOURNAL + ops[0].op;
  try {
    localStorage.setItem(key, JSON.stringify({ at: Date.now(), ops }));
  } catch {
    return () => {}; // 자리가 모자라면 IndexedDB 기록만 믿는다
  }
  return () => localStorage.removeItem(key);
}
/** 지난번에 보관함까지 가지 못한 변경을 되찾는다 */
function unfinished(): { key: string; at: number; ops: Op[] }[] {
  const out: { key: string; at: number; ops: Op[] }[] = [];
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i)!;
      if (!key.startsWith(JOURNAL)) continue;
      const j = JSON.parse(localStorage.getItem(key)!);
      // 다른 창이 지금 쓰고 있는 것은 그 창에 맡긴다
      if (Array.isArray(j?.ops) && Date.now() - j.at > 0) out.push({ key, at: j.at, ops: j.ops });
    }
  } catch {
    /* 저장소를 쓸 수 없는 브라우저 */
  }
  return out.sort((a, b) => a.at - b.at);
}

const set = (d: Doc) => {
    data[d.kind]?.set(d.id, d);
  },
  bump = (k: Iterable<Kind>) => {
    for (const x of new Set(k)) if (ver[x]) ver[x].value++;
  };
/** 신호로 읽는다: 바뀌면 화면이 다시 그려진다 */
export function list<T = any>(k: Kind): { id: string; body: T }[] {
  void ver[k].value;
  const o: { id: string; body: T }[] = [];
  for (const d of data[k].values()) if (!d.deleted) o.push({ id: d.id, body: d.body });
  return o;
}
export function get<T = any>(k: Kind, id: string): T | undefined {
  void ver[k].value;
  const d = data[k].get(id);
  return d && !d.deleted ? d.body : undefined;
}
export const peek = <T = any>(k: Kind, id: string): T | undefined => {
  const d = data[k].get(id);
  return d && !d.deleted ? d.body : undefined;
};
export const version = (k: Kind) => ver[k].value;
export const drawingsOf = (symbol: string) => {
  void ver.drawing.value;
  const o = [];
  for (const d of data.drawing.values()) if (!d.deleted && d.body.symbol === symbol) o.push(d.body);
  return o;
};
const uid = () =>
  crypto.randomUUID?.() ??
  `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}${Math.random().toString(36).slice(2)}`;

export interface Change {
  kind: Kind;
  id: string;
  body: any | null;
}
/** 여러 자료를 한꺼번에 고친다. body가 null이면 지운다(이력에는 남는다). */
export function write(ch: Change[]): void {
  if (!ch.length) return;
  const ops: Op[] = ch.map((c) => {
    const old = data[c.kind].get(c.id),
      del = c.body === null;
    set({
      kind: c.kind,
      id: c.id,
      rev: old?.rev ?? 0,
      seq: old?.seq ?? 0,
      at: Date.now(),
      deleted: del,
      body: del ? (old?.body ?? null) : c.body,
    });
    return { op: uid(), kind: c.kind, id: c.id, base: old?.rev ?? 0, ...(del ? { deleted: true } : { body: c.body }) };
  });
  outbox.push(...ops);
  batch(() => {
    pending.value = outbox.length;
    bump(ch.map((c) => c.kind));
  });
  store(ops, journal(ops));
  schedule(0);
}
function store(ops: Op[], done: () => void) {
  void tx(['outbox', 'docs'], (t) => {
    for (const o of ops) {
      t.objectStore('outbox').put(o);
      t.objectStore('docs').put(data[o.kind].get(o.id), `${o.kind}/${o.id}`);
    }
  }).then(done, () => {
    saveError.value = '이 기기의 보관함에 쓸 수 없습니다. 서버에 저장될 때까지 창을 닫지 마세요.';
  });
}
export const put = (kind: Kind, id: string, body: any) => write([{ kind, id, body }]),
  del = (kind: Kind, id: string) => write([{ kind, id, body: null }]);
let st = 0;
const schedule = (ms: number) => {
  clearTimeout(st);
  st = window.setTimeout(flush, ms);
};
async function flush() {
  if (busy || !outbox.length || link.value === 'locked') return;
  busy = true;
  // 같은 자료를 연달아 고쳤으면 설정·배치류는 마지막 것만 보낸다. 그림은 모든 단계를 이력에 남긴다.
  const last = new Map<string, string>();
  for (const o of outbox) if (['layout', 'setting', 'chart'].includes(o.kind)) last.set(`${o.kind}/${o.id}`, o.op);
  const drop = outbox
      .filter((o) => {
        const l = last.get(`${o.kind}/${o.id}`);
        return l && l !== o.op;
      })
      .map((o) => o.op),
    gone = new Set(drop);
  outbox = outbox.filter((o) => !gone.has(o.op));
  const send = outbox.slice(0, 500);
  try {
    const r = await api<{ results: OpResult[]; seq: number }>('sync', { body: { ops: send }, timeout: 20000 }),
      done = new Set(send.map((o) => o.op)),
      bad = r.results.filter((x) => x.status === 'rejected');
    outbox = outbox.filter((o) => !done.has(o.op));
    r.results.forEach((x, i) => {
      const o = send[i],
        d = data[o.kind].get(o.id);
      if (d && x.rev) {
        d.rev = Math.max(d.rev, x.rev);
        d.seq = Math.max(d.seq, x.seq ?? 0);
      }
    });
    await tx(['outbox', 'docs'], (t) => {
      for (const x of [...done, ...drop]) t.objectStore('outbox').delete(x);
      for (const o of send) t.objectStore('docs').put(data[o.kind].get(o.id), `${o.kind}/${o.id}`);
    }).catch(() => {});
    batch(() => {
      pending.value = outbox.length;
      saveError.value = bad.length ? `${bad.length}개를 저장하지 못했습니다: ${bad[0].reason}` : '';
    });
    retry = 0;
    if (outbox.length) schedule(0);
  } catch (e) {
    if (!(e instanceof ApiError) || (e.status && e.status !== 401))
      saveError.value = `저장하지 못했습니다. 다시 시도합니다. (${(e as Error).message})`;
    schedule(Math.min(15000, 800 * 1.8 ** retry++));
  } finally {
    busy = false;
  }
}
/**
 * 서버에서 온 변경을 반영한다. 아직 올리지 못한 내 변경이 있는 자료는 내 것을 지킨다.
 * upto: 여기까지는 빠짐없이 받았다는 표시. 실시간으로 온 것은 앞에 빠진 것이 없을 때만 표시를 옮긴다.
 */
function merge(docs: Doc[], upto = 0) {
  const mine = unsent(),
    hit: Doc[] = [];
  seq = Math.max(seq, upto);
  for (const d of docs) {
    if (!data[d.kind]) continue;
    const old = data[d.kind].get(d.id);
    if (mine.has(`${d.kind}/${d.id}`)) {
      if (old) old.rev = Math.max(old.rev, d.rev);
      continue;
    }
    if (old && old.rev >= d.rev && old.seq >= d.seq) continue;
    set(d);
    hit.push(d);
  }
  if (hit.length) bump(hit.map((d) => d.kind));
  void tx(['docs', 'meta'], (t) => {
    for (const d of hit) t.objectStore('docs').put(d, `${d.kind}/${d.id}`);
    t.objectStore('meta').put(seq, 'seq');
    t.objectStore('meta').put(home, 'home');
  }).catch(() => {});
}
const unsent = () => new Set(outbox.map((o) => `${o.kind}/${o.id}`));
interface Pulled {
  seq: number;
  home: string;
  docs: Doc[];
}
/** 한 번에 하나씩 받는다. 겹치면 앞의 답이 뒤의 표시와 어긋난다 */
let line: Promise<unknown> = Promise.resolve();
const pull = () => {
  const p = line.then(pullOne);
  line = p.catch(() => {});
  return p;
};
async function pullOne() {
  // 답을 기다리는 동안 seq가 움직일 수 있으므로, 물어볼 때의 값과 견준다
  const from = seq,
    r = await api<Pulled>(`sync?since=${from}`),
    same = !home || r.home === home;
  if (same && r.seq >= from) {
    home = r.home;
    return merge(r.docs, r.seq);
  }
  // 서버의 자료가 이 기기가 알던 것이 아니다: 자료 폴더가 바뀌었거나 백업으로 되돌아갔다.
  // 이 기기에만 있는 것은 버리지 않고 물어본다. 아직 올리지 못한 변경은 그대로 두면 곧 올라간다.
  const full = await api<Pulled>('sync?since=0'),
    there = new Set(full.docs.map((d) => `${d.kind}/${d.id}`)),
    mine = unsent(),
    only = (['drawing', 'watchlist', 'script', 'alert'] as Kind[])
      .flatMap((k) => [...data[k].values()])
      .filter((d) => !d.deleted && !there.has(`${d.kind}/${d.id}`) && !mine.has(`${d.kind}/${d.id}`));
  batch(() => {
    // 비우고 채우는 사이에 기다림이 없어야 한다. 있으면 그림과 배치가 잠깐 사라지고, 그 빈 상태가 저장될 수 있다
    for (const k of KINDS)
      for (const [id, d] of data[k])
        if (mine.has(`${k}/${id}`)) d.rev = d.seq = 0;
        else data[k].delete(id);
    seq = 0;
    home = full.home;
    void tx(['docs'], (t) => {
      t.objectStore('docs').clear();
      for (const k of KINDS) for (const d of data[k].values()) t.objectStore('docs').put(d, `${d.kind}/${d.id}`);
    }).catch(() => {});
    merge(full.docs, full.seq);
    bump(KINDS);
    if (only.length) keepOrphans([...orphans.peek(), ...only]);
  });
}
/** 이 기기에만 남은 자료. 답하기 전에 창을 닫아도 잃지 않게 기기에 적어 둔다 */
function keepOrphans(L: Doc[]) {
  orphans.value = [...new Map(L.map((d) => [`${d.kind}/${d.id}`, d])).values()];
  void tx(['meta'], (t) => {
    t.objectStore('meta').put(orphans.peek(), 'orphans');
  }).catch(() => {});
}
export function adoptOrphans() {
  write(orphans.value.map((d) => ({ kind: d.kind, id: d.id, body: d.body })));
  keepOrphans([]);
}
export const dropOrphans = () => keepOrphans([]);
export async function start() {
  const [docs, ops, s, h, left] = await Promise.all([
    all<Doc>('docs'),
    all<Op>('outbox'),
    meta('seq'),
    meta('home'),
    meta('orphans'),
  ]);
  for (const d of docs) if (d?.kind) set(d);
  outbox = ops;
  seq = s ?? 0;
  home = h ?? '';
  if (left?.length) orphans.value = left;
  const have = new Set(outbox.map((o) => o.op));
  for (const j of unfinished()) {
    const L = j.ops.filter((o) => data[o.kind] && !have.has(o.op));
    for (const o of L) {
      const old = data[o.kind].get(o.id);
      set({
        kind: o.kind,
        id: o.id,
        rev: old?.rev ?? 0,
        seq: old?.seq ?? 0,
        at: j.at,
        deleted: !!o.deleted,
        body: o.deleted ? (old?.body ?? null) : o.body,
      });
    }
    outbox.push(...L);
    store(L, () => localStorage.removeItem(j.key));
  }
  batch(() => {
    bump(KINDS);
    pending.value = outbox.length;
  });
  if (docs.length) ready.value = true;
  on('docs', (m) => {
    merge(m.docs, live ? Math.max(...m.docs.map((d: Doc) => d.seq)) : 0);
  });
  // 이어진 뒤의 변경은 실시간으로 오고, 그 전의 것은 여기서 받는다. 받지 못하면 될 때까지 다시 받는다
  const catchUp = (n: number, wait = 1500): Promise<void> =>
    pull().then(
      () => {
        if (n === opened) live = true;
        ready.value = true;
        schedule(0);
      },
      () => {
        schedule(1500);
        setTimeout(() => {
          if (n === opened && link.peek() === 'on') void catchUp(n, Math.min(30000, wait * 2));
        }, wait);
      },
    );
  on('open', () => {
    live = false;
    void catchUp(++opened);
  });
  // 보관함을 읽는 사이에 이미 이어졌으면 위의 신호는 오지 않는다
  if (link.peek() === 'on') return catchUp(++opened);
  try {
    await pull();
    ready.value = true;
    schedule(0);
  } catch {
    /* 연결되면 다시 받는다 */
  }
}
addEventListener('beforeunload', (e) => {
  if (pending.value && saveError.value) e.preventDefault();
});
