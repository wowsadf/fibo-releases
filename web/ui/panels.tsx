import { kb } from '../keyname.ts';
import { Fragment } from 'preact';
import { signal } from '@preact/signals';
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { withJosa } from '../../shared/hangul.ts';
import { condText } from '../../shared/indcond.ts';
import type { Alert, Fired } from '../../server/alerts.ts';
import type { Event as Ev, News } from '../../server/info.ts';
import { intervalLabel } from '../../shared/bars.ts';
import { indexOfPoint, toolOf, type Drawing } from '../../shared/drawing.ts';
import { digitsOf, formatPrice, isCrypto, marketOf } from '../../shared/symbols.ts';
import {
  PHONE,
  active,
  alertProblems,
  chartPref,
  change,
  codeName,
  curList,
  dialog,
  drawCount,
  editDrawing,
  fired,
  layout,
  levelNow,
  loadFired,
  nameOf,
  openSymbol,
  palette,
  quickAlert,
  removeDrawing,
  saveAlert,
  saveList,
  selected,
  setChartPref,
  setLayout,
  toast,
  togglePanel,
  undo,
  watchlists,
} from '../state/app.ts';
import * as docs from '../state/docs.ts';
import { ago, freshness, quoteOf, moved } from '../state/market.ts';
import { api, link } from '../state/net.ts';
import { legible } from '../theme.ts';
import { Icon } from './icons.tsx';
import { Btn, DropMenu, Empty, Pct, Pop, Text, clock, confirmBox, cx, dateText, signed, toneOf } from './kit.tsx';
import { Waiting } from './dialogs.tsx';

export function Panel() {
  const l = layout.value,
    w = useRef<{ x: number; w: number } | null>(null);
  const flip = (
    <button
      type="button"
      class="flip"
      title={l.panel === 'none' ? '패널 열기 (Alt+W)' : '패널 닫기 (Alt+W)'}
      aria-label={l.panel === 'none' ? '패널 열기' : '패널 닫기'}
      onClick={() => togglePanel()}
    >
      <Icon n={l.panel === 'none' ? 'left' : 'right'} s={14} />
    </button>
  );
  if (l.panel === 'none') return <aside class="panel shut">{flip}</aside>;
  return (
    <aside class="panel" style={{ width: `${l.panelW}px` }}>
      {flip}
      <div
        class="edge"
        title="끌어서 너비 조절, 두 번 누르면 닫힘"
        onDblClick={() => togglePanel()}
        onPointerDown={(e) => {
          w.current = { x: e.clientX, w: l.panelW };
          (e.currentTarget as Element).setPointerCapture(e.pointerId);
        }}
        onPointerMove={(e) => {
          if (!w.current) return;
          const x = w.current.w + w.current.x - e.clientX;
          // 끝까지 밀면 닫힌다. 너비는 닫기 전의 것을 기억한다
          if (x < 150) {
            setLayout({ panel: 'none', panelW: w.current.w });
            w.current = null;
          } else setLayout({ panelW: Math.max(260, Math.min(620, x)) });
        }}
        onPointerUp={() => (w.current = null)}
      />
      {l.panel === 'watch' ? (
        <Watch />
      ) : l.panel === 'drawings' ? (
        <Drawings />
      ) : l.panel === 'alerts' ? (
        <Alerts />
      ) : (
        <NewsPanel />
      )}
    </aside>
  );
}
const Head = ({ children, title }: { children?: any; title: any }) => (
  <header class="ph">
    {typeof title === 'string' ? <h2>{title}</h2> : title}
    <span class="gap" />
    {children}
    {!PHONE && <Btn icon="close" tip="닫기" tipKey="Alt W" onClick={() => togglePanel()} />}
  </header>
);

