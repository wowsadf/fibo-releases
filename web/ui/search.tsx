import { kb } from '../keyname.ts';
import { Fragment } from 'preact';
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import { parseInterval, intervalLabel } from '../../shared/bars.ts';
import { TOOLS, toolOf, type ToolType } from '../../shared/drawing.ts';
import { INDICATORS } from '../../shared/indicators.ts';
import { chosung, isChosung } from '../../shared/hangul.ts';
import { BUNDLES } from '../../shared/instruments.ts';
import { digitsOf, formatPrice, isCombo } from '../../shared/symbols.ts';
import {
  GRIDS,
  PHONE,
  active,
  bare,
  addIndicator,
  codeName,
  curList,
  dialog,
  exportCsv,
  drawCount,
  glance,
  learn,
  nameOf,
  openSymbol,
  pickTool,
  replayPick,
  setGrid,
  setInterval_,
  setLayout,
  setSetting,
  snapshot,
  toast,
  togglePanel,
  toggleScale,
  type Sym,
  dark,
  saveList,
} from '../state/app.ts';
import { quoteOf, moved } from '../state/market.ts';
import { api } from '../state/net.ts';
import { Icon } from './icons.tsx';
import { Btn, Dialog, Empty, Pct, cx } from './kit.tsx';

const recentKey = 'fibo-recent';
const recent = (): string[] => {
  try {
    return JSON.parse(localStorage.getItem(recentKey) ?? '[]');
  } catch {
    return [];
  }
};
const remember = (id: string) =>
  localStorage.setItem(recentKey, JSON.stringify([id, ...recent().filter((x) => x !== id)].slice(0, 12)));
