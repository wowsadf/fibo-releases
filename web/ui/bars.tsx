import { useEffect, useRef, useState } from 'preact/hooks';
import { intervalLabel } from '../../shared/bars.ts';
import { calendars, type Calendar } from '../../shared/calendar.ts';
import { TOOLS, toolOf, type Drawing, type ToolType } from '../../shared/drawing.ts';
import type { ChartKind } from '../engine/chart.ts';
import { clockOf } from '../engine/ticks.ts';
import {
  GRIDS,
  TZ_NAME,
  active,
  allCells,
  bare,
  canRedo,
  canUndo,
  change,
  chartPref,
  codeName,
  dark,
  dialog,
  drawCount,
  goRange,
  hideAll,
  layout,
  lockAll,
  nameOf,
  openLayout,
  pickTool,
  redo,
  replayPick,
  setChartPref,
  setGrid,
  setInterval_,
  setLayout,
  setSetting,
  settings,
  snapshot,
  toast,
  toggleBottom,
  togglePanel,
  toggleScale,
  tool,
  undo,
  unseen,
  type PanelId,
} from '../state/app.ts';
import * as docs from '../state/docs.ts';
import { link } from '../state/net.ts';
import { josa } from '../../shared/hangul.ts';
import { hasExt } from '../../shared/symbols.ts';
import { Icon, type IconName } from './icons.tsx';
import { Btn, Drop, DropMenu, Switch, Text, confirmBox, cx, type Item } from './kit.tsx';

export const KINDS: [ChartKind, string, string][] = [
  ['candle', '캔들', 'candle'],
  ['hollow', '속 빈 캔들', 'hollow'],
  ['volc', '거래량 캔들', 'volc'],
  ['bar', '막대', 'bar'],
  ['hl', '고저 막대', 'hl'],
  ['line', '선', 'line'],
  ['markers', '점이 있는 선', 'line'],
  ['hl2', '고저 중간선', 'hl'],
  ['ohlc4', '시고저종 평균선', 'line'],
  ['step', '계단선', 'stairs'],
  ['area', '영역', 'area'],
  ['hlc', '고저종 영역', 'hlc'],
  ['base', '기준선', 'base'],
  ['col', '세로 막대', 'col'],
  ['ha', '하이킨아시', 'ha'],
];
const ALL_IV: [string, string[]][] = [
  ['분', ['1', '2', '3', '5', '10', '15', '20', '30', '45', '90']],
  ['시간', ['60', '120', '180', '240', '300', '360', '480', '720', '1440']],
  ['일 이상', ['1D', '1W', '2W', '4W', '1M', '2M', '3M', '4M', '6M', '12M']],
];
export const ivName = (i: string) =>
  (({ '1D': '일', '1W': '주', '1M': '월' }) as Record<string, string>)[i] ?? intervalLabel(i);
/** 봉 간격 고르기: 별표로 막대에 꺼내 두고, 숫자로 직접 넣을 수도 있다 */
export function Intervals({ close }: { close(): void }) {
  const cur = active.value?.c.interval,
    fav = settings.value.intervals,
    [t, set] = useState('');
  return (
    <div class="ivs">
      {ALL_IV.map(([g, L]) => (
        <div key={g}>
          <div class="mh">{g}</div>
          <div class="ivg">
            {L.map((i) => (
              <span class={cx('ivc', i === cur && 'on')}>
                <button
                  type="button"
                  onClick={() => {
                    setInterval_(i);
                    close();
                  }}
                >
                  {intervalLabel(i)}
                </button>
                <button
                  type="button"
                  class="st"
                  aria-label={`${intervalLabel(i)} 즐겨찾기`}
                  aria-pressed={fav.includes(i)}
                  onClick={() =>
                    setSetting({
                      intervals: fav.includes(i)
                        ? fav.filter((x) => x !== i)
                        : [...fav, i].sort((a, b) => ORDER.indexOf(a) - ORDER.indexOf(b)),
                    })
                  }
                >
                  <Icon n={fav.includes(i) ? 'starOn' : 'star'} s={14} />
                </button>
              </span>
            ))}
          </div>
        </div>
      ))}
      <form
        class="ivf"
        onSubmit={(e) => {
          e.preventDefault();
          if (t.trim()) {
            setInterval_(t.trim());
            close();
          }
        }}
      >
        <Text v={t} set={set} ph="직접 입력 (90, 4H, 2W)" label="봉 간격 분" />
        <Btn kind="line">적용</Btn>
      </form>
    </div>
  );
}
const ORDER = ALL_IV.flatMap((x) => x[1]);