// ── 관심종목 ──
const sortBy = signal<{ k: 'none' | 'name' | 'pct'; d: 1 | -1 }>({ k: 'none', d: 1 });
const FLAGS = ['', 'var(--down)', 'var(--warn)', 'var(--up)', 'var(--pencil)'];
export function Watch() {
  const L = curList.value,
    items = L.body.items,
    so = sortBy.value,
    [drag, setDrag] = useState<{ from: number; to: number } | null>(null),
    [menu, setMenu] = useState<{ x: number; y: number; i: number } | null>(null),
    [ren, setRen] = useState<string | null>(null),
    [folded, setFolded] = useState<Set<string>>(new Set()),
    box = useRef<HTMLDivElement>(null),
    cur = active.value?.c.symbol;
  const rows = useMemo(() => {
    let hide = false;
    const R = items
      .map((id, i) => {
        if (id[0] === '#') {
          hide = folded.has(id);
          return { id, i, hide: false };
        }
        return { id, i, hide };
      })
      .filter((r) => !r.hide);
    return R;
  }, [items, folded]);
  const list =
    so.k === 'none'
      ? rows
      : rows
          .filter((r) => r.id[0] !== '#')
          .sort((a, b) => {
            const v = (id: string) => {
              const q = quoteOf(id).peek();
              return q ? moved(q) : -999;
            };
            return so.d * (so.k === 'pct' ? v(b.id) - v(a.id) : nameOf(a.id).localeCompare(nameOf(b.id), 'ko'));
          });
  useEffect(() => {
    if (so.k === 'pct') {
      const t = setInterval(() => (sortBy.value = { ...sortBy.peek() }), 5000);
      return () => clearInterval(t);
    }
  }, [so.k]);
  const drop = () => {
    if (drag && drag.from !== drag.to) {
      const a = [...items],
        [x] = a.splice(drag.from, 1);
      a.splice(drag.to > drag.from ? drag.to - 1 : drag.to, 0, x);
      saveList(L.id, { items: a }, '관심종목 순서');
    }
    setDrag(null);
  };
  const over = (y: number) => {
    const E = [...box.current!.querySelectorAll<HTMLElement>('[data-i]')];
    for (const e of E) {
      const r = e.getBoundingClientRect();
      if (y < r.top + r.height / 2) return +e.dataset.i!;
    }
    return items.length;
  };
  const flag = (id: string, n: number) => saveList(L.id, { flags: { ...(L.body.flags ?? {}), [id]: n } }, '색 표시'),
    rm = (i: number) => {
      const id = items[i];
      saveList(L.id, { items: items.filter((_, k) => k !== i) }, '관심종목에서 빼기');
      toast(`${withJosa(id[0] === '#' ? id.slice(1) : nameOf(id), '을', '를')} 뺐습니다`, 'info', {
        label: '되돌리기',
        run: undo,
      });
    };
  const lists = watchlists.value,
    nw = () => {
      const id = `w_${Date.now().toString(36)}`;
      change('새 관심목록', [
        ...(docs.list('watchlist').length ? [] : [{ kind: 'watchlist' as const, id: 'main', body: L.body }]),
        { kind: 'watchlist', id, body: { name: '새 목록', items: [], order: lists.length } },
      ]);
      setLayout({ list: id });
      setRen('새 목록');
    };
  return (
    <>
      <Head
        title={
          ren !== null ? (
            <Text
              v={ren}
              set={setRen}
              auto
              label="목록 이름"
              onEnter={() => {
                saveList(L.id, { name: ren.trim() || L.body.name }, '목록 이름');
                setRen(null);
              }}
            />
          ) : (
            <DropMenu
              button={({ toggle, ref }: any) => (
                <button type="button" ref={ref} class="pick" onClick={toggle}>
                  <h2>{L.body.name}</h2>
                  <Icon n="down" s={16} />
                </button>
              )}
              items={() => [
                ...lists.map((l) => ({ label: l.body.name, on: l.id === L.id, run: () => setLayout({ list: l.id }) })),
                { line: true },
                { label: '새 목록', icon: 'plus', run: nw },
                { label: '종목 묶음 넣기', icon: 'list', run: () => (dialog.value = { k: 'bundles' }) },
                { label: '이름 바꾸기', icon: 'edit', run: () => setRen(L.body.name) },
                {
                  label: '구분선 넣기',
                  icon: 'minus',
                  run: () =>
                    saveList(L.id, { items: [...items, `#구분 ${items.filter((x) => x[0] === '#').length + 1}`] }),
                },
                {
                  label: '그림 있는 종목 모두 넣기',
                  icon: 'trend',
                  run: () => {
                    const add = [...drawCount.value.keys()].filter((s) => !items.includes(s));
                    if (!add.length) return void toast('그림이 있는 종목이 이미 모두 들어 있습니다');
                    saveList(L.id, { items: [...items, '#그림 있는 종목', ...add] });
                    toast(`${add.length}개를 넣었습니다`, 'good');
                  },
                },
                lists.length > 1 && {
                  label: '이 목록 지우기',
                  icon: 'trash',
                  danger: true,
                  run: () => {
                    change('관심목록 지우기', [{ kind: 'watchlist', id: L.id, body: null }]);
                    toast(`"${L.body.name}" 목록을 지웠습니다`, 'info', { label: '되돌리기', run: undo });
                  },
                },
              ]}
            />
          )
        }
      >
        <Btn
          icon="plus"
          tip="종목 넣기"
          onClick={() =>
            (dialog.value = {
              k: 'search',
              mode: 'add',
              onPick: (id: string) => {
                const c = curList.peek();
                if (!c.body.items.includes(id)) {
                  saveList(c.id, { items: [...c.body.items, id] });
                  toast(`${nameOf(id)} 추가`, 'good', undefined, 1500);
                }
              },
            })
          }
        />
      </Head>
      <div class="wh">
        <button
          type="button"
          class={cx(so.k === 'name' && 'on')}
          onClick={() =>
            (sortBy.value =
              so.k === 'name' ? (so.d === 1 ? { k: 'name', d: -1 } : { k: 'none', d: 1 }) : { k: 'name', d: 1 })
          }
        >
          종목{so.k === 'name' ? (so.d === 1 ? ' ↑' : ' ↓') : ''}
        </button>
        <span class="gap" />
        <span>현재가</span>
        <button
          type="button"
          class={cx(so.k === 'pct' && 'on')}
          onClick={() =>
            (sortBy.value =
              so.k === 'pct' ? (so.d === 1 ? { k: 'pct', d: -1 } : { k: 'none', d: 1 }) : { k: 'pct', d: 1 })
          }
        >
          등락{so.k === 'pct' ? (so.d === 1 ? ' ↓' : ' ↑') : ''}
        </button>
      </div>
      <div class="scroll wl" ref={box}>
        {!items.length && (
          <Empty icon="list" title="빈 목록입니다">
            <Btn
              kind="line"
              onClick={() =>
                (dialog.value = {
                  k: 'search',
                  mode: 'add',
                  onPick: (id: string) => saveList(curList.peek().id, { items: [...curList.peek().body.items, id] }),
                })
              }
            >
              종목 넣기
            </Btn>
          </Empty>
        )}
        {list.map((r) => {
          const g =
            so.k === 'none'
              ? {
                  onPointerDown: (e: PointerEvent) => {
                    if (e.button || e.pointerType === 'touch') return;
                    const y = e.clientY,
                      up = () => {
                        removeEventListener('pointermove', mv);
                        removeEventListener('pointerup', up);
                        setDrag((d) => {
                          if (d) queueMicrotask(() => dropRef.current());
                          return d;
                        });
                      },
                      mv = (m: PointerEvent) => {
                        if (Math.abs(m.clientY - y) > 5) setDrag({ from: r.i, to: over(m.clientY) });
                      };
                    addEventListener('pointermove', mv);
                    addEventListener('pointerup', up);
                  },
                }
              : {};
          dropRef.current = drop;
          return r.id[0] === '#' ? (
            <Section
              key={r.id + r.i}
              id={r.id}
              i={r.i}
              line={drag?.to === r.i}
              fold={folded.has(r.id)}
              toggle={() =>
                setFolded((f) => {
                  const n = new Set(f);
                  n.has(r.id) ? n.delete(r.id) : n.add(r.id);
                  return n;
                })
              }
              rename={(n) => saveList(L.id, { items: items.map((x, k) => (k === r.i ? '#' + n : x)) })}
              rm={() => rm(r.i)}
              g={g}
            />
          ) : (
            <WRow
              key={r.id}
              id={r.id}
              i={r.i}
              on={r.id === cur}
              line={drag?.to === r.i}
              dragging={drag?.from === r.i}
              flag={L.body.flags?.[r.id] ?? 0}
              g={g}
              menu={(x, y) => setMenu({ x, y, i: r.i })}
              rm={() => rm(r.i)}
            />
          );
        })}
        {drag?.to === items.length && <div class="dropline" />}
      </div>
      {menu && (
        <Pop anchor={menu} onClose={() => setMenu(null)}>
          <div class="menu">
            <div class="flags">
              {FLAGS.map((c, n) => (
                <button
                  type="button"
                  aria-label={n ? `색 ${n}` : '색 없음'}
                  class={cx((L.body.flags?.[items[menu.i]] ?? 0) === n && 'on')}
                  onClick={() => {
                    flag(items[menu.i], n);
                    setMenu(null);
                  }}
                >
                  <i style={{ background: c || 'none' }} />
                </button>
              ))}
            </div>
            {(
              [
                ['차트 열기', 'chart', () => openSymbol(items[menu.i])],
                [
                  '비교에 추가',
                  'compare',
                  () => {
                    const a = active.value!;
                    a.set({ compare: [...new Set([...a.c.compare, items[menu.i]])] });
                  },
                ],
                [
                  '맨 위로',
                  'up',
                  () => saveList(L.id, { items: [items[menu.i], ...items.filter((_, k) => k !== menu.i)] }),
                ],
                ['목록에서 빼기', 'close', () => rm(menu.i)],
              ] as const
            ).map(([n, ic, run]) => (
              <div class="mi-row">
                <button
                  type="button"
                  class="mi"
                  onClick={() => {
                    run();
                    setMenu(null);
                  }}
                >
                  <i>
                    <Icon n={ic} s={18} />
                  </i>
                  <span>{n}</span>
                </button>
              </div>
            ))}
          </div>
        </Pop>
      )}
      {!PHONE && cur && <Detail id={cur} />}
    </>
  );
}
const dropRef = { current: () => {} };
function Section({
  id,
  i,
  line,
  fold,
  toggle,
  rename,
  rm,
  g,
}: {
  id: string;
  i: number;
  line: boolean;
  fold: boolean;
  toggle(): void;
  rename(n: string): void;
  rm(): void;
  g: object;
}) {
  const [e, set] = useState<string | null>(null);
  return (
    <div class={cx('sec', line && 'line')} data-i={i} {...g}>
      {e !== null ? (
        <Text
          v={e}
          set={set}
          auto
          label="구분 이름"
          onEnter={() => {
            rename(e.trim() || id.slice(1));
            set(null);
          }}
        />
      ) : (
        <>
          <button type="button" onClick={toggle} onDblClick={() => set(id.slice(1))}>
            <Icon n={fold ? 'right' : 'down'} s={14} />
            {id.slice(1)}
          </button>
          <Btn icon="edit" tip="이름 바꾸기" onClick={() => set(id.slice(1))} />
          <Btn icon="close" tip="구분선 빼기" onClick={rm} />
        </>
      )}
    </div>
  );
}
function WRow({
  id,
  i,
  on,
  line,
  dragging,
  flag,
  g,
  menu,
  rm,
}: {
  id: string;
  i: number;
  on: boolean;
  line: boolean;
  dragging: boolean;
  flag: number;
  g: object;
  menu(x: number, y: number): void;
  rm(): void;
}) {
  const q = quoteOf(id).value,
    n = drawCount.value.get(id) ?? 0,
    d = q ? moved(q) : NaN,
    last = useRef(q?.price),
    ref = useRef<HTMLElement>(null),
    nm = nameOf(id);
  if (q && last.current !== undefined && q.price !== last.current && ref.current) {
    ref.current.dataset.f = q.price > last.current ? 'up' : 'down';
    const e = ref.current;
    setTimeout(() => delete e.dataset.f, 450);
  }
  last.current = q?.price;
  const fr = freshness(q, null, clock.value, true);
  return (
    <div
      class={cx('w', on && 'on', line && 'line', dragging && 'drag')}
      data-i={i}
      {...g}
      onContextMenu={(e) => {
        e.preventDefault();
        menu(e.clientX, e.clientY);
      }}
    >
      <button
        type="button"
        class="hit"
        onClick={() => {
          openSymbol(id);
          if (PHONE) setLayout({ panel: 'none' });
        }}
      >
        {flag > 0 && <i class="flag" style={{ background: FLAGS[flag] }} />}
        <span class="wn">
          <b>{codeName(id)}</b>
          {n > 0 && (
            <em title={`그림 ${n}개`}>
              <Icon n="trend" s={12} />
              {n}
            </em>
          )}
          <small>{nm}</small>
        </span>
        <span class="wp n">
          <b ref={ref}>{q ? formatPrice(q.price, digitsOf(id, q.price)) : '–'}</b>
          {q?.ext && (
            <small
              title={q.state === 'pre' ? '프리마켓' : marketOf(id) === 'KR' ? '20시까지의 시간외 거래' : '애프터마켓'}
            >
              {q.state === 'pre' ? '프리' : marketOf(id) === 'KR' ? '시간외' : '애프터'}{' '}
              <Pct v={(q.ext.price / q.price - 1) * 100} />
            </small>
          )}
        </span>
        <span class={cx('wc n', toneOf(d))}>
          {q ? `${signed(d)}%` : ''}
          {q && fr.tone === 'warn' && <small class="warn">{fr.text}</small>}
        </span>
      </button>
      <Btn icon="close" class="rm" tip="빼기" onClick={rm} />
    </div>
  );
}
/** 고른 종목의 자세한 값과 메모 */
function Detail({ id }: { id: string }) {
  const q = quoteOf(id).value,
    note = chartPref(id).note ?? '',
    c = active.value,
    // 금리차처럼 0을 오가는 값에 "고점에서 −77%"는 뜻이 없다
    rate = marketOf(id) === 'FRED';
  void c?.rev.value;
  const raw = c?.s?.raw;
  if (!q) return null;
  const f = (x?: number) => (x === undefined ? '–' : formatPrice(x, digitsOf(id, x))),
    b = c?.c.symbol === id && raw && c.s?.info.base === '1d' ? raw.bars : null,
    y = b ? Math.max(0, b.t.length - (isCrypto(id) ? 365 : 252)) : 0,
    hi = b ? Math.max(...b.h.slice(y)) : NaN,
    lo = b ? Math.min(...b.l.slice(y)) : NaN,
    z = b ? b.t.length - 1 : -1,
    // 하루의 시가·고가·저가를 주지 않는 공급원이면 일봉의 마지막 봉에서 읽는다
    rows = (
      [
        ['시가', q.open ?? b?.o[z]],
        ['고가', q.high ?? b?.h[z]],
        ['저가', q.low ?? b?.l[z]],
        ['전일', q.prev],
      ] as [string, number | undefined][]
    ).filter((r) => r[1] !== undefined);
  return (
    <div class="detail">
      <div class="dt">
        <b>{nameOf(id)}</b>
        <span class={cx('n', toneOf(q.price - q.prev))}>{f(q.price)}</span>
      </div>
      <dl class="n">
        {rows.map(([k, v]) => (
          <Fragment key={k}>
            <dt>{k}</dt>
            <dd>{f(v)}</dd>
          </Fragment>
        ))}
        {b && (
          <>
            <dt>52주 고가</dt>
            <dd>
              {f(hi)} {!rate && <Pct v={(q.price / hi - 1) * 100} d={1} />}
            </dd>
            <dt>52주 저가</dt>
            <dd>
              {f(lo)} {!rate && <Pct v={(q.price / lo - 1) * 100} d={1} />}
            </dd>
          </>
        )}
      </dl>
      <textarea
        class="note"
        rows={2}
        placeholder="이 종목에 대한 메모"
        aria-label="메모"
        value={note}
        onChange={(e) => setChartPref(id, { note: e.currentTarget.value.slice(0, 4000) })}
      />
    </div>
  );
}

