import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import type { Row as SRow } from '../../server/screener.ts';
import { compact } from '../../shared/drawing.ts';
import type { ScriptResult } from '../../shared/script.ts';
import { digitsOf, formatPrice } from '../../shared/symbols.ts';
import {
  active,
  change,
  codeName,
  dark,
  dialog,
  layout,
  openSymbol,
  palette,
  runInWorker,
  setLayout,
  toast,
  undo,
} from '../state/app.ts';
import * as docs from '../state/docs.ts';
import { ago } from '../state/market.ts';
import { api, on } from '../state/net.ts';
import { openScript } from './chartview.tsx';
import { EXPR } from './dialogs.tsx';
import { SAMPLES } from './samples.ts';
import {
  Btn,
  Drop,
  DropMenu,
  Empty,
  Num,
  Pct,
  Select,
  Switch,
  Text,
  clock,
  cx,
  dateText,
  pct,
  signed,
  toneOf,
} from './kit.tsx';

export function Bottom() {
  const l = layout.value,
    g = useRef<{ y: number; h: number } | null>(null);
  if (l.bottom === 'none') return null;
  return (
    <section class="bottom" style={{ height: `${l.bottomH}px` }}>
      <div
        class="edge"
        title="끌어서 높이 조절, 두 번 누르면 닫힘"
        onDblClick={() => setLayout({ bottom: 'none' })}
        onPointerDown={(e) => {
          g.current = { y: e.clientY, h: l.bottomH };
          (e.currentTarget as Element).setPointerCapture(e.pointerId);
        }}
        onPointerMove={(e) => {
          if (!g.current) return;
          const y = g.current.h + g.current.y - e.clientY;
          if (y < 90) {
            setLayout({ bottom: 'none', bottomH: g.current.h });
            g.current = null;
          } else setLayout({ bottomH: Math.max(180, Math.min(innerHeight - 260, y)) });
        }}
        onPointerUp={() => (g.current = null)}
      />
      {l.bottom === 'screener' ? <Screener /> : <Strategy />}
    </section>
  );
}