export function TopBar() {
  const a = active.value,
    c = a?.cfg.value,
    s = settings.value,
    fav = s.intervals,
    extra = c && !fav.includes(c.interval) ? [c.interval] : [],
    g = GRIDS.find((x) => x[0] === layout.value.grid)!;
  if (!c) return <header class="top" />;
  return (
    <header class="top">
      <span class="logo" aria-label="Fibo">
        <img src="/icon.svg" width="24" height="24" alt="" />
      </span>
      <button
        type="button"
        class="sym"
        title="종목 찾기 (글자를 바로 입력해도 됩니다)"
        onClick={() => (dialog.value = { k: 'search' })}
      >
        <b>{codeName(c.symbol)}</b>
        <span>{nameOf(c.symbol)}</span>
        <Icon n="search" s={16} />
      </button>
      <nav class="iv" aria-label="봉 간격">
        {[...fav, ...extra].map((i) => (
          <button
            type="button"
            class={cx(i === c.interval && 'on')}
            aria-pressed={i === c.interval}
            onClick={() => setInterval_(i)}
          >
            {ivName(i)}
          </button>
        ))}
        <Drop
          button={({ toggle, ref, open }) => (
            <button
              type="button"
              ref={ref}
              class={cx('ivm', open && 'open')}
              aria-label="다른 봉 간격"
              onClick={toggle}
            >
              <Icon n="down" s={16} />
            </button>
          )}
        >
          {(close) => <Intervals close={close} />}
        </Drop>
      </nav>
      <i class="sep" />
      <DropMenu
        button={({ toggle, ref }: any) => (
          <span ref={ref}>
            <Btn icon={KINDS.find((k) => k[0] === c.kind)?.[2]} tip="차트 종류" onClick={toggle} />
          </span>
        )}
        items={() => [
          ...KINDS.map(([k, n, ic]): Item => ({
            label: n,
            icon: ic,
            on: c.kind === k,
            run: () => a!.set({ kind: k }),
          })),
        ]}
      />
      <Btn
        icon="indicator"
        label="지표"
        class="wide-only"
        tip="지표 추가"
        tipKey="/"
        onClick={() => (dialog.value = { k: 'indicators' })}
      />
      <Btn icon="compare" tip="다른 종목과 비교" onClick={() => (dialog.value = { k: 'search', mode: 'compare' })} />
      <Btn
        icon="replay"
        tip="바 리플레이: 과거로 돌아가 한 봉씩 보기"
        on={!!a!.replay.value || a!.picking.value}
        onClick={replayPick}
      />
      <span class="gap" />
      <Btn
        icon="undo"
        tip={canUndo.value ? `되돌리기: ${canUndo.value}` : '되돌릴 작업 없음'}
        tipKey="Ctrl Z"
        disabled={!canUndo.value}
        onClick={undo}
      />
      <Btn
        icon="redo"
        tip={canRedo.value ? `다시 실행: ${canRedo.value}` : '다시 실행할 작업 없음'}
        tipKey="Ctrl Y"
        disabled={!canRedo.value}
        onClick={redo}
      />
      <i class="sep" />
      <SaveState />
      <Drop
        align="end"
        button={({ toggle, ref }) => (
          <span ref={ref}>
            <Btn icon={`g${g[0]}`} tip={`차트 배치: ${g[1]}`} onClick={toggle} />
          </span>
        )}
      >
        {() => <Layouts />}
      </Drop>
      <Btn icon="camera" class="spare" tip="차트 그림으로 저장" onClick={() => void snapshot()} />
      <Btn
        icon={dark.value ? 'sun' : 'moon'}
        class="spare"
        tip={dark.value ? '밝은 화면' : '어두운 화면'}
        onClick={() => setSetting({ theme: dark.value ? 'light' : 'dark' })}
      />
      <Btn icon="full" class="spare" tip="차트만 보기" tipKey="Alt 0" onClick={() => (bare.value = true)} />
      <Btn icon="gear" tip="설정" onClick={() => (dialog.value = { k: 'settings' })} />
      <i class="sep" />
      <Tabs />
    </header>
  );
}
const PANELS: [PanelId, string, IconName][] = [
  ['watch', '관심종목', 'list'],
  ['drawings', '그림', 'trend'],
  ['alerts', '알림', 'bell'],
  ['news', '뉴스·일정', 'news'],
];
export const Tabs = () => {
  const l = layout.value;
  return (
    <nav class="tabs" aria-label="옆 패널">
      {PANELS.map(([k, n, ic], i) => (
        <button
          type="button"
          title={`${n} 여닫기 (Alt+${i + 1})`}
          aria-label={n}
          class={cx(l.panel === k && 'on')}
          aria-pressed={l.panel === k}
          onClick={() => togglePanel(k)}
        >
          <Icon n={ic} />
          <span>{n}</span>
          {k === 'alerts' && unseen.value > 0 && <b class="cnt n">{unseen.value}</b>}
        </button>
      ))}
      <i class="sep" />
      {(
        [
          ['screener', '스크리너', 'filter'],
          ['strategy', '전략', 'steps'],
        ] as const
      ).map(([k, n, ic], i) => (
        <button
          type="button"
          title={`${n} 여닫기 (Alt+${i + 5})`}
          aria-label={n}
          class={cx(l.bottom === k && 'on')}
          aria-pressed={l.bottom === k}
          onClick={() => toggleBottom(k)}
        >
          <Icon n={ic} />
          <span>{n}</span>
        </button>
      ))}
    </nav>
  );
};
/** 저장 상태는 늘 보인다. 못 올린 변경이 있으면 몇 개인지 말한다. */
export function SaveState() {
  const n = docs.pending.value,
    e = docs.saveError.value,
    l = link.value,
    bad = l === 'off' || !!e,
    t = bad ? (n ? `${n}개 기기에 보관` : '연결 끊김') : n ? '저장 중' : '저장됨';
  return (
    <button
      type="button"
      class={cx('save', bad && 'warn')}
      aria-label={t}
      title={
        e ||
        (bad
          ? '서버가 다시 연결되면 자동으로 올립니다. 그림은 이 기기에 안전하게 있습니다.'
          : '모든 그림과 설정이 저장되어 있습니다')
      }
      onClick={() => (dialog.value = { k: 'settings', tab: 'backup' })}
    >
      <i />
      <span>{t}</span>
    </button>
  );
}
function Layouts() {
  const l = layout.value;
  return (
    <div class="lays">
      <div class="mh">배치</div>
      <div class="gg">
        {GRIDS.map(([k, n]) => (
          <Btn icon={`g${k}`} tip={n} on={l.grid === k} onClick={() => setGrid(k)} />
        ))}
      </div>
      <div class="mh">함께 움직이기</div>
      {(
        [
          ['symbol', '종목'],
          ['interval', '봉 간격'],
          ['cross', '십자선'],
          ['time', '시간 위치'],
        ] as const
      ).map(([k, n]) => (
        <label class="sync">
          <span>{n}</span>
          <Switch label={n} on={l.sync[k]} set={(v) => setLayout({ sync: { ...l.sync, [k]: v } })} />
        </label>
      ))}
      <div class="mh">저장한 화면</div>
      <Presets />
    </div>
  );
}
/** 배치에 이름을 붙여 저장해 두고 다시 연다 */
function Presets() {
  const L = docs.list<{ name: string; layout: any; order: number }>('preset').filter((p) => p.body.layout),
    [n, set] = useState('');
  const save = () => {
    const name = n.trim();
    if (!name) return;
    docs.put('preset', `l_${Date.now().toString(36)}`, {
      name,
      layout: { ...layout.peek(), cells: allCells() },
      order: Date.now(),
    });
    set('');
    toast(`"${name}" 화면을 저장했습니다`, 'good');
  };
  return (
    <div class="presets">
      {L.map((p) => (
        <div class="pre">
          <button type="button" onClick={() => openLayout(p.body.layout)}>
            {p.body.name}
          </button>
          <Btn
            icon="paste"
            tip="지금 화면으로 덮어쓰기"
            onClick={() => {
              docs.put('preset', p.id, { ...p.body, layout: { ...layout.peek(), cells: allCells() } });
              toast(`"${p.body.name}"${josa(p.body.name, '을', '를')} 지금 화면으로 바꿨습니다`, 'good');
            }}
          />
          <Btn
            icon="trash"
            tip="지우기"
            onClick={() => change('저장한 화면 지우기', [{ kind: 'preset', id: p.id, body: null }])}
          />
        </div>
      ))}
      <div class="pre">
        <Text v={n} set={set} ph="이 화면의 이름" label="화면 이름" onEnter={save} />
        <Btn kind="line" onClick={save}>
          저장
        </Btn>
      </div>
    </div>
  );
}