// ── 그림 목록 ──
export function Drawings() {
  const [all, setAll] = useState(false),
    s = active.value?.c.symbol ?? '',
    [trash, setTrash] = useState<any[] | null>(null),
    D = docs.list<Drawing>('drawing').map((x) => x.body),
    mine = D.filter((d) => d.symbol === s).sort((a, b) => b.z - a.z || b.createdAt - a.createdAt),
    [q, setQ] = useState('');
  const loadTrash = () =>
    api<{ items: any[] }>(`trash${all ? '' : `?s=${encodeURIComponent(s)}`}`)
      .then((r) => setTrash(r.items))
      .catch((e) => toast((e as Error).message, 'bad'));
  const bySym = [...drawCount.value]
    .map(([id, n]) => ({ id, n }))
    .filter(
      (x) =>
        !q ||
        nameOf(x.id).toLowerCase().includes(q.toLowerCase()) ||
        codeName(x.id).toLowerCase().includes(q.toLowerCase()),
    )
    .sort((a, b) => codeName(a.id).localeCompare(codeName(b.id)));
  return (
    <>
      <Head title="그림">
        <Btn icon="paste" tip="TradingView 그림 가져오기" onClick={() => (dialog.value = { k: 'import' })} />
        <Btn
          icon="history"
          tip="지운 그림 되살리기"
          on={!!trash}
          onClick={() => (trash ? setTrash(null) : void loadTrash())}
        />
      </Head>
      <div class="subtabs">
        <button
          type="button"
          class={cx(!all && 'on')}
          onClick={() => {
            setAll(false);
            setTrash(null);
          }}
        >
          이 종목 {mine.length}
        </button>
        <button
          type="button"
          class={cx(all && 'on')}
          onClick={() => {
            setAll(true);
            setTrash(null);
          }}
        >
          종목별 {drawCount.value.size}
        </button>
      </div>
      <div class="scroll">
        {trash ? (
          <>
            <div class="mh">지운 그림 (180일 보관)</div>
            {!trash.length && <Empty title="지운 그림이 없습니다" />}
            {trash.map((t) => (
              <div class="dr" key={t.id}>
                <Icon n={toolOf(t.body.type).icon} />
                <span class="dn1">
                  <b>{t.body.name || toolOf(t.body.type).name}</b>
                  <small>
                    {all && codeName(t.body.symbol) + ', '}
                    {ago(clock.value - t.at)} 지움
                  </small>
                </span>
                <Btn
                  kind="line"
                  onClick={() => {
                    change('그림 되살리기', [{ kind: 'drawing', id: t.id, body: t.body }]);
                    setTrash(trash.filter((x) => x !== t));
                    toast('되살렸습니다', 'good');
                  }}
                >
                  되살리기
                </Btn>
              </div>
            ))}
          </>
        ) : all ? (
          <>
            {D.length > 12 && (
              <div class="pad">
                <Text v={q} set={setQ} ph="종목 찾기" label="그림 있는 종목 찾기" />
              </div>
            )}
            {bySym.map((x) => (
              <button
                type="button"
                class={cx('dr', x.id === s && 'on')}
                key={x.id}
                onClick={() => {
                  openSymbol(x.id);
                }}
              >
                <b class="dc">{codeName(x.id)}</b>
                <span class="dn1">
                  <small>{nameOf(x.id)}</small>
                </span>
                <span class="n mute">{x.n}개</span>
              </button>
            ))}
            {!bySym.length && <Empty icon="trend" title="아직 그림이 없습니다" />}
          </>
        ) : (
          <>
            {!mine.length && (
              <Empty icon="fibChannel" title="이 종목에는 그림이 없습니다">
                <p>{kb('왼쪽 도구로 그리거나, TradingView에서 그림을 복사한 뒤 여기서 Ctrl+V를 누르세요.')}</p>
              </Empty>
            )}
            {mine.some((d) => d.wait) && (
              <div class="waits">
                <div class="mh">아직 그리지 않은 그림</div>
                {mine
                  .filter((d) => d.wait)
                  .map((d) => (
                    <Waiting key={d.id} d={d} />
                  ))}
              </div>
            )}
            {mine
              .filter((d) => !d.wait)
              .map((d) => (
                <DRow key={d.id} d={d} />
              ))}
          </>
        )}
      </div>
    </>
  );
}
function DRow({ d }: { d: Drawing }) {
  const t = toolOf(d.type),
    on = selected.value === d.id,
    L = on ? levelNow(d) : [],
    a = active.value;
  return (
    <>
      <div class={cx('dr', on && 'on', !d.visible && 'dim')}>
        <Icon
          n={t.icon}
          style={{ color: legible(d.levels?.find((l) => l.on)?.color ?? d.style.color, palette.value.desk) } as any}
        />
        <button
          type="button"
          class="dn1"
          onClick={() => {
            a?.chart?.select(d.id);
            if (a?.s) {
              const ax = a.s.axis,
                i = d.points.map((p) => indexOfPoint(ax, p)),
                ch = a.chart!,
                m = Math.max(...i);
              if (m < ch.I(0) || Math.min(...i) > ch.right) ch.goto(d.points.at(-1)!.t);
            }
          }}
          onDblClick={() => (dialog.value = { k: 'drawing', id: d.id })}
        >
          <b>{d.name || d.text?.slice(0, 30) || t.name}</b>
          <small>
            {d.origin ? 'TradingView, ' : ''}
            {dateText(d.createdAt < 1e12 ? d.createdAt * 1000 : d.createdAt, {
              year: '2-digit',
              month: 'numeric',
              day: 'numeric',
            })}
          </small>
        </button>
        <span class="acts">
          <Btn
            icon={d.visible ? 'eye' : 'eyeOff'}
            tip={d.visible ? '숨기기' : '보이기'}
            onClick={() => editDrawing(d.id, { visible: !d.visible }, d.visible ? '그림 숨김' : '그림 보이기')}
          />
          <Btn
            icon={d.locked ? 'lock' : 'unlock'}
            tip={d.locked ? '잠금 풀기' : '잠그기'}
            onClick={() => editDrawing(d.id, { locked: !d.locked }, '그림 잠금')}
          />
          <Btn icon="trash" tip="지우기" onClick={() => removeDrawing(d.id)} />
        </span>
      </div>
      {on && L.length > 0 && (
        <div class="lv n">
          {L.map((l) => (
            <div>
              <i style={{ background: legible(l.color, palette.value.film) }} />
              <span>{d.levels ? `레벨 ${l.level}` : '지금 봉에서'}</span>
              <b>{formatPrice(l.price, digitsOf(d.symbol, l.price))}</b>
              <Btn
                icon="bell"
                tip="이 레벨에 알림"
                onClick={() =>
                  (dialog.value = {
                    k: 'alert',
                    a: { kind: 'drawing', drawing: d.id, symbol: d.symbol, level: l.level },
                  })
                }
              />
            </div>
          ))}
        </div>
      )}
    </>
  );
}

