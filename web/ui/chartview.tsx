import { useEffect, useRef, useState } from 'preact/hooks';
import { canWatch, firstCond } from '../../shared/indcond.ts';
import { INDICATORS, tfOf, type IndicatorUse } from '../../shared/indicators.ts';
import { compact, toolOf } from '../../shared/drawing.ts';
import { intervalLabel, parseInterval } from '../../shared/bars.ts';
import { codeOf, hasQuotes, insteadOf, marketOf, ratioOf } from '../../shared/symbols.ts';
import type { Pane } from '../engine/chart.ts';
import { longer } from '../../shared/higher.ts';
import { fullTime, clockOf } from '../engine/ticks.ts';
import {
  PHONE,
  active,
  cells,
  dialog,
  draft,
  dropUse,
  layout,
  nameOf,
  setChartPref,
  setLayout,
  setUse,
  settings,
  symOf,
  tool,
  useLabel,
  type Cell,
  GRIDS,
  chartPref,
} from '../state/app.ts';
import * as docs from '../state/docs.ts';
import { ago, freshness, quoteOf } from '../state/market.ts';
import { link } from '../state/net.ts';
import { DrawBar } from './drawbar.tsx';
import { Icon } from './icons.tsx';
import { Btn, Pct, clock, cx, dateText, signed, toneOf } from './kit.tsx';

/** 차트 여러 칸의 배치 */
export function Grid() {
  const g = GRIDS.find((x) => x[0] === layout.value.grid)!,
    full = useFull();
  return (
    <div class={cx('grid', `g-${g[0]}`, full && 'one')}>
      {cells.value.map((c, i) => (
        <ChartView key={((c as any).key ??= Math.random())} cell={c} i={i} many={g[2] > 1} />
      ))}
    </div>
  );
}
const useFull = () => false;

export function ChartView({ cell, i, many }: { cell: Cell; i: number; many: boolean }) {
  const host = useRef<HTMLDivElement>(null),
    on = many && layout.value.active === i;
  useEffect(() => {
    cell.mount(host.current!);
    const f = () => cell.chart?.refont();
    document.fonts.addEventListener('loadingdone', f);
    return () => {
      document.fonts.removeEventListener('loadingdone', f);
      cell.unmount();
    };
  }, [cell]);
  const c = cell.cfg.value!;
  return (
    <section
      class={cx('cell', on && 'on')}
      aria-label={`${nameOf(c.symbol)} ${intervalLabel(c.interval)} 차트`}
      onPointerDownCapture={() => {
        if (layout.peek().active !== i) setLayout({ active: i });
      }}
    >
      <div class="host" ref={host} />
      <Legend cell={cell} many={many} />
      <PaneLegends cell={cell} />
      <State cell={cell} />
      {!PHONE && active.value === cell && <DrawBar cell={cell} />}
      {(cell.replay.value || cell.picking.value) && <ReplayBar cell={cell} />}
      <ScaleBtns cell={cell} />
      {tool.value && active.value === cell && !PHONE && <Guide />}
    </section>
  );
}
/** 그리는 동안 지금 무엇을 찍을 차례인지 알려 준다 */
const STEP: Record<string, string[]> = {
  fibChannel: ['기준선의 첫 점', '기준선의 둘째 점', '폭을 정할 점'],
  channel: ['첫 선의 첫 점', '첫 선의 둘째 점', '맞은편 선이 지날 점'],
  fibRetr: ['시작 가격', '끝 가격'],
  fibExt: ['추세 시작', '추세 끝', '되돌린 점'],
  pitchfork: ['중심 점', '위쪽 점', '아래쪽 점'],
  long: ['진입 가격', '폭을 정할 점'],
  short: ['진입 가격', '폭을 정할 점'],
  note: ['가리킬 곳', '말풍선 자리'],
  avwap: ['시작할 봉'],
};
export const stepText = () => {
  const t = tool.value;
  if (!t) return '';
  const d = toolOf(t),
    n = draft.value.n;
  if (d.n === 0) return '누른 채 움직여 그립니다';
  if (d.n === -1) return n > 1 ? '두 번 눌러 끝냅니다' : '꺾이는 점을 차례로 누릅니다';
  return STEP[t]?.[n] ?? (d.n === 1 ? '놓을 자리' : `${n + 1}번째 점`) + (d.n > 1 ? ` (${n + 1}/${d.n})` : '');
};
const Guide = () => (
  <div class="guide">
    <b>{toolOf(tool.value!).name}</b>
    <span>{stepText()}</span>
    <kbd>Esc</kbd>
  </div>
);