const TYPES: [string, string][] = [
  ['', '전체'],
  ['주식', '주식'],
  ['ETF', 'ETF'],
  ['코인', '코인'],
  ['지수', '지수'],
  ['환율', '환율'],
  ['원자재', '원자재'],
  ['선물', '선물'],
  ['금리', '금리·경제'],
  ['비율', '비율·차이'],
];
/** 낱말 없이 묶음만 골랐을 때 앞에 보일 차례와 구역 이름 */
const SHELF: Record<string, string> = {
  지수: '세계 지수',
  환율: '환율',
  원자재: '원자재',
  금리: '금리와 경제지표',
  코인: '코인',
  비율: '비율과 차이',
};
function shelve(type: string, L: Sym[]): { list: Sym[]; heads: Map<string, string> } {
  const heads = new Map<string, string>(),
    B = BUNDLES.find((b) => b.name === SHELF[type]);
  if (!B) return { list: L, heads };
  const by = new Map(L.map((x) => [x.id, x])),
    list: Sym[] = [];
  let head = '';
  for (const x of B.items) {
    if (x[0] === '#') head = x.slice(1);
    const s = by.get(x);
    if (!s) continue;
    if (head) heads.set(x, head);
    head = '';
    by.delete(x);
    list.push(s);
  }
  const rest = [...by.values()];
  if (rest.length) heads.set(rest[0].id, '그 밖');
  return { list: [...list, ...rest], heads };
}
interface Cmd {
  label: string;
  key?: string;
  icon?: string;
  run(): void;
}
/** 명령: Ctrl+K 또는 검색 칸에 '>' */
export const commands = (): Cmd[] => [
  ...(Object.keys(TOOLS) as ToolType[]).map((k) => {
    const t = toolOf(k);
    return { label: `${t.name} 그리기`, key: t.key, icon: t.icon, run: () => pickTool(k) };
  }),
  ...Object.entries(INDICATORS).map(([k, d]) => ({
    label: `${d.name} 지표 추가`,
    icon: 'indicator',
    run: () => addIndicator(k),
  })),
  ...GRIDS.map(([k, n]) => ({ label: `배치: ${n}`, icon: `g${k}`, run: () => setGrid(k) })),
  { label: '로그 눈금', key: 'Alt L', icon: 'chart', run: () => toggleScale('log') },
  { label: '% 눈금', key: 'Alt P', icon: 'chart', run: () => toggleScale('pct') },
  {
    label: '차트 처음 위치로',
    key: 'Alt R',
    icon: 'target',
    run: () => {
      active.value?.chart?.home();
      active.value?.chart?.setAuto(active.value.chart.panes[0], true);
    },
  },
  { label: '바 리플레이', icon: 'replay', run: replayPick },
  { label: '차트 그림으로 저장', icon: 'camera', run: () => void snapshot() },
  { label: '차트 자료를 표로 저장 (CSV)', icon: 'down', run: exportCsv },
  { label: '차트 그림 복사', icon: 'copy', run: () => void snapshot(true) },
  {
    label: dark.value ? '밝은 화면' : '어두운 화면',
    icon: dark.value ? 'sun' : 'moon',
    run: () => setSetting({ theme: dark.value ? 'light' : 'dark' }),
  },
  { label: '관심종목 열기', icon: 'list', run: () => setLayout({ panel: 'watch' }) },
  { label: '그림 목록 열기', icon: 'edit', run: () => setLayout({ panel: 'drawings' }) },
  { label: '알림 열기', icon: 'bell', run: () => setLayout({ panel: 'alerts' }) },
  { label: '뉴스·일정 열기', icon: 'list', run: () => setLayout({ panel: 'news' }) },
  { label: '스크리너 열기', icon: 'search', run: () => setLayout({ bottom: 'screener' }) },
  { label: '전략 만들기', icon: 'edit', run: () => setLayout({ bottom: 'strategy' }) },
  { label: '옆 패널 여닫기', key: 'Alt W', icon: 'list', run: () => togglePanel() },
  { label: '차트만 보기', key: 'Alt 0', icon: 'full', run: () => (bare.value = !bare.value) },
  {
    label: '바탕화면 아이콘, 함께 시작, 끄기',
    icon: 'gear',
    run: () => (dialog.value = { k: 'settings', tab: 'app' }),
  },
  { label: '알림 만들기', key: 'Alt A', icon: 'bell', run: () => (dialog.value = { k: 'alert', a: {} }) },
  { label: 'TradingView 그림 가져오기', icon: 'paste', run: () => (dialog.value = { k: 'import' }) },
  { label: '설정', icon: 'gear', run: () => (dialog.value = { k: 'settings' }) },
  { label: '백업과 복원', icon: 'history', run: () => (dialog.value = { k: 'settings', tab: 'backup' }) },
  { label: '단축키 보기', key: '?', icon: 'keyboard', run: () => (dialog.value = { k: 'help' }) },
];
const norm = (s: string) => s.toLowerCase().replace(/\s/g, '');
export const matches = (label: string, q: string) => {
  const a = norm(label),
    b = norm(q);
  return a.includes(b) || (isChosung(b) && chosung(a).includes(b));
};

