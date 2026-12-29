import { batch, signal } from '@preact/signals';
/** 서버와의 통신. 끊김은 숨기지 않고 link 신호로 알린다. */
export type Link = 'connecting' | 'on' | 'off' | 'locked';
export const link = signal<Link>('connecting'),
  offSince = signal(0);
export class ApiError extends Error {
  status: number;
  constructor(m: string, s: number) {
    super(m);
    this.status = s;
  }
}
export async function api<T = any>(
  path: string,
  o: { body?: unknown; signal?: AbortSignal; timeout?: number } = {},
): Promise<T> {
  let r: Response;
  const t = AbortSignal.timeout(o.timeout ?? 45000);
  try {
    r = await fetch(`/api/${path}`, {
      method: o.body === undefined ? 'GET' : 'POST',
      headers: o.body === undefined ? {} : { 'content-type': 'application/json', 'x-fibo': '1' },
      body: o.body === undefined ? undefined : JSON.stringify(o.body),
      signal: o.signal ? AbortSignal.any([o.signal, t]) : t,
    });
  } catch (e) {
    if ((e as Error).name === 'AbortError') throw e;
    throw new ApiError(
      (e as Error).name === 'TimeoutError'
        ? '응답이 너무 늦습니다. 다시 시도해 주세요.'
        : 'Fibo 서버에 연결할 수 없습니다',
      0,
    );
  }
  if (r.status === 401) {
    link.value = 'locked';
    throw new ApiError('이 기기를 먼저 연결해 주세요', 401);
  }
  const j = await r.json().catch(() => null);
  if (!r.ok) throw new ApiError(j?.error ?? `요청이 실패했습니다 (${r.status})`, r.status);
  return j as T;
}
type Handler = (m: any) => void;
const handlers = new Map<string, Set<Handler>>();
export const on = (t: string, f: Handler) => {
  let s = handlers.get(t);
  if (!s) handlers.set(t, (s = new Set()));
  s.add(f);
  return () => {
    s!.delete(f);
  };
};
let ws: WebSocket | null = null,
  tries = 0,
  timer = 0,
  beat = 0,
  heard = 0,
  sub = '';
export function connect() {
  clearTimeout(timer);
  if (ws) {
    ws.onclose = null;
    ws.close();
  }
  const w = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`);
  ws = w;
  heard = Date.now();
  w.onopen = () => {
    tries = 0;
    heard = Date.now();
    batch(() => {
      link.value = 'on';
      offSince.value = 0;
    });
    if (sub) w.send(sub);
    emit('open', null);
  };
  w.onmessage = (e) => {
    heard = Date.now();
    const m = JSON.parse(e.data);
    emit(m.t, m);
  };
  w.onclose = () => {
    if (ws !== w) return;
    ws = null;
    if (link.value !== 'locked') {
      if (link.value !== 'off') offSince.value = Date.now();
      link.value = 'off';
      void fetch('/api/boot')
        .then((r) => {
          if (r.status === 401) link.value = 'locked';
        })
        .catch(() => {});
    }
    timer = window.setTimeout(connect, Math.min(8000, 400 * 1.7 ** tries++));
  };
  clearInterval(beat);
  beat = window.setInterval(() => {
    if (!ws || ws.readyState !== 1) return;
    if (Date.now() - heard > 25000) {
      ws.close();
      return;
    }
    ws.send('{"t":"ping"}');
  }, 9000);
}
const emit = (t: string, m: any) => {
  for (const f of handlers.get(t) ?? []) f(m);
};
export const watch = (focus: string[], list: string[]) => {
  const s = JSON.stringify({ t: 'watch', focus, list });
  if (s === sub) return;
  sub = s;
  if (ws?.readyState === 1) ws.send(s);
};
addEventListener('online', () => {
  tries = 0;
  if (link.value !== 'on') connect();
});
document.addEventListener('visibilitychange', () => {
  if (!document.hidden && link.value === 'off') {
    tries = 0;
    connect();
  }
});