function ScaleBtns({ cell }: { cell: Cell }) {
  const pref = chartPref(cell.c.symbol),
    log = pref.scale === 'log',
    p = pref.scale === 'pct' || cell.c.compare.length > 0;
  void cell.lay.value;
  const w = cell.chart?.axisW ?? 62;
  return (
    <div class="scale" style={{ width: `${w}px` }}>
      {!cell.auto.value && (
        <button
          type="button"
          title="가격축을 화면에 맞춥니다 (가격축 두 번 누르기)"
          onClick={() => cell.chart?.setAuto(cell.chart.panes[0], true)}
        >
          맞춤
        </button>
      )}
      {(log || p) && (
        <button
          type="button"
          class="on"
          title="선형 눈금으로"
          onClick={() => {
            if (cell.c.compare.length) return;
            setChartPref(cell.c.symbol, { scale: 'lin' });
          }}
        >
          {log ? '로그' : '%'}
        </button>
      )}
    </div>
  );
}

const num = (x: number | undefined, f: (x: number) => string) => (x === undefined || !Number.isFinite(x) ? '–' : f(x));
function Legend({ cell, many }: { cell: Cell; many: boolean }) {
  void cell.rev.value;
  void cell.compared.value;
  const c = cell.cfg.value!,
    ch = cell.chart,
    s = cell.s,
    cr = cell.cross.value,
    L = s?.bars,
    n = L?.t.length ?? 0,
    i = cr && L && cr.i < n && cr.i >= 0 ? cr.i : n - 1,
    q = quoteOf(c.symbol).value,
    sy = symOf(c.symbol),
    [fold, setFold] = useState(PHONE);
  const f = (x: number) => ch?.fmt(x) ?? String(x),
    prev = L && i > 0 ? L.c[i - 1] : NaN,
    d = L ? L.c[i] - prev : NaN,
    fr = freshness(q, cell.info.value, clock.value, link.value !== 'off', cell.status.value === 'error'),
    tz = clockOf(s?.axis.cal ?? ch!?.data.axis.cal, settings.value.tz);
  void clock.value;
  const held = docs.drawingsOf(c.symbol).filter((d) => d.wait && d.wait.k !== 'check').length;
  // 환율·금리처럼 거래량이 없는 종목에 "거래량 0"을 보여 주지 않는다
  const flat = !L || L.v.slice(-200).every((x) => !x),
    uses = c.uses.filter((u) => (u.id === 'vol' ? !flat : INDICATORS[u.id]?.pane === 'main')),
    hot = cr && L && cr.i >= 0 && cr.i < n;
  return PHONE && tool.value ? null : (
    <div class="legend">
      <div class="l1">
        <button
          type="button"
          class="lname"
          onClick={() => {
            if (many) setLayout({ active: cells.value.indexOf(cell) });
            dialog.value = { k: 'search' };
          }}
        >
          <b>{PHONE ? codeOf(c.symbol) : nameOf(c.symbol)}</b>
          <span>{intervalLabel(c.interval)}</span>
          {!PHONE && sy.ex && <span>{sy.ex}</span>}
        </button>
        <Fresh tone={fr.tone} text={fr.text} cell={cell} />
        {q?.ext && !cr && (
          <span class="ext n">
            {q.state === 'pre' ? '프리' : marketOf(c.symbol) === 'KR' ? '시간외' : '애프터'} {f(q.ext.price)}{' '}
            <Pct v={(q.ext.price / q.price - 1) * 100} />
          </span>
        )}
      </div>
      {L && n > 0 && (!PHONE || hot) && (
        <div class="ohlc n">
          {hot && <time>{fullTime(s!.axis, cr!.i, tz)}</time>}
          {(['o', 'h', 'l', 'c'] as const).map((k, j) => (
            <span key={k}>
              {'시고저종'[j]} <b class={toneOf(L.c[i] - L.o[i])}>{f(L[k][i])}</b>
            </span>
          ))}
          <span class={toneOf(d)}>
            {signed(d, ch?.data.digits ?? 2)} ({prev ? signed((d / Math.abs(prev)) * 100) + '%' : '–'})
          </span>
        </div>
      )}
      {cr && cr.i >= n && s && (
        <div class="ohlc n">
          <time>{fullTime(s.axis, cr.i, tz)}</time>
          <span>앞으로 {cr.i - n + 1}봉 뒤</span>
        </div>
      )}
      {c.compare.map((id, k) => {
        const o = ch?.compare.find((x) => x.symbol === id),
          base = o && s ? ch!.shownBase(o.values) : NaN,
          v = o ? o.values[i] : NaN;
        return (
          <div class="ind" key={id}>
            <i class="key" style={{ background: o?.color ?? 'var(--edge)' }} />
            <span class="in">{nameOf(id)}</span>
            {o ? <Pct v={(v / base - 1) * 100} /> : <span class="mute">불러오는 중</span>}
            <span class="acts">
              {ratioOf(c.symbol, id) && (
                <Btn
                  icon="ratio"
                  tip={`${nameOf(c.symbol)} ÷ ${nameOf(id)} 비율 차트로 보기`}
                  onClick={() =>
                    cell.set({ symbol: ratioOf(c.symbol, id)!, compare: c.compare.filter((_, m) => m !== k) })
                  }
                />
              )}
              <Btn
                icon="close"
                tip="비교에서 빼기"
                onClick={() => cell.set({ compare: c.compare.filter((_, m) => m !== k) })}
              />
            </span>
          </div>
        );
      })}
      {(!fold || uses.length <= 2) && uses.map((u) => <IndRow key={u.uid} cell={cell} u={u} i={i} />)}
      {PHONE && uses.length > 2 && (
        <button type="button" class="fold" onClick={() => setFold(!fold)}>
          {fold ? `지표 ${uses.length}개` : '접기'}
          <Icon n={fold ? 'down' : 'up'} s={14} />
        </button>
      )}
      {c.scripts.map((x) => (
        <ScriptRow key={x.id} cell={cell} id={x.id} i={i} />
      ))}
      {cell.historyStatus.value && (
        <button
          type="button"
          class="held"
          disabled={!cell.historyStatus.value.endsWith('재시도')}
          onClick={() => void cell.moreHours(true)}
        >
          {cell.historyStatus.value}
        </button>
      )}
      {held > 0 && (
        <button type="button" class="held" onClick={() => (dialog.value = { k: 'waiting', symbol: c.symbol })}>
          <i />
          과거 봉이 모자라 그리지 않은 그림 {held}개
        </button>
      )}
    </div>
  );
}
/** 시세의 상태. 누르면 어디서 언제 온 값인지 보여 준다 */
function Fresh({ tone, text, cell }: { tone: string; text: string; cell: Cell }) {
  const [o, set] = useState(false),
    q = quoteOf(cell.c.symbol).value,
    info = cell.info.value;
  return (
    <span class={cx('fresh', tone)}>
      <button type="button" onClick={() => set(!o)} aria-expanded={o}>
        <i />
        {text}
      </button>
      {o && (
        <div class="about" onClick={() => set(false)}>
          <dl>
            <dt>현재가</dt>
            <dd>{q ? `${q.source}, ${dateText(q.time * 1000)} 체결` : '아직 받지 못함'}</dd>
            <dt>받은 때</dt>
            <dd>{q ? ago(clock.value - q.at) : '–'}</dd>
            <dt>봉 자료</dt>
            <dd>{info ? `${info.source}, ${ago(clock.value - info.fetchedAt)} 갱신` : '–'}</dd>
            <dt>기간</dt>
            <dd>{info?.depth ?? '–'}</dd>
            {info?.note && (
              <>
                <dt>알아 둘 점</dt>
                <dd>{info.note}</dd>
              </>
            )}
            {!!info?.fixed?.length && (
              <>
                <dt>바로잡은 값</dt>
                <dd>
                  이웃 봉과 5배 넘게 동떨어진 값 {info.fixed.length}개 (
                  {info.fixed
                    .slice(-3)
                    .map((t) => new Date(t * 1000).toISOString().slice(0, 10))
                    .join(', ')}
                  )
                </dd>
              </>
            )}
            {!!info?.mended?.length && (
              <>
                <dt>맞춘 날</dt>
                <dd>
                  Yahoo와 네이버의 값이 달라 네이버(거래소) 값으로 맞춘 봉 {info.mended.length}개. 가장 최근은{' '}
                  {new Date((info.mended.at(-1)! + 32400) * 1000).toISOString().slice(0, 10)}
                </dd>
              </>
            )}
            {info?.error && (
              <>
                <dt>문제</dt>
                <dd>{info.error}</dd>
              </>
            )}
            {q?.error && (
              <>
                <dt>시세 문제</dt>
                <dd>{q.error}</dd>
              </>
            )}
          </dl>
        </div>
      )}
    </span>
  );
}
function IndRow({ cell, u, i }: { cell: Cell; u: IndicatorUse; i: number }) {
  void cell.rev.value;
  const d = INDICATORS[u.id],
    ch = cell.chart;
  if (!d || !ch) return null;
  const v = ch.value(u.uid),
    tf = tfOf(u, cell.c.interval),
    f = u.id === 'shape' || u.id === 'candle' ? ch.foundText(u, i) : null,
    fmt = (x: number) =>
      u.id === 'vol' || (d.group === '거래량' && Math.abs(x) > 1e4)
        ? compact(x)
        : d.pane === 'main'
          ? ch.fmt(x)
          : x.toFixed(2);
  return (
    <div class={cx('ind', u.hidden && 'off')}>
      <button
        type="button"
        class="in"
        title={`${d.name} 설정`}
        onClick={() => (dialog.value = { k: 'indicator', uid: u.uid })}
      >
        {useLabel(u, cell.c.interval)}
      </button>
      {!u.hidden && tf && !v && (
        <span class="mute">{longer(tf, cell.c.interval) ? '받는 중' : '차트보다 짧은 봉이라 쉽니다'}</span>
      )}
      {!u.hidden && f && (
        <span class="vals" style={{ color: f.dir ? ch.tone(f.dir > 0 ? 'up' : 'down') : undefined }}>
          {f.text}
        </span>
      )}
      {!u.hidden && v && (
        <span class="vals n">
          {d.plots.slice(0, d.per ? 3 : 5).map((p) =>
            v[p.id] && (p.kind !== 'dots' || v[p.id][i] === v[p.id][i]) ? (
              <b key={p.id} style={{ color: p.kind === 'columns' ? undefined : ch.tone(p.color, u.colors?.[p.id]) }}>
                {num(v[p.id][i], fmt)}
              </b>
            ) : null,
          )}
        </span>
      )}
      <span class="acts">
        <Btn
          icon={u.hidden ? 'eyeOff' : 'eye'}
          tip={u.hidden ? '보이기' : '숨기기'}
          onClick={() => setUse(cell, u.uid, { hidden: !u.hidden })}
        />
        {canWatch(u.id) && (
          <Btn
            icon="bell"
            tip="이 지표로 알림"
            onClick={() =>
              (dialog.value = {
                k: 'alert',
                a: {
                  kind: 'condition',
                  symbol: cell.c.symbol,
                  interval: (!d.per && u.tf) || cell.c.interval,
                  ind: firstCond(u),
                  op: 'up',
                  repeat: 'bar',
                },
              })
            }
          />
        )}
        <Btn icon="gear" tip="설정" onClick={() => (dialog.value = { k: 'indicator', uid: u.uid })} />
        <Btn icon="close" tip="지우기" onClick={() => dropUse(cell, u.uid)} />
      </span>
    </div>
  );
}
function ScriptRow({ cell, id, i }: { cell: Cell; id: string; i: number }) {
  const r = cell.results.value[id],
    d = docs.get<{ name: string }>('script', id);
  return (
    <div class="ind">
      <button
        type="button"
        class="in"
        onClick={() => {
          setLayout({ bottom: 'strategy' });
          dialog.value = null;
          openScript.current?.(id);
        }}
      >
        {r?.r?.title ?? d?.name ?? '스크립트'}
      </button>
      {r?.running && !r.r && <span class="mute">계산 중</span>}
      {r?.error && (
        <span class="bad" title={r.error}>
          오류
        </span>
      )}
      {r?.r && (
        <span class="vals n">
          {r.r.plots
            .filter((p) => p.overlay || r.r!.overlay)
            .slice(0, 4)
            .map((p) => (
              <b style={{ color: cell.chart?.tone('c1', p.color) }}>{num(p.values[i], (x) => cell.chart!.fmt(x))}</b>
            ))}
        </span>
      )}
      <span class="acts">
        <Btn
          icon="close"
          tip="차트에서 내리기"
          onClick={() => cell.set({ scripts: cell.c.scripts.filter((x) => x.id !== id) })}
        />
      </span>
    </div>
  );
}
export const openScript: { current: ((id: string) => void) | null } = { current: null };
/** 아래 칸 지표의 이름표 */
function PaneLegends({ cell }: { cell: Cell }) {
  void cell.lay.value;
  void cell.rev.value;
  const ch = cell.chart;
  if (!ch) return null;
  const n = cell.s?.bars.t.length ?? 0,
    cr = cell.cross.value,
    i = cr && cr.i >= 0 && cr.i < n ? cr.i : n - 1;
  return (
    <>
      {ch.panes
        .filter((p: Pane) => p.id !== 'main' && p.h > 24)
        .map((p) => {
          const u = p.use && cell.cfg.value!.uses.find((x) => x.uid === p.use!.uid);
          return (
            <div class="legend sub" key={p.id} style={{ top: `${p.top + 5}px` }}>
              {u ? (
                <IndRow cell={cell} u={u} i={i} />
              ) : p.script ? (
                <div class="ind">
                  <span class="in">{p.script.title}</span>
                </div>
              ) : null}
            </div>
          );
        })}
    </>
  );
}