// ── 왼쪽 도구 ──
export const GROUPS: { id: string; name: string; groups: string[] }[] = [
  { id: '선', name: '선', groups: ['선'] },
  { id: '피보나치', name: '피보나치', groups: ['피보나치', '갠'] },
  { id: '채널', name: '채널', groups: ['채널'] },
  { id: '도형', name: '도형', groups: ['도형'] },
  { id: '글', name: '글과 표시', groups: ['글'] },
  { id: '측정', name: '계획과 측정', groups: ['측정'] },
  { id: '패턴', name: '패턴', groups: ['패턴'] },
];
const FIRST: Record<string, ToolType> = {
  선: 'trend',
  피보나치: 'fibChannel',
  채널: 'channel',
  도형: 'rect',
  글: 'text',
  측정: 'long',
  패턴: 'xabcd',
};
export const lastOf = (g: string) => settings.value.last[g] ?? FIRST[g];
export const toolsIn = (g: string) =>
  Object.entries(TOOLS)
    .filter(([, t]) => t.group === g)
    .map(([k]) => k as ToolType);
export function ToolRail() {
  const s = settings.value,
    fav = s.favTools;
  return (
    <nav class="rail" aria-label="그리기 도구">
      <Btn icon="cursor" side="right" tip="선택과 이동" tipKey="Esc" on={!tool.value} onClick={() => pickTool(null)} />
      {fav.length > 0 && (
        <div class="favs">
          {fav.map((t) => (
            <Btn
              key={t}
              icon={toolOf(t).icon}
              side="right"
              tip={toolOf(t).name}
              tipKey={toolOf(t).key}
              on={tool.value === t}
              onClick={() => pickTool(tool.value === t ? null : t)}
            />
          ))}
        </div>
      )}
      {GROUPS.map((g) => (
        <Flyout key={g.id} g={g} />
      ))}
      <hr />
      <DropMenu
        side="right"
        button={({ toggle, ref }: any) => (
          <span ref={ref} class="fly">
            <Btn
              icon="magnet"
              side="right"
              tip={`자석: ${s.magnet === 'off' ? '꺼짐' : s.magnet === 'weak' ? '가까울 때만' : '항상'}`}
              tipKey="Ctrl로 잠시 전환"
              on={s.magnet !== 'off'}
              onClick={() => setSetting({ magnet: s.magnet === 'off' ? 'weak' : 'off' })}
            />
            <button type="button" class="tri" aria-label="자석 세기" onClick={toggle} />
          </span>
        )}
        items={() => [
          { label: '끄기', on: s.magnet === 'off', run: () => setSetting({ magnet: 'off' }) },
          { label: '약하게: 봉 가까이에서만 붙기', on: s.magnet === 'weak', run: () => setSetting({ magnet: 'weak' }) },
          {
            label: '강하게: 항상 시고저종에 붙기',
            on: s.magnet === 'strong',
            run: () => setSetting({ magnet: 'strong' }),
          },
        ]}
      />
      <Btn
        icon="stay"
        side="right"
        tip="계속 그리기: 그린 뒤에도 도구 유지"
        on={s.stay}
        onClick={() => setSetting({ stay: !s.stay })}
      />
      <Btn
        icon={lockAll.value ? 'lock' : 'unlock'}
        side="right"
        tip={lockAll.value ? '모든 그림 잠금 풀기' : '모든 그림 잠그기'}
        on={lockAll.value}
        onClick={() => (lockAll.value = !lockAll.value)}
      />
      <Btn
        icon={hideAll.value ? 'eyeOff' : 'eye'}
        side="right"
        tip={hideAll.value ? '그림 다시 보이기' : '모든 그림 숨기기'}
        tipKey="Ctrl Alt H"
        on={hideAll.value}
        onClick={() => (hideAll.value = !hideAll.value)}
      />
      <Btn icon="trash" side="right" tip="이 종목의 그림 모두 지우기" onClick={() => void clearAll()} />
    </nav>
  );
}
export async function clearAll() {
  const s = active.value?.c.symbol;
  if (!s) return;
  const n = drawCount.value.get(s) ?? 0;
  if (!n) return void toast('이 종목에는 그림이 없습니다');
  const free = docs.list<Drawing>('drawing').filter((d) => d.body.symbol === s && !d.body.locked);
  if (!free.length) return void toast('잠긴 그림만 있습니다. 잠금을 풀어야 지울 수 있습니다.');
  if (
    await confirmBox(
      '그림 모두 지우기',
      `${nameOf(s)}의 그림 ${free.length}개를 지웁니다.${n > free.length ? ` 잠긴 ${n - free.length}개는 남깁니다.` : ''} 되돌리기나 휴지통에서 되살릴 수 있습니다.`,
      `${free.length}개 지우기`,
      true,
    )
  ) {
    change(
      `그림 ${free.length}개 지우기`,
      free.map((d) => ({ kind: 'drawing', id: d.id, body: null })),
    );
    toast(`${free.length}개를 지웠습니다`, 'info', { label: '되돌리기', run: undo });
  }
}
function Flyout({ g }: { g: (typeof GROUPS)[number] }) {
  const cur =
      g.groups.map((x) => settings.value.last[x]).find(Boolean) &&
      tool.value &&
      g.groups.includes(toolOf(tool.value).group)
        ? tool.value
        : lastOf(g.id),
    t = toolOf(cur),
    on = !!tool.value && g.groups.includes(toolOf(tool.value).group),
    fav = settings.value.favTools,
    hold = useRef(0);
  return (
    <DropMenu
      side="right"
      button={({ toggle, ref, open }: any) => (
        <span
          ref={ref}
          class="fly"
          onContextMenu={(e: Event) => {
            e.preventDefault();
            toggle();
          }}
        >
          <Btn
            icon={t.icon}
            side="right"
            tip={open ? undefined : t.name}
            aria-label={t.name}
            tipKey={t.key}
            on={on}
            onPointerDown={() => {
              hold.current = window.setTimeout(() => {
                hold.current = -1;
                toggle();
              }, 380);
            }}
            onClick={() => {
              if (hold.current === -1) return;
              clearTimeout(hold.current);
              pickTool(on ? null : cur);
            }}
          />
          <button type="button" class="tri" aria-label={`${g.name} 도구 더 보기`} onClick={toggle} />
        </span>
      )}
      items={() =>
        g.groups.flatMap((x): Item[] => [
          { head: x === '갠' ? '갠' : x === '글' ? '글과 표시' : x },
          ...toolsIn(x).map((k): Item => ({
            label: toolOf(k).name,
            icon: toolOf(k).icon,
            key: toolOf(k).key,
            run: () => pickTool(k),
            end: (
              <button
                type="button"
                class="st"
                aria-label={`${toolOf(k).name} 즐겨찾기`}
                aria-pressed={fav.includes(k)}
                onClick={() => setSetting({ favTools: fav.includes(k) ? fav.filter((f) => f !== k) : [...fav, k] })}
              >
                <Icon n={settings.value.favTools.includes(k) ? 'starOn' : 'star'} s={14} />
              </button>
            ),
          })),
        ])
      }
    />
  );
}