// ── 스크리너 ──
const UNI: [string, string][] = [
  ['sp500', 'S&P 500'],
  ['ndx', '나스닥 100'],
  ['watch', '내 관심종목'],
  ['kospi', '코스피'],
  ['kosdaq', '코스닥'],
  ['crypto', '코인'],
];
const money = (id: string, v: number) => (id.startsWith('KR:') || id.endsWith('KRW') ? compact(v) : '$' + compact(v));
type K = keyof SRow;
const COLS: [K, string, (r: SRow) => any, string][] = [
  ['price', '현재가', (r) => formatPrice(r.price, digitsOf(r.id, r.price)), '마지막 일봉 종가'],
  ['d1', '1일', (r) => <Pct v={r.d1} />, ''],
  ['w1', '1주', (r) => <Pct v={r.w1} d={1} />, ''],
  ['m1', '1개월', (r) => <Pct v={r.m1} d={1} />, ''],
  ['m3', '3개월', (r) => <Pct v={r.m3} d={1} />, ''],
  ['y1', '1년', (r) => <Pct v={r.y1} d={1} />, ''],
  ['value', '거래대금', (r) => money(r.id, r.value), '마지막 날 거래량 × 종가'],
  ['rvol', '거래량 배수', (r) => (Number.isFinite(r.rvol) ? r.rvol.toFixed(2) : '–'), '20일 평균 거래량에 견준 배수'],
  ['rsi', 'RSI', (r) => r.rsi.toFixed(1), 'RSI 14일'],
  ['atr', '변동폭', (r) => r.atr.toFixed(1) + '%', '14일 ATR ÷ 가격'],
  ['s50', '50일선', (r) => <Pct v={r.s50} d={1} />, '50일 이동평균과의 거리'],
  ['s200', '200일선', (r) => <Pct v={r.s200} d={1} />, '200일 이동평균과의 거리'],
  ['hi52', '52주 고가', (r) => <Pct v={r.hi52} d={1} />, '52주 고가와의 거리'],
];
const store = {
  u: 'sp500',
  expr: '',
  rows: [] as SRow[],
  meta: null as null | { failed: number; total: number; oldest: number },
  sort: 'value' as K,
  dir: -1,
  filters: [] as { k: K; op: '>' | '<'; v: number }[],
};
export function Screener() {
  const [, re] = useState(0),
    up = () => re((x) => x + 1),
    S = store,
    [busy, setBusy] = useState(false),
    [prog, setProg] = useState<[number, number] | null>(null),
    [err, setErr] = useState(''),
    [ed, setEd] = useState(S.expr),
    n = useRef(0);
  const run = (u = S.u, expr = S.expr) => {
    const id = ++n.current;
    S.u = u;
    S.expr = expr;
    setBusy(true);
    setErr('');
    setProg(null);
    api('screener', { body: { u, expr }, timeout: 180000 })
      .then((r) => {
        if (id !== n.current) return;
        S.rows = r.rows;
        S.meta = r;
        if (r.error) setErr(r.error);
      })
      .catch((e) => {
        if (id === n.current) {
          setErr((e as Error).message);
          S.rows = [];
          S.meta = null;
        }
      })
      .finally(() => {
        if (id === n.current) {
          setBusy(false);
          setProg(null);
        }
      });
    up();
  };
  useEffect(
    () =>
      on('screen', (m) => {
        if (m.u === S.u) setProg([m.done, m.all]);
      }),
    [],
  );
  useEffect(() => {
    if (!S.rows.length) run();
  }, []);
  const V = useMemo(
      () =>
        S.rows
          .filter((r) =>
            S.filters.every((f) => {
              const v = r[f.k] as number;
              return f.op === '>' ? v > f.v : v < f.v;
            }),
          )
          .sort((a, b) => {
            const x = a[S.sort],
              y = b[S.sort];
            return typeof x === 'string'
              ? S.dir * x.localeCompare(String(y), 'ko')
              : S.dir * (((x as number) || -1e99) - ((y as number) || -1e99));
          }),
      [S.rows, S.sort, S.dir, JSON.stringify(S.filters)],
    ),
    head = (k: K) => {
      if (S.sort === k) S.dir = -S.dir;
      else {
        S.sort = k;
        S.dir = k === 'name' ? 1 : -1;
      }
      up();
    },
    cur = active.value?.c.symbol,
    presets = docs.list<{ name: string; screen?: any }>('preset').filter((p) => p.body.screen),
    [nm, setNm] = useState('');
  return (
    <div class="scr">
      <header class="bh">
        <Select label="종목 묶음" v={S.u} set={(u) => run(u)} items={UNI} />
        <div class="filters">
          {S.filters.map((f, i) => (
            <span class="filter">
              <Select
                label="항목"
                v={f.k}
                set={(k) => {
                  f.k = k as K;
                  up();
                }}
                items={COLS.map((c) => [c[0], c[1]])}
              />
              <Select
                label="비교"
                v={f.op}
                set={(o) => {
                  f.op = o as '>';
                  up();
                }}
                items={[
                  ['>', '>'],
                  ['<', '<'],
                ]}
              />
              <Num
                v={f.v}
                label="값"
                w={64}
                set={(v) => {
                  f.v = v;
                  up();
                }}
              />
              <Btn
                icon="close"
                tip="거르기 빼기"
                onClick={() => {
                  S.filters.splice(i, 1);
                  S.filters = [...S.filters];
                  up();
                }}
              />
            </span>
          ))}
          <Btn
            icon="plus"
            label="거르기"
            onClick={() => {
              S.filters = [...S.filters, { k: 'rsi', op: '<', v: 30 }];
              up();
            }}
          />
          <Drop
            side="top"
            button={({ toggle, ref }) => (
              <span ref={ref}>
                <Btn icon="edit" label={S.expr ? '조건식 켜짐' : '조건식'} on={!!S.expr} onClick={toggle} />
              </span>
            )}
          >
            {(close) => (
              <div class="expr">
                <div class="mh">일봉으로 확인하는 조건식</div>
                <Text area={3} mono v={ed} set={setEd} label="조건식" ph="ta.crossover(close, ta.sma(close, 20))" />
                <div class="chips">
                  {EXPR.map(([t, e]) => (
                    <Btn kind="line" label={t} onClick={() => setEd(e)} />
                  ))}
                </div>
                <div class="end">
                  <Btn
                    onClick={() => {
                      setEd('');
                      run(S.u, '');
                      close();
                    }}
                  >
                    지우기
                  </Btn>
                  <Btn
                    kind="fill"
                    onClick={() => {
                      run(S.u, ed.trim());
                      close();
                    }}
                  >
                    찾기
                  </Btn>
                </div>
              </div>
            )}
          </Drop>
        </div>
        <span class="gap" />
        <span class="mute n">
          {busy
            ? prog
              ? `${prog[1]}개 중 ${prog[0]}개 확인`
              : '준비 중'
            : S.meta
              ? `${V.length}개, ${ago(clock.value - S.meta.oldest)} 자료${S.meta.failed ? `, ${S.meta.failed}개는 받지 못함` : ''}`
              : ''}
        </span>
        <Drop
          side="top"
          align="end"
          button={({ toggle, ref }) => (
            <span ref={ref}>
              <Btn icon="star" tip="검색 저장" onClick={toggle} />
            </span>
          )}
        >
          {(close) => (
            <div class="lays">
              <div class="mh">저장한 검색</div>
              <div class="presets">
                {presets.map((p) => (
                  <div class="pre">
                    <button
                      type="button"
                      onClick={() => {
                        S.filters = structuredClone(p.body.screen.filters);
                        S.sort = p.body.screen.sort;
                        S.dir = p.body.screen.dir;
                        setEd(p.body.screen.expr);
                        run(p.body.screen.u, p.body.screen.expr);
                        close();
                      }}
                    >
                      {p.body.name}
                    </button>
                    <Btn
                      icon="trash"
                      tip="지우기"
                      onClick={() => change('저장한 검색 지우기', [{ kind: 'preset', id: p.id, body: null }])}
                    />
                  </div>
                ))}
                <div class="pre">
                  <Text v={nm} set={setNm} ph="이 검색의 이름" label="이름" />
                  <Btn
                    kind="line"
                    onClick={() => {
                      if (nm.trim()) {
                        docs.put('preset', `s_${Date.now().toString(36)}`, {
                          name: nm.trim(),
                          screen: { u: S.u, expr: S.expr, filters: S.filters, sort: S.sort, dir: S.dir },
                        });
                        setNm('');
                      }
                    }}
                  >
                    저장
                  </Btn>
                </div>
              </div>
            </div>
          )}
        </Drop>
        <DropMenu
          align="end"
          side="top"
          button={({ toggle, ref }: any) => (
            <span ref={ref}>
              <Btn icon="more" tip="더보기" onClick={toggle} />
            </span>
          )}
          items={() => [
            { label: '다시 받기', icon: 'replay', run: () => run() },
            {
              label: '결과를 새 관심목록으로',
              icon: 'list',
              run: () => {
                const id = `w_${Date.now().toString(36)}`;
                change('스크리너 결과 저장', [
                  {
                    kind: 'watchlist',
                    id,
                    body: {
                      name: `${UNI.find((x) => x[0] === S.u)![1]} ${dateText(Date.now(), { month: 'numeric', day: 'numeric' })}`,
                      items: V.slice(0, 200).map((r) => r.id),
                      order: Date.now(),
                    },
                  },
                ]);
                setLayout({ list: id, panel: 'watch' });
                toast(`${Math.min(200, V.length)}개를 새 목록으로 만들었습니다`, 'good', {
                  label: '되돌리기',
                  run: undo,
                });
              },
            },
          ]}
        />
        <Btn icon="close" tip="닫기" onClick={() => setLayout({ bottom: 'none' })} />
      </header>
      {err && <p class="warn pad">{err}</p>}
      <div class="tw">
        <table class={cx('tb', busy && 'busy')}>
          <thead>
            <tr>
              <th class="l">
                <button type="button" onClick={() => head('name')}>
                  종목{S.sort === 'name' ? (S.dir > 0 ? ' ↑' : ' ↓') : ''}
                </button>
              </th>
              {COLS.map(([k, t, , tip]) => (
                <th title={tip}>
                  <button type="button" onClick={() => head(k)}>
                    {t}
                    {S.sort === k ? (S.dir > 0 ? ' ↑' : ' ↓') : ''}
                  </button>
                </th>
              ))}
              <th class="l">업종</th>
            </tr>
          </thead>
          <tbody>
            {V.slice(0, 600).map((r) => (
              <tr key={r.id} class={cx(r.id === cur && 'on')} onClick={() => openSymbol(r.id)}>
                <td class="l">
                  <button type="button">
                    <b>{codeName(r.id)}</b>
                    <span>{r.name}</span>
                  </button>
                </td>
                {COLS.map(([k, , f]) => (
                  <td class="n">{f(r)}</td>
                ))}
                <td class="l mute">{r.sector ?? ''}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {!V.length && !busy && !err && (
          <Empty icon="search" title="맞는 종목이 없습니다">
            거르기를 줄이거나 다른 묶음을 골라 보세요.
          </Empty>
        )}
      </div>
    </div>
  );
}

// ── 전략 ──
export function Strategy() {
  const L = docs.list<{ name: string; source: string; at: number }>('script').sort((a, b) => b.body.at - a.body.at),
    a = active.value,
    c = a?.cfg.value,
    [id, setId] = useState<string | null>(() => c?.scripts[0]?.id ?? L[0]?.id ?? null),
    doc = L.find((x) => x.id === id),
    [src, setSrc] = useState(doc?.body.source ?? SAMPLES[0].source),
    [name, setName] = useState(doc?.body.name ?? SAMPLES[0].name),
    [res, setRes] = useState<{ r?: ScriptResult; error?: string } | null>(null),
    [busy, setBusy] = useState(false),
    [tab, setTab] = useState<'sum' | 'trades' | 'code'>('code'),
    [inp, setInp] = useState<Record<string, any>>({}),
    seq = useRef(0),
    dirty = src !== doc?.body.source || name !== doc?.body.name;
  void a?.rev.value;
  const open = (i: string) => {
    const d = docs.peek<any>('script', i);
    if (d) {
      setId(i);
      setSrc(d.source);
      setName(d.name);
      setRes(null);
      setInp({});
    }
  };
  useEffect(() => {
    openScript.current = open;
    return () => {
      openScript.current = null;
    };
  }, []);
  const run = async (s = src, I = inp) => {
    if (!a?.s || !c) return;
    const n = ++seq.current;
    setBusy(true);
    const r = await runInWorker(s, a.s.bars, a.s.axis.cal.id, I, c.symbol);
    if (n !== seq.current) return;
    setBusy(false);
    setRes(r);
    if (r.r && r.r.strategy && tab === 'code') setTab('sum');
  };
  const save = () => {
      const i = id && doc ? id : `s_${Date.now().toString(36)}`;
      change('스크립트 저장', [
        { kind: 'script', id: i, body: { name: name.trim() || '이름 없음', source: src, at: Date.now() } },
      ]);
      setId(i);
      return i;
    },
    onChart = !!id && !!c?.scripts.some((x) => x.id === id),
    put = () => {
      const i = save();
      if (!a) return;
      if (onChart) {
        a.set({ scripts: a.c.scripts.map((x) => (x.id === i ? { ...x, inputs: inp } : x)) });
        a.runScripts();
      } else a.set({ scripts: [...a.c.scripts, { id: i, inputs: inp }] });
      a.runScripts();
      void run();
    };
  const R = res?.r,
    rp = R?.report,
    key = c ? `${c.symbol}|${c.interval}|${c.ext}` : '';
  useEffect(() => {
    if (res && a?.status.value === 'ready') void run();
  }, [key, a?.status.value]);
  const code = (
    <div class="code-side">
      <Editor v={src} set={setSrc} run={() => void run()} err={res?.error} />
    </div>
  );
  return (
    <div class="strat">
      <header class="bh">
        <DropMenu
          side="top"
          button={({ toggle, ref }: any) => (
            <button type="button" ref={ref} class="pick" onClick={toggle}>
              <b>{name}</b>
              {dirty && <span class="mute">저장 안 됨</span>}
            </button>
          )}
          items={() => [
            { head: '내 스크립트' },
            ...L.map((x) => ({ label: x.body.name, on: x.id === id, run: () => open(x.id) })),
            { line: true },
            { head: '예제에서 시작' },
            ...SAMPLES.map((s) => ({
              label: s.name,
              run: () => {
                setId(null);
                setSrc(s.source);
                setName(s.name);
                setRes(null);
                setInp({});
                setTab('code');
              },
            })),
            doc && { line: true },
            doc && {
              label: '이 스크립트 지우기',
              icon: 'trash',
              danger: true,
              run: () => {
                change('스크립트 지우기', [{ kind: 'script', id: doc.id, body: null }]);
                setId(null);
                toast('지웠습니다', 'info', { label: '되돌리기', run: undo });
              },
            },
          ]}
        />
        <div class="subtabs in">
          {(
            [
              ['code', '코드'],
              ['sum', '성과'],
              ['trades', `거래${R ? ` ${R.trades.length}` : ''}`],
            ] as const
          ).map(([k, n]) => (
            <button type="button" class={cx(tab === k && 'on')} onClick={() => setTab(k)}>
              {n}
            </button>
          ))}
        </div>
        <span class="gap" />
        {c && (
          <span class="mute">
            {codeName(c.symbol)} {c.interval}, {a?.s?.bars.t.length.toLocaleString() ?? 0}봉
          </span>
        )}
        <Btn
          icon="play"
          kind="fill"
          label={busy ? '계산 중' : '실행'}
          disabled={busy}
          tip="실행"
          tipKey="Ctrl Enter"
          onClick={() => void run()}
        />
        <Btn kind="line" label={onChart ? '차트에 반영' : '차트에 올리기'} onClick={put} />
        <Btn
          kind="line"
          label="저장"
          disabled={!dirty}
          onClick={() => {
            save();
            toast('저장했습니다', 'good', undefined, 1500);
          }}
        />
        <Btn icon="keyboard" tip="문법 도움말" onClick={() => (dialog.value = { k: 'syntax' })} />
        <Btn icon="close" tip="닫기" onClick={() => setLayout({ bottom: 'none' })} />
      </header>
      <div class={cx('sbox2', tab)}>
        {tab === 'code' ? (
          <>
            {code}
            <div class="side">
              <label class="fld">
                <span>이름</span>
                <Text v={name} set={setName} label="스크립트 이름" />
              </label>
              {res?.error && (
                <p class="bad" role="alert">
                  {res.error}
                </p>
              )}
              {R?.warnings.map((w) => (
                <p class="warn">{w}</p>
              ))}
              <Inputs
                R={R}
                v={inp}
                set={(v) => {
                  setInp(v);
                  void run(src, v);
                }}
              />
              {!res && (
                <p class="mute">
                  Pine Script와 비슷한 문법입니다. TradingView에서 쓰던 간단한 전략은 대부분 그대로 붙여넣어도 됩니다.
                  지원하지 않는 함수는 몇 번째 줄인지 알려 드립니다.
                </p>
              )}
              {R && !R.strategy && <p class="good">계산했습니다. 차트에 올리면 보입니다.</p>}
            </div>
          </>
        ) : !R ? (
          <Empty title={res?.error ? '실행하지 못했습니다' : '아직 실행하지 않았습니다'}>
            {res?.error ?? '실행을 누르면 지금 차트의 봉으로 시험합니다.'}
          </Empty>
        ) : tab === 'sum' ? (
          rp ? (
            <Summary R={R} />
          ) : (
            <Empty title="전략이 아니라 지표입니다">strategy()로 시작하는 스크립트만 매매 성과가 나옵니다.</Empty>
          )
        ) : (
          <Trades R={R} />
        )}
      </div>
    </div>
  );
}
function Inputs({ R, v, set }: { R?: ScriptResult; v: Record<string, any>; set(v: Record<string, any>): void }) {
  if (!R?.inputs.length) return null;
  return (
    <div class="inputs">
      <div class="mh">설정값</div>
      {R.inputs.map((i) => (
        <label class="fld">
          <span>{i.title}</span>
          {i.type === 'bool' ? (
            <Switch label={i.title} on={v[i.id] ?? i.def} set={(x) => set({ ...v, [i.id]: x })} />
          ) : i.options ? (
            <Select
              label={i.title}
              v={String(v[i.id] ?? i.def)}
              set={(x) => set({ ...v, [i.id]: typeof i.def === 'number' ? +x : x })}
              items={i.options.map((o) => [String(o), String(o)])}
            />
          ) : typeof i.def === 'number' ? (
            <Num
              label={i.title}
              v={v[i.id] ?? i.def}
              min={i.min}
              max={i.max}
              step={i.step ?? 1}
              int={i.type === 'int'}
              set={(x) => set({ ...v, [i.id]: x })}
            />
          ) : (
            <Text label={i.title} v={String(v[i.id] ?? i.def)} set={(x) => set({ ...v, [i.id]: x })} />
          )}
        </label>
      ))}
    </div>
  );
}
const won = (x: number) =>
  !Number.isFinite(x) ? '–' : Math.abs(x) >= 1e6 ? compact(x) : x.toLocaleString('ko-KR', { maximumFractionDigits: 0 });
function Summary({ R }: { R: ScriptResult }) {
  const r = R.report!,
    s = R.settings!,
    few = r.trades < 30;
  const I: [string, any, string?][] = [
    ['순이익', <b class={toneOf(r.net)}>{pct(r.netPct)}</b>, won(r.net)],
    ['가만히 보유했다면', pct(r.holdPct), won(r.hold)],
    ['최대 낙폭', `−${r.maxDdPct.toFixed(2)}%`, won(r.maxDd)],
    ['승률', `${r.winRate.toFixed(1)}%`, `${r.trades}번 중 ${r.wins}번`],
    ['손익비', Number.isFinite(r.pf) ? r.pf.toFixed(2) : '–', '번 돈 ÷ 잃은 돈'],
    ['거래당 평균', won(r.avg), `평균 ${r.avgBars.toFixed(0)}봉`],
    ['연 수익률', pct(r.cagr), `${r.years.toFixed(1)}년`],
    ['샤프', Number.isFinite(r.sharpe) ? r.sharpe.toFixed(2) : '–', '달마다 수익률 기준'],
    ['시장에 있던 시간', `${r.exposure.toFixed(0)}%`],
    ['수수료', won(r.fees)],
    ['가장 큰 이익', r.best > 0 ? won(r.best) : '없음'],
    ['가장 큰 손실', r.worst < 0 ? won(r.worst) : '없음'],
  ];
  return (
    <div class="sumup">
      <div class="stats">
        {I.map(([k, v, n]) => (
          <div>
            <span>{k}</span>
            <b class="n">{v}</b>
            {n && <small class="n">{n}</small>}
          </div>
        ))}
      </div>
      <Equity R={R} />
      <p class="mute">
        시작 금액 {won(s.capital)}, 수수료 {s.commission}
        {s.commissionType === 'percent' ? '%' : ''}, 밀림 {s.slippage}틱. 신호가 나온 다음 봉 시가에 체결된 것으로
        셈합니다. 미래 봉을 미리 보지 않습니다.
        {s.commission === 0 && <b class="warn"> 수수료를 0으로 두면 실제보다 좋게 나옵니다.</b>}
        {few && <b class="warn"> 거래가 {r.trades}번뿐이라 우연일 수 있습니다.</b>}
        {r.maxLeverage > 1.05 && <b class="warn"> 가진 돈의 {r.maxLeverage.toFixed(1)}배까지 샀습니다.</b>}
      </p>
    </div>
  );
}
function Equity({ R }: { R: ScriptResult }) {
  const ref = useRef<HTMLCanvasElement>(null),
    box = useRef<HTMLDivElement>(null),
    [h, setH] = useState<number | null>(null),
    s = active.value?.s,
    E = R.equity,
    C = s?.bars.c ?? [],
    cap = R.settings!.capital,
    first = R.fills[0]?.bar ?? 0;
  void dark.value;
  const draw = () => {
    const c = ref.current,
      b = box.current;
    if (!c || !b || E.length < 2) return;
    const w = b.clientWidth,
      H = b.clientHeight,
      d = devicePixelRatio;
    c.width = w * d;
    c.height = H * d;
    const g = c.getContext('2d')!,
      p = palette.peek();
    g.scale(d, d);
    const hold = C.map((x) => (x / C[first]) * cap);
    let lo = Infinity,
      hi = -Infinity;
    for (let i = first; i < E.length; i++) {
      lo = Math.min(lo, E[i], hold[i]);
      hi = Math.max(hi, E[i], hold[i]);
    }
    const X = (i: number) => ((i - first) / Math.max(1, E.length - 1 - first)) * (w - 2) + 1,
      Y = (v: number) => 6 + ((hi - v) / (hi - lo || 1)) * (H - 40),
      step = Math.max(1, Math.floor((E.length - first) / w));
    g.strokeStyle = p.edge;
    g.beginPath();
    g.moveTo(0, Y(cap) + 0.5);
    g.lineTo(w, Y(cap) + 0.5);
    g.stroke();
    const line = (V: number[], col: string, lw: number) => {
      g.strokeStyle = col;
      g.lineWidth = lw;
      g.beginPath();
      for (let i = first; i < V.length; i += step) i === first ? g.moveTo(X(i), Y(V[i])) : g.lineTo(X(i), Y(V[i]));
      g.stroke();
    };
    line(hold, p.tick, 1);
    line(E, p.pencil, 1.8);
    let pk = cap,
      md = 0;
    const D = E.map((v) => {
      pk = Math.max(pk, v);
      const q = (pk - v) / pk;
      md = Math.max(md, q);
      return q;
    });
    g.fillStyle = p.down;
    g.globalAlpha = 0.55;
    g.beginPath();
    g.moveTo(X(first), H - 28);
    for (let i = first; i < E.length; i += step) g.lineTo(X(i), H - 28 + (D[i] / (md || 1)) * 26);
    g.lineTo(X(E.length - 1), H - 28);
    g.fill();
    g.globalAlpha = 1;
    if (h !== null) {
      g.strokeStyle = p.ink;
      g.lineWidth = 1;
      g.beginPath();
      g.moveTo(X(h), 0);
      g.lineTo(X(h), H);
      g.stroke();
    }
  };
  useEffect(draw);
  useEffect(() => {
    const r = new ResizeObserver(draw);
    r.observe(box.current!);
    return () => r.disconnect();
  }, [R]);
  return (
    <div class="equity">
      <div class="ek2">
        <span>
          <i class="k1" />
          전략
        </span>
        <span>
          <i class="k2" />
          가만히 보유
        </span>
        <span>
          <i class="k3" />
          낙폭
        </span>
        <span class="gap" />
        {h !== null && s && (
          <span class="n">
            {dateText(s.bars.t[h] * 1000, { year: 'numeric', month: 'short', day: 'numeric' })} 전략 {won(E[h])}, 보유{' '}
            {won((C[h] / C[first]) * cap)}
          </span>
        )}
      </div>
      <div
        class="ec"
        ref={box}
        onPointerMove={(e) => {
          const r = box.current!.getBoundingClientRect();
          setH(
            Math.max(
              first,
              Math.min(E.length - 1, Math.round(first + ((e.clientX - r.left) / r.width) * (E.length - 1 - first))),
            ),
          );
        }}
        onPointerLeave={() => setH(null)}
      >
        <canvas ref={ref} />
      </div>
    </div>
  );
}
function Trades({ R }: { R: ScriptResult }) {
  const s = active.value?.s,
    d = active.value?.chart?.data.digits ?? 2,
    T = [...R.trades, ...R.openTrades].reverse(),
    go = (i: number) => {
      const ch = active.value?.chart;
      if (ch && s) ch.goto(s.bars.t[i]);
    };
  const csv = () => {
    const L = [
        ['번호', '방향', '들어간 때', '들어간 값', '나온 때', '나온 값', '수량', '손익', '손익%'],
        ...[...T]
          .reverse()
          .map((t, i) => [
            i + 1,
            t.dir > 0 ? '매수' : '매도',
            new Date(t.inTime * 1000).toISOString(),
            t.inPrice,
            t.outTime ? new Date(t.outTime * 1000).toISOString() : '',
            t.outPrice ?? '',
            t.qty,
            t.pnl.toFixed(4),
            t.pct.toFixed(4),
          ]),
      ],
      b = new Blob(['\ufeff' + L.map((r) => r.join(',')).join('\r\n')], { type: 'text/csv' }),
      u = URL.createObjectURL(b),
      a = document.createElement('a');
    a.href = u;
    a.download = 'trades.csv';
    a.click();
    setTimeout(() => URL.revokeObjectURL(u), 3000);
  };
  if (!T.length) return <Empty title="거래가 한 번도 없었습니다">조건이 이 기간에 맞은 적이 없습니다.</Empty>;
  return (
    <div class="tw">
      <table class="tb">
        <thead>
          <tr>
            <th class="l">번호</th>
            <th class="l">방향</th>
            <th class="l">들어감</th>
            <th>값</th>
            <th class="l">나옴</th>
            <th>값</th>
            <th>수량</th>
            <th>손익</th>
            <th>손익 %</th>
            <th title="거래 중 가장 좋았을 때">최고</th>
            <th title="거래 중 가장 나빴을 때">최저</th>
            <th class="l">
              <button type="button" onClick={csv}>
                파일로 저장
              </button>
            </th>
          </tr>
        </thead>
        <tbody>
          {T.slice(0, 1000).map((t, i) => (
            <tr onClick={() => go(t.inBar)}>
              <td class="l n mute">{T.length - i}</td>
              <td class="l">{t.dir > 0 ? '매수' : '매도'}</td>
              <td class="l n">{dateText(t.inTime * 1000, { year: '2-digit', month: 'numeric', day: 'numeric' })}</td>
              <td class="n">{formatPrice(t.inPrice, d)}</td>
              <td class="l n">
                {t.outTime
                  ? `${dateText(t.outTime * 1000, { year: '2-digit', month: 'numeric', day: 'numeric' })} ${t.exit ?? ''}`
                  : '가진 채로'}
              </td>
              <td class="n">{t.outPrice !== undefined ? formatPrice(t.outPrice, d) : '–'}</td>
              <td class="n">{+t.qty.toFixed(6)}</td>
              <td class={cx('n', toneOf(t.pnl))}>{signed(t.pnl, 0)}</td>
              <td>
                <Pct v={t.pct} />
              </td>
              <td>
                <Pct v={t.mfe} d={1} />
              </td>
              <td>
                <Pct v={t.mae} d={1} />
              </td>
              <td />
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** 줄 번호와 색이 있는 편집기. 입력 칸 뒤에 색칠한 글을 겹쳐 놓는다. */
const TOK =
  /(\/\/.*)|("(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*')|\b(if|else|for|to|by|while|and|or|not|true|false|na|var|varip|break|continue|switch|int|float|bool|string|color)\b|\b((?:ta|math|strategy|input|str|array|color|shape|location|syminfo|timeframe|plot)\.[\w.]+|strategy|indicator|plot|plotshape|hline|bgcolor|fill|alertcondition|input|nz)\b|\b(open|high|low|close|volume|hl2|hlc3|ohlc4|bar_index|time)\b|\b(\d+(?:\.\d+)?)\b/g;
function Editor({ v, set, run, err }: { v: string; set(v: string): void; run(): void; err?: string }) {
  const back = useRef<HTMLPreElement>(null),
    num = useRef<HTMLDivElement>(null),
    bad = +(/^(\d+)번째/.exec(err ?? '')?.[1] ?? 0),
    L = v.split('\n');
  const parts: any[] = [];
  let last = 0;
  for (const m of v.matchAll(TOK)) {
    parts.push(v.slice(last, m.index));
    const k = m.slice(1).findIndex((x) => x !== undefined);
    parts.push(<span class={`t${k}`}>{m[0]}</span>);
    last = m.index! + m[0].length;
  }
  parts.push(v.slice(last) + '\n');
  return (
    <div class="editor">
      <div class="ln n" ref={num} aria-hidden="true">
        {L.map((_, i) => (
          <span class={cx(i + 1 === bad && 'bad')}>{i + 1}</span>
        ))}
      </div>
      <div class="ed">
        <pre ref={back} aria-hidden="true">
          {parts}
        </pre>
        <textarea
          aria-label="전략 코드"
          value={v}
          spellcheck={false}
          autocapitalize="off"
          autocomplete="off"
          wrap="off"
          onInput={(e) => set(e.currentTarget.value)}
          onScroll={(e) => {
            back.current!.style.transform = `translate(${-e.currentTarget.scrollLeft}px, ${-e.currentTarget.scrollTop}px)`;
            num.current!.style.transform = `translateY(${-e.currentTarget.scrollTop}px)`;
          }}
          onKeyDown={(e) => {
            const t = e.currentTarget;
            if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
              e.preventDefault();
              run();
            }
            if (e.key === 'Tab') {
              e.preventDefault();
              const a = t.selectionStart,
                b = t.selectionEnd;
              if (a === b) document.execCommand('insertText', false, '    ');
              else {
                const s = v.lastIndexOf('\n', a - 1) + 1,
                  x = v.slice(s, b),
                  y = e.shiftKey ? x.replace(/^ {1,4}/gm, '') : x.replace(/^/gm, '    ');
                t.setSelectionRange(s, b);
                document.execCommand('insertText', false, y);
                t.setSelectionRange(s, s + y.length);
              }
            }
            if (e.key === 'Enter' && !e.ctrlKey) {
              const a = t.selectionStart,
                s = v.lastIndexOf('\n', a - 1) + 1,
                line = v.slice(s, a),
                ind = /^ */.exec(line)![0] + (/(=>|^\s*(if|else|for|while|switch)\b.*)$/.test(line) ? '    ' : '');
              if (ind) {
                e.preventDefault();
                document.execCommand('insertText', false, '\n' + ind);
              }
            }
            e.stopPropagation();
          }}
        />
      </div>
    </div>
  );
}