/** 불러오는 중과 오류 */
function State({ cell }: { cell: Cell }) {
  const s = cell.status.value,
    c = cell.cfg.value!;
  if (s === 'slow')
    return (
      <div class="state" role="status">
        <div class="wait">
          <i />
          <span>
            {nameOf(c.symbol)} {intervalLabel(c.interval)} 봉을 불러오는 중
          </span>
        </div>
      </div>
    );
  const other = s === 'error' ? insteadOf(c.symbol) : null;
  if (s === 'error')
    return (
      <div class="state" role="alert">
        <div class="oops">
          <b>{nameOf(c.symbol)} 차트를 열지 못했습니다</b>
          <p>
            {link.value === 'on' ? cell.error.value : '서버와 연결이 끊겨 있습니다. 연결되면 자동으로 다시 불러옵니다.'}
          </p>
          <div>
            {other?.ids.map((id) => (
              <Btn key={id} kind="fill" onClick={() => cell.set({ symbol: id })}>
                {nameOf(id)}
                {marketOf(id) === 'BINANCE' ? ' (Binance)' : ''}
              </Btn>
            ))}
            {hasQuotes(c.symbol) && (
              <Btn kind="fill" onClick={() => void cell.load(c.symbol, c.interval, cell.ext)}>
                다시 시도
              </Btn>
            )}
            {parseInterval(c.interval).kind === 'min' && (
              <Btn kind="line" onClick={() => cell.set({ interval: '1D' })}>
                일봉으로 보기
              </Btn>
            )}
            <Btn kind="line" onClick={() => (dialog.value = { k: 'search' })}>
              다른 종목 찾기
            </Btn>
          </div>
        </div>
      </div>
    );
  return null;
}

