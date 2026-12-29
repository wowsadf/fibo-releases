import { effect } from '@preact/signals';
import { intervalLabel, parseInterval, type Bars } from '../../shared/bars.ts';
import { toolOf, type Drawing, type Split } from '../../shared/drawing.ts';
import { codeOf, hasQuotes, isCrypto } from '../../shared/symbols.ts';
import {
  applyPlaced,
  checkSplit,
  isDue,
  parseClip,
  placeItem,
  planImport,
  seenIn,
  type ClipDoc,
} from '../../shared/tvclip.ts';
import { RULE, type Placed, type Seen } from '../../shared/tvplace.ts';
import { active, change, dialog, dismiss, openSymbol, toast } from './app.ts';
import * as docs from './docs.ts';
import { api, link } from './net.ts';

/** TradingView 그림 가져오기와, 가져온 그림의 자리 찾기 */
export interface ImportReport {
  add: number;
  update: number;
  same: number;
  bad: { type: string; why: string }[];
  unverified: string[];
  symbols: string[];
  /** 자리를 정하지 못했거나 따로 알려 줄 것이 있는 그림 */
  ids: string[];
  /** 복사할 때 TradingView 화면의 세로 눈금 */
  scale: Record<string, 'lin' | 'log'>;
}
const all = () => docs.list<Drawing>('drawing').map((d) => d.body);

// ── 자리 찾기 ──
let busy: Promise<void> | null = null,
  timer = 0,
  fails = 0;
/** 봉을 세야 하는 그림을 모두 서버에 물어 제자리에 놓는다. 원본은 그림마다 보관돼 있으므로 언제든 다시 할 수 있다. */
export function placeAll(): Promise<void> {
  return (busy ??= run().finally(() => (busy = null)));
}
async function run() {
  const due = all().filter(isDue),
    old = due.filter((d) => d.origin!.rule !== RULE).length;
  if (due.length) await ask(due);
  if (old) toast(`TradingView 그림 ${old}개를 보관해 둔 원본에서 다시 계산했습니다`, 'good');
}
async function ask(list: Drawing[]) {
  const by = new Map<string, Drawing[]>();
  for (const d of list) {
    // 같은 묶음에서 온 그림끼리 화면 위치를 견줄 수 있으므로 묶음마다 따로 묻는다
    const k = `${d.symbol}\n${d.origin!.clip ?? ''}`;
    by.set(k, [...(by.get(k) ?? []), d]);
  }
  let failed: unknown;
  for (const [k, L] of by) {
    try {
      await askGroup(k, L);
    } catch (e) {
      failed = e; // 한 종목을 못 세어도 나머지는 센다
    }
  }
  if (failed) throw failed;
}
async function askGroup(k: string, L: Drawing[]) {
  const [symbol, clip] = k.split('\n'),
    box = clip ? docs.peek<ClipDoc>('import', clip) : undefined,
    known: Seen[] = box ? seenIn(box.sources, symbol) : [],
    r = await api<{ items: Placed[] }>('place', {
      body: { symbol, known, items: L.map(placeItem).filter(Boolean) },
      timeout: 90000,
    });
  const got = new Map(r.items.map((x) => [x.id, x]));
  docs.write(
    L.flatMap((d) => {
      const now = docs.peek<Drawing>('drawing', d.id), // 묻는 사이에 지웠거나 고쳤을 수 있다
        x = got.get(d.id);
      if (!now || !x) return [];
      const body = applyPlaced(now, x);
      return JSON.stringify(body) === JSON.stringify(now) ? [] : [{ kind: 'drawing' as const, id: d.id, body }];
    }),
  );
}
/** 시작할 때 한 번, 그리고 자리를 찾아야 할 그림이 생길 때마다 */
export function startPlacer() {
  let first = true;
  const again = () => {
    if (link.peek() === 'on' && all().some(isDue))
      void placeAll().catch(() => {
        timer = window.setTimeout(again, Math.min(60000, 2000 * 2 ** fails++));
      });
  };
  effect(() => {
    void docs.version('drawing');
    if (!docs.ready.value || link.value !== 'on') return;
    clearTimeout(timer);
    timer = window.setTimeout(
      () => {
        const wait = first ? all().filter((d) => d.wait && d.wait.k !== 'check') : [];
        first = false;
        if (wait.length) void ask(wait).catch(() => {}); // 그사이 쌓인 봉으로 셀 수 있게 됐는지 본다
        if (all().some(isDue))
          void placeAll().then(
            () => {
              fails = 0;
            },
            () => {
              timer = window.setTimeout(again, Math.min(60000, 2000 * 2 ** fails++));
            },
          );
      },
      first ? 600 : 150,
    );
  });
}
export async function retryPlace(d: Drawing) {
  try {
    await ask([d]);
    const n = docs.peek<Drawing>('drawing', d.id);
    toast(n?.wait ? `아직 그릴 수 없습니다. ${waitText(n)}` : '과거 봉을 세어 그렸습니다', n?.wait ? 'info' : 'good');
  } catch (e) {
    toast((e as Error).message, 'bad');
  }
}
/** 실제 봉이 모자란 그림을 거래 달력으로 센 자리에 그린다. 어림이라는 표시는 남긴다 */
export function placeByCalendar(list: Drawing[]) {
  change(
    '거래 달력으로 세어 그리기',
    list.filter(canCount).map((d) => ({
      kind: 'drawing',
      id: d.id,
      body: applyPlaced(d, { id: d.id, t: d.origin!.at!, how: 'calendar', lack: d.wait }),
    })),
  );
}
export const canCount = (d: Drawing) => !!d.origin?.at && (d.wait?.k === 'short' || d.wait?.k === 'source');
/** 봉을 센 방법을 바꾼다 (실제로 있는 봉 ↔ 거래 달력) */
export function countBy(d: Drawing, how: 'bars' | 'calendar') {
  const o = d.origin!,
    t = how === 'bars' ? o.bars : o.cal;
  if (!t || !o.cal) return;
  change('봉 세는 방법 바꾸기', [
    {
      kind: 'drawing',
      id: d.id,
      body: applyPlaced(d, { id: d.id, t, how, bars: o.bars, cal: o.cal, view: o.view, lack: o.lack }),
    },
  ]);
}