// ── 알림 ──
export const alertText = (a: Alert) => {
  const op = { cross: '닿으면', up: '위로 넘으면', down: '아래로 내려가면' }[a.op];
  if (a.kind === 'price')
    return `${formatPrice(a.price!, digitsOf(a.symbol, a.price!))}에 ${op}`
      .replace('에 위로', '을 위로')
      .replace('에 아래로', ' 아래로');
  if (a.ind) return condText(a.ind, a.op, a.interval);
  if (a.kind === 'condition') return a.expr ?? '';
  const d = docs.peek<Drawing>('drawing', a.drawing!);
  return `${d ? d.name || toolOf(d.type).name : '지워진 그림'}${a.level !== undefined ? ` 레벨 ${a.level}` : ''}에 ${op}`;
};
export function Alerts() {
  const A = docs
      .list<Alert>('alert')
      .map((x) => x.body)
      .sort((a, b) => +b.active - +a.active || b.createdAt - a.createdAt),
    [tab, setTab] = useState<'list' | 'log'>('list'),
    F = fired.value,
    pr = alertProblems.value,
    un = F.filter((f) => !f.seen).length,
    s = active.value?.c.symbol,
    q = s ? quoteOf(s).value : null;
  useEffect(() => {
    if (tab === 'log' && un)
      void api('fired/seen', { body: {} })
        .then(loadFired)
        .catch(() => {});
  }, [tab, un]);
  return (
    <>
      <Head title="알림">
        <Btn
          icon="plus"
          tip="알림 만들기"
          onClick={() => (dialog.value = { k: 'alert', a: q ? { price: q.price } : {} })}
        />
      </Head>
      <div class="subtabs">
        <button type="button" class={cx(tab === 'list' && 'on')} onClick={() => setTab('list')}>
          켜 둔 알림 {A.filter((a) => a.active).length}
        </button>
        <button type="button" class={cx(tab === 'log' && 'on')} onClick={() => setTab('log')}>
          울린 기록{un > 0 && <b class="cnt n">{un}</b>}
        </button>
      </div>
      <div class="scroll">
        {tab === 'list' ? (
          <>
            {!A.length && (
              <Empty icon="bell" title="알림이 없습니다">
                <p>차트를 오른쪽 단추로 누르거나, 그림을 고르고 종 모양을 누르면 그 선에 닿을 때 알려 드립니다.</p>
                {q && (
                  <Btn kind="line" onClick={() => quickAlert(q.price * 1.05)}>
                    지금보다 5% 위에 만들기
                  </Btn>
                )}
              </Empty>
            )}
            {A.map((a) => (
              <div class={cx('al', !a.active && 'dim')} key={a.id}>
                <button
                  type="button"
                  class="dn1"
                  onClick={() => (a.list ? (dialog.value = { k: 'alert', a }) : openSymbol(a.symbol))}
                >
                  <b>
                    {a.list
                      ? `${watchlists.value.find((l) => l.id === a.list)?.body.name ?? '지워진 목록'} 전체`
                      : codeName(a.symbol)}
                    {a.name ? `, ${a.name}` : ''}
                  </b>
                  <span>{alertText(a)}</span>
                  <small>
                    {a.kind === 'condition'
                      ? `${intervalLabel(a.interval)}봉 마감 때${a.list && a.repeat === 'once' ? ', 종목마다 한 번' : ''}`
                      : a.repeat === 'once'
                        ? '한 번'
                        : '봉마다'}
                    {!a.active && ', 꺼짐'}
                  </small>
                  {pr[a.id] && <small class="warn">{pr[a.id]}</small>}
                </button>
                <span class="acts">
                  <Btn
                    icon={a.active ? 'pause' : 'play'}
                    tip={a.active ? '끄기' : '다시 켜기'}
                    onClick={() => saveAlert({ ...a, active: !a.active })}
                  />
                  <Btn icon="gear" tip="고치기" onClick={() => (dialog.value = { k: 'alert', a })} />
                  <Btn
                    icon="trash"
                    tip="지우기"
                    onClick={() => {
                      change('알림 지우기', [{ kind: 'alert', id: a.id, body: null }]);
                      toast('알림을 지웠습니다', 'info', { label: '되돌리기', run: undo });
                    }}
                  />
                </span>
              </div>
            ))}
            {A.some((a) => !a.active) && (
              <div class="pad">
                <Btn
                  kind="line"
                  onClick={async () => {
                    const off = A.filter((a) => !a.active);
                    if (await confirmBox('꺼진 알림 지우기', `꺼진 알림 ${off.length}개를 지웁니다.`, '지우기', true))
                      change(
                        '꺼진 알림 지우기',
                        off.map((a) => ({ kind: 'alert', id: a.id, body: null })),
                      );
                  }}
                >
                  꺼진 알림 모두 지우기
                </Btn>
              </div>
            )}
          </>
        ) : (
          <>
            {!F.length && <Empty icon="bell" title="아직 울린 알림이 없습니다" />}
            {F.map((f: Fired) => (
              <button type="button" class={cx('al', !f.seen && 'new')} key={f.id} onClick={() => openSymbol(f.symbol)}>
                <span class="dn1">
                  <b>{f.title}</b>
                  <span>{f.detail}</span>
                  <small>{dateText(f.at)}</small>
                </span>
              </button>
            ))}
          </>
        )}
      </div>
      <p class="pfoot">
        꺼져 있던 동안 지나간 일은 다시 켤 때 찾아 알려 드립니다.{' '}
        <button type="button" class="link" onClick={() => (dialog.value = { k: 'settings', tab: 'notify' })}>
          컴퓨터가 꺼져도 받기
        </button>
      </p>
    </>
  );
}

