import { useEffect, useRef, useState } from 'preact/hooks';
import { TOOLS, toolOf, type ToolType } from '../../shared/drawing.ts';
import { digitsOf, formatPrice } from '../../shared/symbols.ts';
import {
  active,
  chartPref,
  codeName,
  dark,
  dialog,
  draft,
  nameOf,
  nextSymbol,
  pickTool,
  redo,
  replayPick,
  selDrawing,
  setInterval_,
  setSetting,
  settings,
  snapshot,
  toggleScale,
  tool,
  undo,
  canUndo,
  canRedo,
  unseen,
  hideAll,
} from '../state/app.ts';
import * as docs from '../state/docs.ts';
import { quoteOf, moved } from '../state/market.ts';
import { GROUPS, Intervals, KINDS, RANGES, SaveState, goTo, ivName, toolsIn } from './bars.tsx';
import { Screener, Strategy } from './bottom.tsx';
import { ChartView, stepText } from './chartview.tsx';
import { DrawBar } from './drawbar.tsx';
import { Icon } from './icons.tsx';
import { Btn, Dialog, Drop, cx, pct, toneOf } from './kit.tsx';
import { Alerts, Drawings, NewsPanel, Watch } from './panels.tsx';

type Tab = 'list' | 'chart' | 'draw' | 'alerts' | 'more';
/** 휴대폰 화면. 한 번에 한 가지만 크게 보여 주고, 모든 조작을 엄지가 닿는 아래쪽에 둔다. */
export function Phone() {
  const [tab, setTab] = useState<Tab>('chart'),
    [sub, setSub] = useState<string | null>(null),
    [tools, setTools] = useState(false),
    a = active.value!,
    sym = a.cfg.value!.symbol,
    first = useRef(sym);
  useEffect(() => {
    if (sym !== first.current) {
      first.current = sym;
      if (tab === 'list' || tab === 'alerts') setTab('chart');
      setSub(null);
    }
  }, [sym]);
  useEffect(() => {
    const back = () => {
      if (dialog.peek()) dialog.value = null;
      else if (tool.peek()) pickTool(null);
      else {
        setSub(null);
        setTab('chart');
      }
      history.pushState(null, '');
    };
    history.pushState(null, '');
    addEventListener('popstate', back);
    return () => removeEventListener('popstate', back);
  }, []);
  const go = (t: Tab) => {
      setSub(null);
      if (t === 'draw') {
        setTab('chart');
        setTools(true);
        return;
      }
      if (tool.peek()) pickTool(null);
      setTab(t);
    },
    chart = tab === 'chart',
    drawing = !!tool.value;
  return (
    <div class="phone">
      <div class={cx('pchart', !chart && 'away')}>
        <Top />
        <div class="grid">
          <ChartView cell={a} i={0} many={false} />
        </div>
        {drawing ? <DrawPad /> : selDrawing.value ? <DrawBar cell={a} /> : <Strip />}
      </div>
      {tab === 'list' && (
        <section class="page">
          <Watch />
        </section>
      )}
      {tab === 'alerts' && (
        <section class="page">
          <Alerts />
        </section>
      )}
      {tab === 'more' && (
        <section class="page">
          {sub === 'draw' ? (
            <>
              <Back f={() => setSub(null)} />
              <Drawings />
            </>
          ) : sub === 'news' ? (
            <>
              <Back f={() => setSub(null)} />
              <NewsPanel />
            </>
          ) : sub === 'scr' ? (
            <>
              <Back f={() => setSub(null)} />
              <Screener />
            </>
          ) : sub === 'strat' ? (
            <>
              <Back f={() => setSub(null)} />
              <Strategy />
            </>
          ) : (
            <More open={setSub} />
          )}
        </section>
      )}
      {!drawing && (
        <nav class="pbar" aria-label="화면">
          {(
            [
              ['list', '종목', 'list'],
              ['chart', '차트', 'chart'],
              ['draw', '그리기', 'fibChannel'],
              ['alerts', '알림', 'bell'],
              ['more', '더보기', 'more'],
            ] as [Tab, string, string][]
          ).map(([k, n, ic]) => (
            <button
              type="button"
              class={cx(tab === k && 'on')}
              aria-current={tab === k ? 'page' : undefined}
              onClick={() => go(k)}
            >
              <Icon n={ic} s={22} />
              <span>{n}</span>
              {k === 'alerts' && unseen.value > 0 && <b class="cnt n">{unseen.value}</b>}
            </button>
          ))}
        </nav>
      )}
      {tools && <ToolSheet close={() => setTools(false)} />}
    </div>
  );
}
const Back = ({ f }: { f(): void }) => (
  <button type="button" class="pback" onClick={f}>
    <Icon n="left" />
    더보기
  </button>
);
function Top() {
  const c = active.value!.cfg.value!,
    q = quoteOf(c.symbol).value,
    d = q ? moved(q) : NaN,
    x = useRef(0);
  return (
    <header
      class="ptop"
      onPointerDown={(e) => (x.current = e.clientX)}
      onPointerUp={(e) => {
        const m = e.clientX - x.current;
        if (Math.abs(m) > 60) nextSymbol(m < 0 ? 1 : -1);
      }}
    >
      <button type="button" class="psym" onClick={() => (dialog.value = { k: 'search' })}>
        <b>{codeName(c.symbol)}</b>
        <small>{nameOf(c.symbol)}</small>
      </button>
      <span class="gap" />
      <span class="pp n">
        <b>{q ? formatPrice(q.price, digitsOf(c.symbol, q.price)) : ''}</b>
        <small class={toneOf(d)}>{q ? pct(d) : ''}</small>
      </span>
    </header>
  );
}
/** 차트 바로 아래 줄: 봉 간격은 한 번에, 나머지는 단추 하나에 */
function Strip() {
  const a = active.value!,
    c = a.cfg.value!,
    fav = settings.value.intervals,
    L = fav.includes(c.interval) ? fav : [...fav, c.interval];
  return (
    <div class="strip">
      <div class="piv">
        {L.map((i) => (
          <button type="button" class={cx(i === c.interval && 'on')} onClick={() => setInterval_(i)}>
            {ivName(i)}
          </button>
        ))}
        <Drop
          side="top"
          button={({ toggle, ref }) => (
            <button type="button" ref={ref} aria-label="다른 봉 간격" onClick={toggle}>
              <Icon n="down" s={18} />
            </button>
          )}
        >
          {(close) => <Intervals close={close} />}
        </Drop>
      </div>
      <Btn icon="indicator" aria-label="지표" onClick={() => (dialog.value = { k: 'indicators' })} />
      <Btn icon="gear" aria-label="차트 설정" onClick={() => (dialog.value = { k: 'chartsheet' })} />
    </div>
  );
}
/** 차트 설정 판 */
export function ChartSheet({ close }: { close(): void }) {
  const a = active.value!,
    c = a.cfg.value!,
    p = chartPref(c.symbol);
  return (
    <Dialog title="차트" onClose={close}>
      <div class="mh">종류</div>
      <div class="tiles">
        {KINDS.map(([k, n, ic]) => (
          <button type="button" class={cx(c.kind === k && 'on')} onClick={() => a.set({ kind: k })}>
            <Icon n={ic} s={24} />
            {n}
          </button>
        ))}
      </div>
      <div class="mh">기간</div>
      <div class="chips">
        {RANGES.map((r) => (
          <Btn
            kind="line"
            label={r[0]}
            onClick={() => {
              goTo(r);
              close();
            }}
          />
        ))}
      </div>
      <div class="mh">눈금</div>
      <div class="chips">
        <Btn kind="line" label="로그" on={p.scale === 'log'} onClick={() => toggleScale('log')} />
        <Btn kind="line" label="%" on={p.scale === 'pct'} onClick={() => toggleScale('pct')} />
        {/^\d+$/.test(c.interval) && c.symbol.startsWith('US:') && (
          <Btn kind="line" label="장외 시간" on={c.ext} onClick={() => a.set({ ext: !c.ext })} />
        )}
        <Btn kind="line" label="그림 숨기기" on={hideAll.value} onClick={() => (hideAll.value = !hideAll.value)} />
      </div>
      <div class="mh">할 일</div>
      <div class="chips">
        <Btn
          kind="line"
          icon="compare"
          label="비교"
          onClick={() => (dialog.value = { k: 'search', mode: 'compare' })}
        />
        <Btn
          kind="line"
          icon="replay"
          label="리플레이"
          onClick={() => {
            close();
            replayPick();
          }}
        />
        <Btn
          kind="line"
          icon="camera"
          label="그림 저장"
          onClick={() => {
            close();
            void snapshot();
          }}
        />
        <Btn
          kind="line"
          icon="target"
          label="처음 위치"
          onClick={() => {
            a.chart?.setAuto(a.chart.panes[0], true);
            a.chart?.home();
            close();
          }}
        />
      </div>
    </Dialog>
  );
}
/** 그릴 도구 고르기. 자주 쓰는 도구를 맨 위에 크게 둔다. */
function ToolSheet({ close }: { close(): void }) {
  const s = settings.value,
    fav = s.favTools.length
      ? s.favTools
      : (['fibChannel', 'trend', 'channel', 'hline', 'fibRetr', 'rect', 'long', 'text'] as ToolType[]),
    pick = (t: ToolType) => {
      pickTool(t);
      close();
    },
    [all, setAll] = useState(false),
    T = (t: ToolType) => (
      <button type="button" onClick={() => pick(t)}>
        <Icon n={toolOf(t).icon} s={26} />
        {TOOLS[t].name}
      </button>
    );
  return (
    <Dialog title="무엇을 그릴까" onClose={close} class="toolsheet">
      <div class="tiles">{fav.slice(0, 8).map(T)}</div>
      {all ? (
        GROUPS.map((g) => (
          <>
            <div class="mh">{g.name}</div>
            <div class="tiles">{g.groups.flatMap(toolsIn).map(T)}</div>
          </>
        ))
      ) : (
        <Btn label="모든 도구" icon="down" onClick={() => setAll(true)} />
      )}
      <div class="tsfoot">
        <Btn kind="line" icon="undo" label="되돌리기" disabled={!canUndo.value} onClick={undo} />
        <Btn kind="line" icon="redo" label="다시" disabled={!canRedo.value} onClick={redo} />
        <Btn
          kind="line"
          icon="paste"
          label="가져오기"
          onClick={() => {
            close();
            dialog.value = { k: 'import' };
          }}
        />
      </div>
    </Dialog>
  );
}
/** 그리기 상태의 아래판. 손가락으로 차트를 밀면 십자선이 따라 움직이고, 여기 큰 단추로 점을 찍는다. */
function DrawPad() {
  const t = toolOf(tool.value!),
    n = draft.value.n,
    a = active.value!,
    cr = a.cross.value,
    m = settings.value.magnet,
    free = t.n === 0,
    ch = a.chart;
  useEffect(() => {
    ch?.setCross(ch.cursor?.x ?? null, ch.cursor?.y ?? 0, true);
  }, [ch]);
  return (
    <div class="pad2">
      <div class="pt1">
        <b>{t.name}</b>
        <span>{stepText()}</span>
        {cr && <span class="n">{ch?.fmt(cr.price)}</span>}
      </div>
      <div class="pt2">
        <Btn
          kind="line"
          label="그만"
          onClick={() => {
            while (ch?.input.cancel());
            pickTool(null);
          }}
        />
        <Btn kind="line" icon="undo" aria-label="한 점 되돌리기" disabled={!n} onClick={() => ch?.input.undoPoint()} />
        {!free && (
          <Btn
            kind="fill"
            class="place"
            label={t.n === -1 && n > 1 ? '다음 점' : '점 찍기'}
            onPointerDown={() => {
              ch?.input.place();
              navigator.vibrate?.(12);
            }}
            onClick={(e) => {
              if (e.detail === 0) ch?.input.place();
            }}
          />
        )}
        {t.n === -1 && n > 1 && <Btn kind="line" label="끝" onClick={() => ch?.input.end()} />}
        <Btn
          kind="line"
          icon="magnet"
          on={m !== 'off'}
          aria-label="자석"
          onClick={() => setSetting({ magnet: m === 'off' ? 'weak' : 'off' })}
        />
      </div>
      {!free && <p>차트 아무 곳이나 밀면 십자선이 움직입니다</p>}
    </div>
  );
}
function More({ open }: { open(k: string): void }) {
  const L: [string, string, () => void, string?][] = [
    ['그림 목록', 'edit', () => open('draw'), `${docs.list('drawing').length}개`],
    ['뉴스와 일정', 'list', () => open('news')],
    ['스크리너', 'search', () => open('scr')],
    ['전략', 'play', () => open('strat')],
    ['TradingView 그림 가져오기', 'paste', () => (dialog.value = { k: 'import' })],
    [
      dark.value ? '밝은 화면으로' : '어두운 화면으로',
      dark.value ? 'sun' : 'moon',
      () => setSetting({ theme: dark.value ? 'light' : 'dark' }),
    ],
    ['백업과 복원', 'history', () => (dialog.value = { k: 'settings', tab: 'backup' })],
    ['설정', 'gear', () => (dialog.value = { k: 'settings' })],
  ];
  return (
    <>
      <header class="ph">
        <h2>더보기</h2>
        <span class="gap" />
        <SaveState />
      </header>
      <div class="scroll plist">
        {L.map(([n, ic, f, e]) => (
          <button type="button" onClick={f}>
            <Icon n={ic} s={22} />
            <span>{n}</span>
            {e && <small class="n">{e}</small>}
            <Icon n="right" s={18} />
          </button>
        ))}
      </div>
    </>
  );
}