// ── 사람에게 하는 말 ──
const day = (t: number) =>
  new Date(t * 1000).toLocaleDateString('ko-KR', { timeZone: 'UTC', year: 'numeric', month: 'long', day: 'numeric' });
const hour = (t: number) =>
  new Date(t * 1000).toLocaleString('ko-KR', {
    timeZone: 'UTC',
    month: 'long',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
const iv = (s: string) => {
  try {
    return `${intervalLabel(parseInterval(s).id)}봉`;
  } catch {
    return `'${s}' 간격 봉`;
  }
};
export const titleOf = (d: Drawing) => d.name || d.text?.slice(0, 30) || toolOf(d.type).name;
/** 왜 아직 그리지 않았는지 */
export function waitText(d: Drawing): string {
  const w = d.wait!;
  if (w.k === 'check')
    return link.value === 'on' ? '과거 봉을 세고 있습니다.' : '서버와 연결되면 과거 봉을 세어 그립니다.';
  if (w.k === 'interval') return `${iv(w.iv)}은 아직 셀 수 없는 간격입니다.`;
  if (w.k === 'source')
    return `이 거래소의 시세를 받을 수 없어 ${iv(w.iv)} ${w.need!.toLocaleString('ko-KR')}개를 셀 수 없습니다.`;
  return `${iv(w.iv)}이 ${day(w.since!)}부터만 있습니다. 더 과거로 ${w.need!.toLocaleString('ko-KR')}봉이 필요합니다.`;
}
/** 봉을 센 방법에 대해 알려 줄 것이 있으면 */
export function placeText(d: Drawing): string {
  const o = d.origin;
  if (!o || d.wait) return '';
  if (o.split)
    return ['복사한 가격의 분할 기준이 실제 봉과 맞지 않아, 봉에 맞는 기준으로 바로잡았습니다.', countText(d)]
      .filter(Boolean)
      .join(' ');
  return countText(d);
}
function countText(d: Drawing): string {
  const o = d.origin!;
  const view = o.view ? `복사할 때의 TradingView 화면(${iv(o.view)}) 위치` : '';
  if (o.lack) {
    const w = `${iv(o.lack.iv)}이 ${o.lack.need!.toLocaleString('ko-KR')}개 모자라 거래 달력으로 세었습니다.`;
    if (o.sure && !view)
      return `${w} 가지고 있는 봉 ${o.sure.toLocaleString('ko-KR')}개가 달력과 같은 종목이라 그 앞도 같은 방법으로 세었습니다.`;
    return view ? `${w} ${view}와 맞습니다.` : `${w} 어림한 자리이니 위치를 확인해 주세요.`;
  }
  if (!o.bars || !o.cal) return '';
  const i = o.bars.reduce((m, t, k) => (Math.abs(t - o.cal![k]) > Math.abs(o.bars![m] - o.cal![m]) ? k : m), 0),
    at = day(o.bars[i]) === day(o.cal[i]) ? hour : day,
    gap = `점 ${i + 1}은 실제로 있는 봉만 세면 ${at(o.bars[i])}, 거래 달력으로 세면 ${at(o.cal[i])}입니다.`;
  if (o.how === 'bars')
    return view ? `${gap} ${view}와 맞는 실제 봉 쪽에 놓았습니다.` : `${gap} 실제 봉 쪽에 놓았습니다.`;
  if (o.how === 'calendar')
    return view ? `${gap} ${view}와 맞는 달력 쪽에 놓았습니다.` : `${gap} 달력 쪽에 놓았습니다.`;
  return `${gap} 둘 다 ${view}와 어긋나, 그 화면이 가리키는 봉에 맞췄습니다.`;
}

// ── 붙여넣기 ──
/** 붙여넣은 내용이 TradingView 자료가 아니면 false */
export function onImport(html: string): boolean {
  try {
    const r = parseClip(html);
    if (!r.found) return false;
    void finish(r).catch((e) => toast((e as Error).message, 'bad', undefined, 8000));
  } catch (e) {
    toast((e as Error).message, 'bad', undefined, 8000);
  }
  return true;
}
/** 분할이 있었던 종목이면 가격이 어느 분할까지 반영한 값인지 실제 봉으로 확인한다 */
async function splits(ids: string[]) {
  const by = Map.groupBy(
    ids.flatMap((i) => docs.peek<Drawing>('drawing', i) ?? []),
    (d) => d.symbol,
  );
  for (const [symbol, L] of by) {
    if (isCrypto(symbol) || !hasQuotes(symbol)) continue;
    const b = await api<Bars & { info: { splits: Split[] } }>(`bars?s=${encodeURIComponent(symbol)}&i=1D`);
    docs.write(
      L.flatMap(({ id }) => {
        const d = docs.peek<Drawing>('drawing', id),
          x = d && checkSplit(d, b.info.splits, b);
        return x && x !== d ? [{ kind: 'drawing' as const, id, body: x }] : [];
      }),
    );
  }
}
async function finish(r: ReturnType<typeof parseClip>) {
  // 원본 묶음부터 저장한다. 그림을 해석하다 잘못돼도 다시 복사할 필요가 없다
  docs.write(
    r.clips
      .filter((c) => !docs.peek('import', c.id))
      .map((c) => ({ kind: 'import' as const, id: c.id, body: { ...c, at: Math.floor(Date.now() / 1000) } })),
  );
  const ok = r.items.flatMap((i) => (i.drawing ? [i.drawing] : [])),
    plan = planImport(ok, all()),
    ch = [...plan.add, ...plan.update].map((d) => ({ kind: 'drawing' as const, id: d.id, body: d }));
  if (ch.length) change(`TradingView 그림 ${ch.length}개 가져오기`, ch);
  docs.write(plan.refresh.map((d) => ({ kind: 'drawing' as const, id: d.id, body: d })));
  await null;
  const ids = [...new Set(ok.map((d) => d.id))];
  if (ids.some((i) => docs.peek<Drawing>('drawing', i)?.wait?.k === 'check') && link.peek() === 'on') {
    let told = 0;
    const slow = setTimeout(() => (told = toast('과거 봉을 세고 있습니다', 'info', undefined, 0)), 500);
    // 이미 돌고 있던 묶음에는 방금 넣은 그림이 없을 수 있어 한 번 더 본다
    for (let i = 0; i < 2 && all().some(isDue); i++) await placeAll().catch(() => {});
    clearTimeout(slow);
    if (told) dismiss(told);
  }
  if (link.peek() === 'on') await splits(ids).catch(() => {}); // 못 물어보면 복사한 자료에 적힌 기준을 따른다
  const now = ids.flatMap((i) => docs.peek<Drawing>('drawing', i) ?? []),
    rep: ImportReport = {
      add: plan.add.length,
      update: plan.update.length,
      same: plan.same,
      bad: r.items.filter((i) => i.problem).map((i) => ({ type: i.tvType, why: i.problem! })),
      unverified: [...new Set(ok.filter((d) => !d.origin!.verified).map((d) => toolOf(d.type).name))],
      symbols: [...new Set(ok.map((d) => d.symbol))],
      ids: now.filter((d) => d.wait || d.origin?.split || (!d.origin?.sure && placeText(d))).map((d) => d.id),
      scale: r.scale,
    },
    fresh = rep.add + rep.update,
    other = rep.symbols.filter((s) => s !== active.value?.c.symbol),
    go = other.length ? { label: `${codeOf(other[0])} 차트 열기`, run: () => openSymbol(other[0]) } : undefined;
  if (rep.bad.length || (fresh && (rep.unverified.length || rep.ids.length || rep.symbols.length > 1)))
    dialog.value = { k: 'imported', r: rep };
  else if (fresh)
    toast(`그림 ${fresh}개를 가져왔습니다${rep.same ? ` (이미 있는 ${rep.same}개는 그대로)` : ''}`, 'good', go);
  else
    toast(
      rep.same > 1 ? `${rep.same}개 모두 이미 가져온 그림입니다` : '이미 가져온 그림입니다. 하나만 남겨 두었습니다.',
      'info',
      go,
    );
}