// ── 뉴스와 일정 ──
export function NewsPanel() {
  const s = active.value?.c.symbol ?? '',
    [tab, setTab] = useState<'news' | 'cal'>('news'),
    [N, setN] = useState<{ s: string; items: News[]; at: number; stale?: string } | null>(null),
    [E, setE] = useState<{ events: Ev[]; notes: string[] } | null>(null),
    [err, setErr] = useState(''),
    [mine, setMine] = useState(false),
    [again, setAgain] = useState(0),
    on = link.value === 'on';
  useEffect(() => {
    if (tab !== 'news' || !s) return;
    let ok = true;
    setErr('');
    api(`news?s=${encodeURIComponent(s)}`)
      .then((r) => ok && setN({ s, items: r.data ?? [], at: Date.now(), stale: r.error }))
      .catch((e) => ok && setErr((e as Error).message));
    return () => {
      ok = false;
    };
  }, [s, tab, on]);
  useEffect(() => {
    if (tab !== 'cal') return;
    let ok = true;
    setErr('');
    api(`events?s=${encodeURIComponent(s)}`)
      .then((r) => {
        if (!ok) return;
        setE(r);
        if (r.late) setTimeout(() => ok && setAgain((x) => x + 1), 3000);
      })
      .catch((e) => ok && setErr((e as Error).message));
    return () => {
      ok = false;
    };
  }, [tab, s, on, again]);
  const own = docs
      .list<{ title: string; at: number }>('event')
      .map((e) => ({ at: e.body.at * 1000, allDay: true, title: e.body.title, kind: '메모' as const, id: e.id })),
    days = useMemo(() => {
      const m = new Map<string, any[]>(),
        T = Date.now() - 864e5;
      for (const e of [...(E?.events ?? []), ...own]
        .filter((e) => e.at > T && (!mine || (e as Ev).symbol || (e as any).id))
        .sort((a, b) => a.at - b.at)
        .slice(0, 200)) {
        const k = new Intl.DateTimeFormat('ko-KR', {
          month: 'long',
          day: 'numeric',
          weekday: 'short',
          ...(e.allDay ? { timeZone: 'UTC' } : {}),
        }).format(e.at);
        m.set(k, [...(m.get(k) ?? []), e]);
      }
      return [...m];
    }, [E, own.length, mine]);
  return (
    <>
      <Head title={tab === 'news' ? '뉴스' : '일정'}>
        {tab === 'cal' && <Btn icon="plus" tip="내 일정 적기" onClick={() => (dialog.value = { k: 'event' })} />}
      </Head>
      <div class="subtabs">
        <button type="button" class={cx(tab === 'news' && 'on')} onClick={() => setTab('news')}>
          {codeName(s)} 뉴스
        </button>
        <button type="button" class={cx(tab === 'cal' && 'on')} onClick={() => setTab('cal')}>
          일정
        </button>
        {tab === 'cal' && (
          <>
            <span class="gap" />
            <button type="button" class={cx(mine && 'on')} aria-pressed={mine} onClick={() => setMine(!mine)}>
              내 종목만
            </button>
          </>
        )}
      </div>
      <div class="scroll">
        {err && <Empty title="불러오지 못했습니다">{err}</Empty>}
        {tab === 'news' ? (
          <>
            {!N && !err && <Skeleton />}
            {N?.s === s &&
              N.items.map((n) => (
                <a
                  class="nw"
                  href={/^https?:/.test(n.url) ? n.url : undefined}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  <b>{n.title}</b>
                  <small>
                    {n.from}, {ago(clock.value - (n.at < 1e12 ? n.at * 1000 : n.at))}
                  </small>
                </a>
              ))}
            {N?.s === s && !N.items.length && <Empty title="최근 뉴스가 없습니다" />}
          </>
        ) : (
          <>
            {!E && !err && <Skeleton />}
            {days.map(([d, L]) => (
              <div class="day">
                <div class="mh">{d}</div>
                {L.map((e) => (
                  <div class="ev">
                    <span class="n et">
                      {e.allDay
                        ? ''
                        : new Intl.DateTimeFormat('ko-KR', {
                            hour: '2-digit',
                            minute: '2-digit',
                            hour12: false,
                          }).format(e.at)}
                    </span>
                    <span class={cx('ek', e.impact === '높음' && 'hi')}>{e.kind}</span>
                    <span class="en">
                      {e.title}
                      {e.forecast && (
                        <small>
                          {' '}
                          예상 {e.forecast}
                          {e.previous && `, 이전 ${e.previous}`}
                        </small>
                      )}
                    </span>
                    {e.id && (
                      <Btn
                        icon="close"
                        tip="지우기"
                        onClick={() => change('일정 지우기', [{ kind: 'event', id: e.id, body: null }])}
                      />
                    )}
                  </div>
                ))}
              </div>
            ))}
            {E?.notes?.map((n) => (
              <p class="pfoot">{n}</p>
            ))}
          </>
        )}
      </div>
      {tab === 'cal' && <p class="pfoot">시각은 이 기기의 시간대입니다.</p>}
    </>
  );
}
export const Skeleton = () => (
  <div class="skel" role="status" aria-label="불러오는 중">
    {[70, 90, 55, 80, 65, 75].map((w) => (
      <i style={{ width: `${w}%` }} />
    ))}
  </div>
);