// ── 아래 기간 줄 ──
export const RANGES: [string, string, string, number][] = [
  ['1일', '1', '하루를 1분봉으로', 1],
  ['5일', '5', '닷새를 5분봉으로', 5],
  ['1개월', '30', '한 달을 30분봉으로', 31],
  ['3개월', '60', '석 달을 1시간봉으로', 92],
  ['6개월', '1D', '여섯 달을 일봉으로', 183],
  ['올해', '1D', '올해를 일봉으로', -1],
  ['1년', '1D', '1년을 일봉으로', 366],
  ['5년', '1W', '5년을 주봉으로', 1827],
  ['전체', '1M', '상장 뒤 전체를 월봉으로', 0],
];
export const TZS = Object.entries(TZ_NAME);
/** 지금 시각. 차트 아래의 시간축이 어느 시간인지 함께 보여 준다 */
function Now({ tz, cal }: { tz: string; cal?: Calendar }) {
  const [t, set] = useState(Date.now());
  useEffect(() => {
    let id = 0;
    const go = () => {
      set(Date.now());
      id = window.setTimeout(go, 1000 - (Date.now() % 1000));
    };
    go();
    return () => clearTimeout(id);
  }, []);
  const c = clockOf(cal ?? calendars.us, tz),
    d = new Date(t + c.off(t / 1000) * 1000);
  return (
    <>
      <time class="now">{d.toISOString().slice(11, 19)}</time>
      <span class="tzn"> {TZS.find((x) => x[0] === tz)?.[1] ?? tz}</span>
    </>
  );
}
export function FootBar() {
  const a = active.value,
    c = a?.cfg.value;
  if (!a || !c) return <footer class="foot" />;
  const p = chartPref(c.symbol),
    tz = settings.value.tz;
  return (
    <footer class="foot">
      <nav aria-label="보는 기간">
        {RANGES.map((r) => (
          <button type="button" title={r[2]} onClick={() => void goRange(r[1], r[3])}>
            {r[0]}
          </button>
        ))}
      </nav>
      <i class="sep" />
      <Drop
        side="top"
        button={({ toggle, ref }) => (
          <button type="button" ref={ref} data-goto onClick={toggle}>
            날짜로 이동
          </button>
        )}
      >
        {(close) => <Goto close={close} />}
      </Drop>
      <span class="gap" />
      {/^\d+$/.test(c.interval) && hasExt(c.symbol) && (
        <button
          type="button"
          class={cx(c.ext && 'on')}
          aria-pressed={c.ext}
          title="프리마켓과 애프터마켓 봉을 함께 봅니다"
          onClick={() => a.set({ ext: !c.ext })}
        >
          장외 시간
        </button>
      )}
      <DropMenu
        side="top"
        align="end"
        button={({ toggle, ref }: any) => (
          <button type="button" ref={ref} onClick={toggle}>
            <Now tz={tz} cal={a.s?.axis.cal} />
          </button>
        )}
        items={() => TZS.map(([k, n]) => ({ label: n, on: tz === k, run: () => setSetting({ tz: k }) }))}
      />
      <i class="sep" />
      <button
        type="button"
        class={cx(p.scale === 'log' && 'on')}
        aria-pressed={p.scale === 'log'}
        title="로그 눈금 (Alt+L)"
        onClick={() => toggleScale('log')}
      >
        로그
      </button>
      <button
        type="button"
        class={cx(p.scale === 'pct' && 'on')}
        aria-pressed={p.scale === 'pct'}
        title="% 눈금 (Alt+P)"
        onClick={() => toggleScale('pct')}
      >
        %
      </button>
      <button
        type="button"
        class={cx(p.invert && 'on')}
        aria-pressed={!!p.invert}
        title="위아래 뒤집기 (Alt+I)"
        onClick={() => setChartPref(c.symbol, { invert: !p.invert })}
      >
        뒤집기
      </button>
    </footer>
  );
}
export function Goto({ close }: { close(): void }) {
  const a = active.value!,
    [d, set] = useState(new Date(Date.now() - 365 * 864e5).toISOString().slice(0, 10)),
    go = async () => {
      const t = Date.parse(d + 'T00:00:00Z') / 1000;
      if (!Number.isFinite(t)) return;
      close();
      const shown = a.shownKey;
      for (let n = 0; n < 12 && a.s && t / 86400 < a.s.axis.dayAt(0); n++) {
        const before = a.s.bars.t[0];
        await a.moreHours(true);
        if (a.shownKey !== shown || !a.chart || a !== active.peek()) return;
        if (!a.s || a.s.bars.t[0] >= before) break;
      }
      const f = a.s?.bars.t[0];
      if (f && t < f - 86400 * 3)
        toast(`이 간격의 자료는 ${new Date(f * 1000).toISOString().slice(0, 10)}부터 있습니다`);
      const S = a.s;
      if (S) {
        const day = t / 86400,
          k = S.bars.t.findIndex((_, i) => S.axis.dayAt(i) >= day);
        a.chart?.goto(k < 0 ? t + 15 * 3600 : S.bars.t[k]);
      }
    };
  return (
    <form
      class="goto"
      onSubmit={(e) => {
        e.preventDefault();
        go();
      }}
    >
      <input class="input" type="date" value={d} aria-label="이동할 날짜" onInput={(e) => set(e.currentTarget.value)} />
      <Btn kind="fill" type="submit">
        이동
      </Btn>
    </form>
  );
}

export const goTo = (r: (typeof RANGES)[number]) => void goRange(r[1], r[3]);