export function Search({
  mode,
  start = '',
  onPick,
  onClose,
}: {
  mode?: 'compare' | 'add' | 'pick';
  start?: string;
  onPick?: (id: string) => void;
  onClose(): void;
}) {
  const [q, setQ] = useState(start),
    [type, setType] = useState(''),
    [items, setItems] = useState<Sym[]>([]),
    [i, setI] = useState(0),
    [state, setState] = useState<'idle' | 'busy' | 'fail'>('idle'),
    input = useRef<HTMLInputElement>(null),
    list = useRef<HTMLDivElement>(null),
    seq = useRef(0),
    again = useRef(0),
    [more, setMore] = useState(0);
  useEffect(() => setI(0), [q, type]);
  const cmd = q.startsWith('>') || (mode === undefined && start === '>'),
    text = cmd ? q.replace(/^>/, '').trim() : q.trim(),
    iv =
      !cmd && !mode && /^\d{1,4}[hdwm]?$|^[dwm]$/i.test(text) && !/^\d{3,}$/.test(text)
        ? (() => {
            try {
              return parseInterval(text).id;
            } catch {
              return null;
            }
          })()
        : null;
  useLayoutEffect(() => {
    input.current?.focus();
    const l = start.length;
    input.current?.setSelectionRange(l, l);
  }, []);
  useEffect(() => {
    if (cmd) return;
    if (!text && !type) {
      setItems([]);
      setState('idle');
      return;
    }
    const n = ++seq.current,
      c = new AbortController();
    setState('busy');
    const t = setTimeout(
      () =>
        api<{ items: Sym[]; ready: boolean }>(`search?q=${encodeURIComponent(text)}&type=${encodeURIComponent(type)}`, {
          signal: c.signal,
        })
          .then((r) => {
            if (n === seq.current) {
              learn(r.items);
              setItems(r.items);
              setState('idle');
              // 처음 켠 직후에는 전체 목록을 받는 중이다. 다 받으면 더 찾아 준다
              if (!r.ready) again.current = window.setTimeout(() => n === seq.current && setMore((x) => x + 1), 1500);
            }
          })
          .catch(() => {
            if (n === seq.current && !c.signal.aborted) setState('fail');
          }),
      60,
    );
    return () => {
      clearTimeout(t);
      clearTimeout(again.current);
      c.abort();
    };
  }, [text, type, cmd, more]);
  const cmds = cmd
      ? commands()
          .filter((c) => matches(c.label, text))
          .slice(0, 60)
      : [],
    base: string[] =
      !text && !cmd && !type
        ? [...new Set([...recent(), ...curList.value.body.items.filter((x) => x[0] !== '#')])].slice(0, 30)
        : [],
    shelf = !text && type ? shelve(type, items) : null,
    rows: ({ id: string } | Cmd)[] = cmd ? cmds : shelf ? shelf.list : text ? items : base.map((id) => ({ id })),
    k = Math.min(i, Math.max(0, rows.length - 1));
  // 묶음을 펼쳐 보는 동안에는 그 종목들의 시세도 받는다. 코인은 실시간 연결을 다시 맺게 되므로 뺀다
  useEffect(() => {
    glance.value = shelf && type !== '코인' ? shelf.list.slice(0, 60).map((x) => x.id) : [];
    return () => void (glance.value = []);
  }, [!text && type, items]);
  const pick = (r: { id: string } | Cmd | undefined, keep = false) => {
    if (iv && !r) {
      setInterval_(iv);
      return onClose();
    }
    if (!r) return;
    if ('run' in r) {
      onClose();
      r.run();
      return;
    }
    remember(r.id);
    if (mode === 'compare') {
      const a = active.value!;
      if (r.id === a.c.symbol) return toast('지금 보고 있는 종목입니다');
      a.set({
        compare: a.c.compare.includes(r.id) ? a.c.compare.filter((x) => x !== r.id) : [...a.c.compare, r.id].slice(-7),
      });
      if (!keep) onClose();
    } else if (onPick) {
      onPick(r.id);
      if (!keep) onClose();
    } else {
      openSymbol(r.id);
      onClose();
    }
  };
  useEffect(() => {
    list.current?.querySelector('.on')?.scrollIntoView({ block: 'nearest' });
  }, [k]);
  const key = (e: KeyboardEvent) => {
    if (e.isComposing) return;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      setI((k + (e.key === 'ArrowDown' ? 1 : -1) + rows.length) % Math.max(1, rows.length));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (iv && i === 0 && !items.length) {
        setInterval_(iv);
        onClose();
      } else if (iv && i === 0) {
        setInterval_(iv);
        onClose();
      } else pick(rows[k], e.shiftKey);
    }
  };
  return (
    <Dialog onClose={onClose} class="search" bare title={mode === 'compare' ? '비교할 종목' : '종목 찾기'}>
      <div class="sbox">
        <Icon n="search" />
        <input
          ref={input}
          value={q}
          onInput={(e) => setQ(e.currentTarget.value)}
          onKeyDown={key}
          spellcheck={false}
          autocomplete="off"
          enterkeyhint="search"
          aria-label="종목 찾기"
          placeholder={
            mode === 'compare'
              ? '비교할 종목'
              : mode === 'add'
                ? '목록에 넣을 종목'
                : cmd
                  ? '할 일'
                  : PHONE
                    ? '종목 이름이나 코드'
                    : '종목 이름이나 코드, 초성, 봉 간격. 명령은 > 로 시작'
          }
        />
        {q && (
          <Btn
            icon="close"
            tip="지우기"
            onClick={() => {
              setQ('');
              input.current?.focus();
            }}
          />
        )}
        {PHONE && <Btn onClick={onClose}>취소</Btn>}
      </div>
      {!cmd && (
        <div class="types" role="tablist">
          {TYPES.map(([t, n]) => (
            <button
              type="button"
              role="tab"
              aria-selected={t === type}
              class={cx(t === type && 'on')}
              onClick={() => {
                setType(t);
                input.current?.focus();
              }}
            >
              {n}
            </button>
          ))}
        </div>
      )}
      <div class="results" ref={list} role="listbox">
        {iv && (
          <button
            type="button"
            class={cx('res', 'go', i === 0 && 'on')}
            onClick={() => {
              setInterval_(iv);
              onClose();
            }}
          >
            <Icon n="chart" />
            <b>{intervalLabel(iv)}봉으로 바꾸기</b>
            <kbd>Enter</kbd>
          </button>
        )}
        {!text && !cmd && base.length > 0 && <div class="mh">최근 본 종목과 관심종목</div>}
        {shelf && !shelf.heads.size && items.length > 0 && <div class="mh">많이 찾는 것부터</div>}
        {rows.map((r, j) =>
          'run' in r ? (
            <button
              type="button"
              key={r.label}
              class={cx('res', j === k && 'on')}
              onPointerMove={() => i !== j && setI(j)}
              onClick={() => pick(r)}
            >
              <Icon n={r.icon ?? 'right'} />
              <span class="rn">{r.label}</span>
              {r.key && <kbd>{kb(r.key)}</kbd>}
            </button>
          ) : (
            <Fragment key={r.id}>
              {shelf?.heads.has(r.id) && <div class="mh">{shelf.heads.get(r.id)}</div>}
              <SymRow
                id={r.id}
                s={'name' in r ? (r as unknown as Sym) : undefined}
                on={j === k && !(iv && i === 0)}
                mode={mode}
                hover={() => i !== j && setI(j)}
                pick={() => pick(r, mode === 'add')}
              />
            </Fragment>
          ),
        )}
        {text && !rows.length && state === 'idle' && !iv && (
          <Empty title={cmd ? '그런 명령이 없습니다' : `"${text}"에 맞는 종목이 없습니다`}>
            {!cmd &&
              '코드(AAPL, 005930)나 회사 이름으로 찾아 보세요. 코인은 BTCUSDT, 거래소를 고르려면 OKX:BTC, 두 종목의 비율은 AAPL/QQQ처럼 적습니다.'}
          </Empty>
        )}
        {state === 'fail' && <Empty title="검색 서버에 닿지 않습니다">연결이 돌아오면 다시 찾을 수 있습니다.</Empty>}
        {state === 'busy' && !items.length && <div class="mh">찾는 중</div>}
      </div>
    </Dialog>
  );
}
function SymRow({
  id,
  s,
  on,
  mode,
  pick,
  hover,
}: {
  id: string;
  s?: Sym;
  on: boolean;
  mode?: string;
  pick(): void;
  hover(): void;
}) {
  const q = quoteOf(id).value,
    n = drawCount.value.get(id) ?? 0,
    L = curList.value,
    has = L.body.items.includes(id),
    cmp = mode === 'compare' && active.value?.c.compare.includes(id);
  return (
    <div class={cx('res', 'srow', on && 'on')} role="option" aria-selected={on} onPointerMove={hover}>
      <button type="button" class="hit" onClick={pick}>
        <b class={cx('n', isCombo(id) && 'wide')}>{s?.code ?? codeName(id)}</b>
        <span class="rn">{s ? (s.ko ?? s.name) : nameOf(id)}</span>
        {n > 0 && (
          <span class="dn" title={`그림 ${n}개`}>
            <Icon n="trend" s={14} />
            {n}
          </span>
        )}
        {q && (
          <span class="n rq">
            {formatPrice(q.price, digitsOf(id, q.price))} <Pct v={moved(q)} />
          </span>
        )}
        <small>
          {s?.ex} {!isCombo(id) && s?.type}
        </small>
      </button>
      {cmp && <Icon n="check" />}
      {mode !== 'compare' && (
        <Btn
          icon={has ? 'starOn' : 'star'}
          tip={has ? '관심종목에서 빼기' : '관심종목에 넣기'}
          onClick={() => saveList(L.id, { items: has ? L.body.items.filter((x) => x !== id) : [...L.body.items, id] })}
        />
      )}
    </div>
  );
}