const SPEEDS: [number, string][] = [
  [0.5, '0.5봉/초'],
  [1, '1봉/초'],
  [3, '3봉/초'],
  [8, '8봉/초'],
  [20, '20봉/초'],
];
export function ReplayBar({ cell }: { cell: Cell }) {
  const r = cell.replay.value;
  void cell.rev.value;
  if (!r)
    return (
      <div class="replay">
        <span>다시 볼 시작 봉을 차트에서 누르세요</span>
        <Btn kind="line" onClick={() => (cell.picking.value = false)}>
          취소
        </Btn>
      </div>
    );
  return (
    <div class="replay" role="toolbar" aria-label="바 리플레이">
      <Btn
        icon="target"
        tip="시작 봉 다시 고르기"
        side="top"
        onClick={() => {
          cell.play(false);
          cell.picking.value = true;
        }}
      />
      <Btn icon="back" tip="한 봉 뒤로" side="top" onClick={() => cell.step(-1)} />
      <Btn
        icon={r.playing ? 'pause' : 'play'}
        kind="fill"
        tip={r.playing ? '멈춤' : '재생'}
        side="top"
        onClick={() => cell.play(!r.playing)}
      />
      <Btn icon="step" tip="한 봉 앞으로" tipKey="Shift →" side="top" onClick={() => cell.step(1)} />
      <button
        type="button"
        class="speed n"
        title="속도 바꾸기"
        onClick={() => {
          const k = SPEEDS.findIndex((x) => x[0] === r.speed);
          cell.play(r.playing, SPEEDS[(k + 1) % SPEEDS.length][0]);
        }}
      >
        {SPEEDS.find((x) => x[0] === r.speed)?.[1]}
      </button>
      <Paper cell={cell} />
      <Btn kind="line" onClick={() => cell.stopReplay()}>
        끝내기
      </Btn>
    </div>
  );
}
/** 리플레이 안에서만 쓰는 연습 매매. 실제 주문과 아무 관련이 없다. */
function Paper({ cell }: { cell: Cell }) {
  const [t, set] = useState<{ dir: 1 | -1; p: number; n: number } | null>(null),
    [sum, setSum] = useState({ n: 0, r: 0, w: 0 }),
    px = cell.s?.bars.c.at(-1) ?? NaN,
    r = t ? (px / t.p - 1) * t.dir * 100 : 0;
  const shut = () => {
    setSum({ n: sum.n + 1, r: sum.r + r, w: sum.w + (r > 0 ? 1 : 0) });
    set(null);
  };
  return (
    <span class="paper">
      <small>연습</small>
      {t ? (
        <>
          <span>
            {t.dir > 0 ? '매수' : '매도'} {cell.chart?.fmt(t.p)}
          </span>
          <Pct v={r} />
          <Btn kind="line" onClick={shut}>
            정리
          </Btn>
        </>
      ) : (
        <>
          <Btn kind="line" onClick={() => set({ dir: 1, p: px, n: 1 })}>
            매수
          </Btn>
          <Btn kind="line" onClick={() => set({ dir: -1, p: px, n: 1 })}>
            매도
          </Btn>
        </>
      )}
      {sum.n > 0 && (
        <span class="n mute">
          {sum.n}번 중 {sum.w}번 이익, 합계 <Pct v={sum.r} />
        </span>
      )}
    </span>
  );
}
