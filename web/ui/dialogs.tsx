import { kb } from '../keyname.ts';
import { useEffect, useRef, useState } from 'preact/hooks';
import type { Alert } from '../../server/alerts.ts';
import { intervalLabel } from '../../shared/bars.ts';
import { shiftPoint, splitFactor, toolOf, type Drawing, type Level } from '../../shared/drawing.ts';
import { longer } from '../../shared/higher.ts';
import { canWatch, condText, firstCond, linesOf, type IndCond } from '../../shared/indcond.ts';
import { INDICATORS, canTf, inputsOf, type Indicator } from '../../shared/indicators.ts';
import { digitsOf, formatPrice } from '../../shared/symbols.ts';
import { BUNDLES } from '../../shared/instruments.ts';
import {
  PHONE,
  active,
  addIndicator,
  change,
  chartPref,
  setChartPref,
  codeName,
  dialog,
  dropUse,
  editDrawing,
  levelNow,
  nameOf,
  newAlert,
  openSymbol,
  saveAlert,
  setSetting,
  setUse,
  settings,
  toast,
  useLabel,
  curList,
  watchlists,
  setLayout,
  saveList,
  undo,
} from '../state/app.ts';
import {
  canCount,
  countBy,
  onImport,
  placeByCalendar,
  placeText,
  retryPlace,
  titleOf,
  waitText,
  type ImportReport,
} from '../state/tv.ts';
import * as docs from '../state/docs.ts';
import { quoteOf } from '../state/market.ts';
import { api } from '../state/net.ts';
import { canAlert, LineSample } from './drawbar.tsx';
import { Icon } from './icons.tsx';
import { Btn, ColorPick, Dialog, Empty, Num, Row, Seg, Select, Switch, Text, cx, dateText } from './kit.tsx';
import { HELP } from './samples.ts';
import { Search, matches } from './search.tsx';
import { ChartSheet } from './mobile.tsx';
import { SettingsBox } from './settings.tsx';

export const shut = () => (dialog.value = null);
export function Dialogs() {
  const d = dialog.value;
  if (!d) return null;
  const key = JSON.stringify([d.k, d.id, d.uid]);
  switch (d.k) {
    case 'search':
      return <Search key={d.start} mode={d.mode} start={d.start} onPick={d.onPick} onClose={shut} />;
    case 'commands':
      return <Search key="cmd" start=">" onClose={shut} />;
    case 'indicators':
      return <Indicators />;
    case 'indicator':
      return <IndicatorBox key={key} uid={d.uid} />;
    case 'drawing':
      return <DrawingBox key={key} id={d.id} />;
    case 'text':
      return <TextBox key={key} id={d.id} />;
    case 'alert':
      return <AlertBox key={key} a={d.a} />;
    case 'import':
      return <ImportBox />;
    case 'waiting':
      return <WaitingBox symbol={d.symbol} />;
    case 'bundles':
      return <Bundles />;
    case 'imported':
      return <Imported r={d.r} />;
    case 'history':
      return <History id={d.id} />;
    case 'settings':
      return <SettingsBox tab={d.tab} />;
    case 'help':
      return <Help />;
    case 'event':
      return <EventBox />;
    case 'syntax':
      return <Syntax />;
    case 'styles':
      return <Styles id={d.id} />;
    case 'chartsheet':
      return <ChartSheet close={shut} />;
    default:
      return null;
  }
}

// ── 지표 ──
function Indicators() {
  const [q, set] = useState(''),
    G = ['추세', '가격대', '모멘텀', '변동성', '거래량', '패턴'] as const,
    a = active.value,
    cur = a?.cfg.value?.uses ?? [],
    L = Object.entries(INDICATORS).filter(([k, d]) => !q || matches(d.name + ' ' + d.short + ' ' + k, q)),
    pick = (k: string) => addIndicator(k),
    [mark, setMark] = useState(0),
    flat = G.flatMap((g) => L.filter(([, d]) => d.group === g));
  return (
    <Dialog title="지표" onClose={shut} class="inds" wide>
      <div class="sbox in">
        <Icon n="search" />
        <input
          autofocus
          value={q}
          placeholder="지표 찾기 (예: 볼린저, rsi, ㅇㄷㅍㄱ)"
          aria-label="지표 찾기"
          spellcheck={false}
          onInput={(e) => {
            set(e.currentTarget.value);
            setMark(0);
          }}
          onKeyDown={(e) => {
            if (e.isComposing) return;
            if (e.key === 'Enter' && flat[mark]) {
              pick(flat[mark][0]);
              if (!e.shiftKey) shut();
            }
            if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
              e.preventDefault();
              setMark((mark + (e.key === 'ArrowDown' ? 1 : -1) + flat.length) % Math.max(1, flat.length));
            }
          }}
        />
      </div>
      <div class="ig">
        <div class="il">
          {G.map((g) => {
            const M = L.filter(([, d]) => d.group === g);
            return M.length ? (
              <section key={g}>
                <div class="mh">{g}</div>
                {M.map(([k, d]) => (
                  <button
                    type="button"
                    key={k}
                    class={cx('irow', q && flat[mark]?.[0] === k && 'on')}
                    onClick={() => pick(k)}
                  >
                    <b>{d.name}</b>
                    <small>{d.desc}</small>
                    {cur.some((u) => u.id === k) && <em>{cur.filter((u) => u.id === k).length}</em>}
                  </button>
                ))}
              </section>
            ) : null;
          })}
          {!L.length && (
            <Empty title="그런 지표가 없습니다">직접 만들려면 아래쪽 "전략" 칸에서 스크립트를 쓰면 됩니다.</Empty>
          )}
        </div>
        <aside class="icur">
          <div class="mh">차트에 있는 지표</div>
          {cur.map((u) => (
            <div class="ind">
              <button type="button" class="in" onClick={() => (dialog.value = { k: 'indicator', uid: u.uid })}>
                {useLabel(u)}
              </button>
              <span class="acts show">
                <Btn icon="gear" tip="설정" onClick={() => (dialog.value = { k: 'indicator', uid: u.uid })} />
                <Btn icon="close" tip="지우기" onClick={() => a && dropUse(a, u.uid)} />
              </span>
            </div>
          ))}
          {!cur.length && <p class="mute">왼쪽에서 누르면 바로 들어갑니다.</p>}
          <IndSets />
        </aside>
      </div>
    </Dialog>
  );
}
/** 자주 쓰는 지표 묶음 */
function IndSets() {
  const L = docs.list<{ name: string; uses?: any[] }>('preset').filter((p) => p.body.uses),
    [n, set] = useState(''),
    a = active.value;
  const save = () => {
    if (!n.trim() || !a) return;
    docs.put('preset', `i_${Date.now().toString(36)}`, { name: n.trim(), uses: a.c.uses });
    set('');
    toast('지표 묶음을 저장했습니다', 'good');
  };
  return (
    <div class="presets">
      <div class="mh">지표 묶음</div>
      {L.map((p) => (
        <div class="pre">
          <button
            type="button"
            onClick={() =>
              a?.set({ uses: p.body.uses!.map((u) => ({ ...u, uid: Math.random().toString(36).slice(2, 9) })) })
            }
          >
            {p.body.name}
          </button>
          <Btn
            icon="trash"
            tip="지우기"
            onClick={() => change('지표 묶음 지우기', [{ kind: 'preset', id: p.id, body: null }])}
          />
        </div>
      ))}
      <div class="pre">
        <Text v={n} set={set} ph="지금 지표를 묶음으로" label="묶음 이름" onEnter={save} />
        <Btn kind="line" onClick={save}>
          저장
        </Btn>
      </div>
    </div>
  );
}
const SRC: [string, string][] = [
  ['close', '종가'],
  ['open', '시가'],
  ['high', '고가'],
  ['low', '저가'],
  ['hl2', '(고+저)/2'],
  ['hlc3', '(고+저+종)/3'],
  ['ohlc4', '(시+고+저+종)/4'],
];
const TFS = ['5', '15', '30', '60', '240', '1D', '1W', '2W', '4W', '1M'];
/** 지표의 설정 칸 */
function Inputs({
  d,
  v,
  set,
}: {
  d: Indicator;
  v: Record<string, number | string>;
  set: (id: string, x: number | string) => void;
}) {
  return (
    <>
      {d.inputs.map((i) => (
        <Row label={i.name} key={i.id}>
          {i.type === 'source' || i.type === 'pick' ? (
            <Select
              label={i.name}
              v={String(v[i.id])}
              items={i.type === 'source' ? SRC : i.pick!}
              set={(x) => set(i.id, x)}
            />
          ) : (
            <Num
              label={i.name}
              v={Number(v[i.id])}
              int={i.type === 'int'}
              step={i.step ?? 1}
              min={i.min}
              max={i.max}
              set={(x) => set(i.id, x)}
            />
          )}
        </Row>
      ))}
    </>
  );
}
function IndicatorBox({ uid }: { uid: string }) {
  const c = active.value!,
    u = c.cfg.value!.uses.find((x) => x.uid === uid),
    was = useRef(u);
  if (!u) {
    queueMicrotask(shut);
    return null;
  }
  const d = INDICATORS[u.id],
    v = inputsOf(u),
    ch = c.chart;
  return (
    <Dialog
      title={d.name}
      onClose={shut}
      foot={
        <>
          <Btn kind="plain" onClick={() => setUse(c, uid, { inputs: {}, colors: {}, tf: undefined })}>
            기본값으로
          </Btn>
          <span class="gap" />
          <Btn
            kind="line"
            onClick={() => {
              if (was.current) setUse(c, uid, was.current);
              shut();
            }}
          >
            취소
          </Btn>
          <Btn kind="fill" onClick={shut}>
            확인
          </Btn>
        </>
      }
    >
      <p class="lead">{d.desc}</p>
      <Inputs d={d} v={v} set={(id, x) => setUse(c, uid, { inputs: { ...u.inputs, [id]: x } })} />
      {canTf(u.id) && (
        <Row
          label="계산할 봉"
          help="더 긴 봉에서 계산해 이 차트에 겹칩니다. 마감된 봉의 값만 쓰므로 지난 값이 바뀌지 않습니다"
        >
          <Select
            label="계산할 봉"
            v={u.tf ?? ''}
            items={[
              ['', '차트와 같음'],
              ...TFS.filter((t) => t === u.tf || longer(t, c.c.interval)).map(
                (t) => [t, intervalLabel(t) + '봉'] as [string, string],
              ),
            ]}
            set={(x) => setUse(c, uid, { tf: x || undefined })}
          />
        </Row>
      )}
      {d.plots.filter((p) => p.kind !== 'columns').length > 0 && <div class="mh">색</div>}
      {d.plots
        .filter((p) => p.kind !== 'columns')
        .map((p) => (
          <Row label={p.name}>
            <ColorPick
              v={u.colors?.[p.id] ?? ch?.tone(p.color) ?? '#2f74b5'}
              label={p.name}
              set={(x) => setUse(c, uid, { colors: { ...u.colors, [p.id]: x } })}
            />
          </Row>
        ))}
    </Dialog>
  );
}

// ── 그림 설정 ──
const RNG: [string, number, number][] = [
  ['분봉', 60, 3599],
  ['시간봉', 3600, 86399],
  ['일봉', 86400, 604799],
  ['주봉', 604800, 2591999],
  ['월봉 이상', 2592000, 1e10],
];
function DrawingBox({ id }: { id: string }) {
  const d = docs.get<Drawing>('drawing', id),
    was = useRef(d),
    [tab, setTab] = useState<'look' | 'points' | 'more'>('look');
  if (!d) {
    queueMicrotask(shut);
    return null;
  }
  const t = toolOf(d.type),
    o = t.opts ?? [],
    s = d.style,
    set = (p: Partial<Drawing>) => editDrawing(id, p),
    st = (p: Partial<Drawing['style']>) => set({ style: { ...s, ...p } }),
    L = d.levels,
    setL = (i: number, p: Partial<Level>) => set({ levels: L!.map((l, k) => (k === i ? { ...l, ...p } : l)) }),
    cell = active.value,
    ax = cell?.s?.axis,
    dg = digitsOf(d.symbol, d.points[0].p),
    f = splitFactor(d.splitAt, cell?.s?.info.splits ?? []);
  const same = cell?.c.symbol === d.symbol,
    now = levelNow(d),
    pos = d.type === 'long' || d.type === 'short';
  return (
    <Dialog
      title={
        <>
          {t.name}
          <small>
            {codeName(d.symbol)}
            {d.origin && ', TradingView에서 가져옴'}
          </small>
        </>
      }
      onClose={shut}
      foot={
        <>
          <Btn
            onClick={() => {
              const { target: _, stop: __, ...style } = d.style;
              setSetting({ styles: { ...settings.peek().styles, [d.type]: { style, levels: d.levels } } });
              toast(`앞으로 그리는 ${t.name}에 이 모양을 씁니다`, 'good');
            }}
          >
            기본 모양으로 저장
          </Btn>
          <span class="gap" />
          <Btn
            kind="line"
            onClick={() => {
              if (was.current && was.current !== d) docs.put('drawing', id, was.current);
              shut();
            }}
          >
            취소
          </Btn>
          <Btn kind="fill" onClick={shut}>
            확인
          </Btn>
        </>
      }
    >
      <div class="subtabs">
        {(
          [
            ['look', '모양'],
            ['points', '위치'],
            ['more', '표시'],
          ] as const
        ).map(([k, n]) => (
          <button type="button" class={cx(tab === k && 'on')} onClick={() => setTab(k)}>
            {n}
          </button>
        ))}
      </div>
      {tab === 'look' && (
        <>
          {o.includes('text') && (
            <Row label="글">
              <Text area={2} v={d.text ?? ''} label="글" set={(text) => set({ text })} />
            </Row>
          )}
          {o.includes('text') && (
            <Row label="글자">
              <Select
                label="글자 크기"
                v={String(s.fontSize ?? 12)}
                set={(x) => st({ fontSize: +x })}
                items={['10', '11', '12', '14', '16', '20', '24', '32'].map((x) => [x, x])}
              />
              <Btn label="가" class={cx('b')} tip="굵게" on={!!s.bold} onClick={() => st({ bold: !s.bold })} />
              {(d.type === 'text' || d.type === 'note') && (
                <ColorPick v={s.color} label="글자 색" set={(color) => st({ color, textColor: undefined })} />
              )}
            </Row>
          )}
          {!L && d.type !== 'text' && (
            <Row label="선">
              <ColorPick v={s.color} label="선 색" set={(color) => st({ color })} />
              <LineOpts s={s} st={st} />
            </Row>
          )}
          {L && (
            <Row label="선">
              <LineOpts s={s} st={st} />
            </Row>
          )}
          {o.includes('fill') && (
            <Row label="채우기">
              <Switch label="채우기" on={!!s.fillOn} set={(fillOn) => st({ fillOn })} />
              {!L && s.fillOn && (
                <ColorPick
                  v={s.fill ?? 'rgba(47, 116, 181, 0.12)'}
                  alpha
                  label="채움 색"
                  set={(fill) => st({ fill })}
                />
              )}
            </Row>
          )}
          {o.includes('ext') && (
            <Row label="늘이기">
              <Btn label="왼쪽" on={!!s.extL} onClick={() => st({ extL: !s.extL })} kind="line" />
              <Btn label="오른쪽" on={!!s.extR} onClick={() => st({ extR: !s.extR })} kind="line" />
            </Row>
          )}
          {o.includes('arrows') && (
            <Row label="화살촉">
              <Btn label="시작" on={!!s.arrowL} onClick={() => st({ arrowL: !s.arrowL })} kind="line" />
              <Btn label="끝" on={!!s.arrowR} onClick={() => st({ arrowR: !s.arrowR })} kind="line" />
            </Row>
          )}
          {o.includes('mid') && !L && (
            <Row label="가운데 선">
              <Switch label="가운데 선" on={!!s.mid} set={(mid) => st({ mid })} />
            </Row>
          )}
          {o.includes('reverse') && (
            <Row label="거꾸로">
              <Switch label="거꾸로" on={!!s.reverse} set={(reverse) => st({ reverse })} />
            </Row>
          )}
          {o.includes('labels') && (
            <Row label={L ? '레벨 이름표' : '가격 이름표'}>
              <Btn
                label="레벨 숫자"
                on={!!s.showLevels}
                onClick={() => st({ showLevels: !s.showLevels })}
                kind="line"
              />
              <Btn label="가격" on={!!s.showPrices} onClick={() => st({ showPrices: !s.showPrices })} kind="line" />
              {L && <Btn label="%로" on={!!s.percent} onClick={() => st({ percent: !s.percent })} kind="line" />}
              {L && (
                <Btn
                  label="오른쪽에"
                  on={!!s.labelRight}
                  onClick={() => st({ labelRight: !s.labelRight })}
                  kind="line"
                />
              )}
            </Row>
          )}
          {L && (
            <>
              <div class="mh lvh">
                <span>레벨</span>
                <span class="gap" />
                <ColorPick
                  v={L.find((l) => l.on)?.color ?? s.color}
                  label="모든 레벨 색"
                  set={(color) => set({ style: { ...s, color }, levels: L.map((l) => ({ ...l, color })) })}
                />
              </div>
              <div class="levels">
                {L.map((l, i) => {
                  const p = same && l.on ? now.find((x) => Math.abs(x.level - l.v) < 1e-9)?.price : undefined;
                  return (
                    <div class={cx('lvl', !l.on && 'off')}>
                      <input
                        type="checkbox"
                        checked={l.on}
                        aria-label={`레벨 ${l.v} 보이기`}
                        onChange={() => setL(i, { on: !l.on })}
                      />
                      <Num v={l.v} label="레벨" w={72} step={0.1} set={(v) => setL(i, { v })} />
                      <ColorPick v={l.color} label="레벨 색" set={(color) => setL(i, { color })} />
                      <span class="n">{p !== undefined ? formatPrice(p, dg) : ''}</span>
                      <Btn icon="close" tip="레벨 빼기" onClick={() => set({ levels: L.filter((_, k) => k !== i) })} />
                    </div>
                  );
                })}
                <Btn
                  icon="plus"
                  label="레벨 더하기"
                  onClick={() =>
                    set({
                      levels: [
                        ...L,
                        {
                          v: +(Math.max(0, ...L.map((l) => l.v)) + 0.5).toFixed(3),
                          color: L.at(-1)?.color ?? s.color,
                          on: true,
                        },
                      ].sort((a, b) => a.v - b.v),
                    })
                  }
                />
              </div>
              {same && <p class="mute">오른쪽 값은 지금 봉에서 각 레벨의 가격입니다.</p>}
            </>
          )}
          {pos && (
            <>
              <Row label="목표가">
                <Num v={+(s.target! * f).toFixed(dg)} step={10 ** -dg} set={(x) => st({ target: x / f })} />
              </Row>
              <Row label="손절가">
                <Num v={+(s.stop! * f).toFixed(dg)} step={10 ** -dg} set={(x) => st({ stop: x / f })} />
              </Row>
              <RiskSize d={d} f={f} />
            </>
          )}
        </>
      )}
      {tab === 'points' && (
        <>
          <p class="lead">점의 시각과 가격입니다. 선은 봉 번호를 기준으로 곧게 잇습니다.</p>
          {d.type === 'brush' || d.type === 'marker' ? (
            <p class="mute">붓 그림은 점이 {d.points.length}개라 여기서 고치지 않습니다.</p>
          ) : (
            d.points.map((p, i) => {
              return (
                <div class="pt">
                  <b>{i + 1}</b>
                  <Num
                    label="가격"
                    w={110}
                    v={+(p.p * f).toFixed(dg + 2)}
                    step={10 ** -dg}
                    set={(x) => set({ points: d.points.map((q, j) => (j === i ? { ...q, p: x / f } : q)) })}
                  />
                  {ax && same && (
                    <span class="step">
                      <Btn
                        icon="left"
                        tip="한 봉 앞으로"
                        onClick={() => set({ points: d.points.map((q, j) => (j === i ? shiftPoint(ax, q, -1) : q)) })}
                      />
                      <time class="n">
                        {dateText(p.t * 1000, {
                          year: 'numeric',
                          month: '2-digit',
                          day: '2-digit',
                          ...(ax.iv.kind === 'min' ? { hour: '2-digit', minute: '2-digit', hour12: false } : {}),
                        })}
                      </time>
                      <Btn
                        icon="right"
                        tip="한 봉 뒤로"
                        onClick={() => set({ points: d.points.map((q, j) => (j === i ? shiftPoint(ax, q, 1) : q)) })}
                      />
                    </span>
                  )}
                </div>
              );
            })
          )}
          {f !== 1 && (
            <p class="warn">
              그린 뒤 주식분할이 있어 {+(1 / f).toFixed(4)}:1로 맞춰 보여 줍니다. 저장된 원래 값은 그대로입니다.
            </p>
          )}
        </>
      )}
      {tab === 'more' && (
        <>
          <Row label="이름" help="그림 목록과 알림에 쓰입니다">
            <Text v={d.name ?? ''} ph={t.name} label="그림 이름" set={(name) => set({ name: name || undefined })} />
          </Row>
          <Row label="보이기">
            <Switch label="보이기" on={d.visible} set={(visible) => set({ visible })} />
          </Row>
          <Row label="잠그기" help="실수로 옮기거나 지우지 않게 합니다">
            <Switch label="잠그기" on={d.locked} set={(locked) => set({ locked })} />
          </Row>
          <Row label="보이는 봉 간격" help="고르지 않으면 모든 간격에서 보입니다">
            <div class="chips">
              {RNG.map(([n, a, b]) => {
                const on = !!d.range && d.range[0] <= a && d.range[1] >= b;
                return (
                  <Btn
                    label={n}
                    kind="line"
                    on={on}
                    onClick={() => {
                      const r = d.range,
                        set2 = RNG.filter(([m, x, y]) => (m === n ? !on : !!r && r[0] <= x && r[1] >= y));
                      if (!set2.length) return set({ range: undefined });
                      const i = RNG.findIndex((z) => z[0] === set2[0][0]),
                        j = RNG.findIndex((z) => z[0] === set2.at(-1)![0]);
                      set({ range: [RNG[i][1], RNG[j][2]] });
                    }}
                  />
                );
              })}
            </div>
          </Row>
          {d.origin && (
            <Row
              label="출처"
              help={
                d.origin.verified
                  ? '실제 자료로 확인한 종류입니다'
                  : '이 종류는 실제 TradingView 자료로 확인하지 못했습니다. 위치를 한 번 살펴봐 주세요.'
              }
            >
              <span class="mute">TradingView {d.origin.symbol}</span>
            </Row>
          )}
          {d.origin && placeText(d) && (
            <Row label="점의 자리" help={placeText(d)}>
              {d.origin.bars && d.origin.cal && (
                <Seg
                  label="봉 세는 방법"
                  v={d.origin.how === 'view' ? '' : d.origin.how!}
                  set={(x) => countBy(d, x as 'bars' | 'calendar')}
                  items={[
                    ['bars', '실제 봉'],
                    ['calendar', '거래 달력'],
                  ]}
                />
              )}
            </Row>
          )}
          <Row label="기록">
            <Btn
              icon="history"
              label="예전 모습 보기"
              kind="line"
              onClick={() => (dialog.value = { k: 'history', id })}
            />
          </Row>
        </>
      )}
    </Dialog>
  );
}
const LineOpts = ({ s, st }: { s: Drawing['style']; st(p: Partial<Drawing['style']>): void }) => (
  <>
    <Seg
      label="굵기"
      v={String(s.width)}
      set={(w) => st({ width: +w })}
      items={['1', '2', '3', '4'].map((w) => [w, <LineSample w={+w} d={0} />, `${w}px`])}
    />
    <Seg
      label="선 모양"
      v={String(s.dash)}
      set={(x) => st({ dash: +x as 0 | 1 | 2 })}
      items={(['실선', '긴 점선', '짧은 점선'] as const).map((n, k) => [String(k), <LineSample w={1.5} d={k} />, n])}
    />
  </>
);
/** 계좌와 위험 비율로 몇 주를 살지 계산한다 */
function RiskSize({ d, f }: { d: Drawing; f: number }) {
  const [acc, setA] = useState(+(localStorage.getItem('fibo-acc') ?? 10000)),
    [rk, setR] = useState(+(localStorage.getItem('fibo-risk') ?? 1));
  useEffect(() => {
    localStorage.setItem('fibo-acc', String(acc));
    localStorage.setItem('fibo-risk', String(rk));
  }, [acc, rk]);
  const e = d.points[0].p * f,
    s = d.style.stop! * f,
    t = d.style.target! * f,
    r = Math.abs(e - s),
    n = r > 0 ? (acc * rk) / 100 / r : 0;
  return (
    <>
      <div class="mh">얼마나 살까</div>
      <Row label="계좌 금액">
        <Num v={acc} min={0} w={110} step={1000} set={setA} />
      </Row>
      <Row label="잃어도 되는 비율">
        <Num v={rk} min={0.01} max={100} step={0.25} unit="%" set={setR} />
      </Row>
      <Row label="수량">
        <b class="n">{n >= 1 ? Math.floor(n).toLocaleString() : n.toFixed(4)}</b>
        <span class="mute n">
          손익비 {r > 0 ? (Math.abs(t - e) / r).toFixed(2) : '–'}, 금액{' '}
          {(Math.max(0, n >= 1 ? Math.floor(n) : n) * e).toLocaleString('ko-KR', { maximumFractionDigits: 0 })}
        </span>
      </Row>
    </>
  );
}
/** 이름을 붙여 둔 모양. 같은 종류의 그림에 한 번에 입힌다 */
function Styles({ id }: { id: string }) {
  const d = docs.get<Drawing>('drawing', id),
    [n, set] = useState('');
  if (!d) {
    queueMicrotask(shut);
    return null;
  }
  const L = docs
      .list<any>('preset')
      .filter((p) => p.body.tool && (p.body.tool === d.type || (!d.levels && !p.body.levels))),
    pack = () => {
      const { target: _, stop: __, ...style } = d.style;
      return { style, levels: d.levels };
    },
    save = () => {
      if (!n.trim()) return;
      docs.put('preset', `d_${Date.now().toString(36)}`, { name: n.trim(), tool: d.type, ...pack() });
      set('');
      toast(`"${n.trim()}" 모양을 저장했습니다`, 'good');
    };
  return (
    <Dialog title={`${toolOf(d.type).name} 모양`} onClose={shut} class="small">
      <div class="presets flat">
        {!L.length && (
          <p class="mute">
            저장한 모양이 없습니다. 지금 모양에 이름을 붙여 저장하면 다른 그림에도 바로 입힐 수 있습니다.
          </p>
        )}
        {L.map((p) => (
          <div class="pre">
            <i
              class="swl"
              style={{ background: p.body.levels?.find((l: Level) => l.on)?.color ?? p.body.style.color }}
            />
            <button
              type="button"
              onClick={() => {
                editDrawing(id, {
                  style: { ...d.style, ...p.body.style },
                  ...(p.body.levels ? { levels: p.body.levels } : {}),
                });
                shut();
              }}
            >
              {p.body.name}
            </button>
            <Btn
              icon="trash"
              tip="지우기"
              onClick={() => change('모양 지우기', [{ kind: 'preset', id: p.id, body: null }])}
            />
          </div>
        ))}
        <div class="pre">
          <Text v={n} set={set} ph="지금 모양의 이름" label="모양 이름" onEnter={save} />
          <Btn kind="line" onClick={save}>
            저장
          </Btn>
        </div>
      </div>
    </Dialog>
  );
}
function TextBox({ id }: { id: string }) {
  const d = docs.get<Drawing>('drawing', id),
    [t, set] = useState(d?.text === '글' || d?.text === '메모' ? '' : (d?.text ?? ''));
  if (!d) {
    queueMicrotask(shut);
    return null;
  }
  const ok = () => {
    editDrawing(id, { text: t || (d.type === 'text' ? '글' : '') }, '글 고치기');
    shut();
  };
  return (
    <Dialog
      title={toolOf(d.type).name === '글' ? '글' : `${toolOf(d.type).name}에 글`}
      onClose={shut}
      class="small"
      foot={
        <>
          <Btn kind="line" onClick={shut}>
            취소
          </Btn>
          <Btn kind="fill" onClick={ok}>
            확인
          </Btn>
        </>
      }
    >
      <textarea
        class="input"
        rows={3}
        autofocus
        value={t}
        aria-label="글"
        onInput={(e) => set(e.currentTarget.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) ok();
        }}
        placeholder="여러 줄로 쓸 수 있습니다"
      />
    </Dialog>
  );
}

function History({ id }: { id: string }) {
  const [L, set] = useState<any[] | null>(null),
    [e, setE] = useState(''),
    cur = docs.get<Drawing>('drawing', id);
  useEffect(() => {
    api(`history?kind=drawing&id=${encodeURIComponent(id)}`)
      .then((r) => set(r.items))
      .catch((x) => setE((x as Error).message));
  }, [id]);
  const say = (a: any, b: any) => {
    if (a.deleted) return '지움';
    if (!b) return '처음 그림';
    if (b.deleted) return '되살림';
    const x = a.body,
      y = b.body;
    return (
      [
        JSON.stringify(x.points) !== JSON.stringify(y.points) && '위치',
        JSON.stringify(x.style) !== JSON.stringify(y.style) && '모양',
        JSON.stringify(x.levels) !== JSON.stringify(y.levels) && '레벨',
        x.text !== y.text && '글',
        x.locked !== y.locked && '잠금',
        x.visible !== y.visible && '보이기',
      ]
        .filter(Boolean)
        .join(', ') || '그 밖의 변경'
    );
  };
  return (
    <Dialog title="예전 모습" onClose={shut}>
      {e && <Empty title="기록을 불러오지 못했습니다">{e}</Empty>}
      <p class="lead">바뀔 때마다 남긴 기록입니다. 고르면 그때 모습으로 돌아가고, 다시 되돌릴 수도 있습니다.</p>
      {L?.map((h, i) => (
        <div class="dr">
          <span class="dn1">
            <b>{say(h, L[i + 1])}</b>
            <small>
              {dateText(h.at, {
                year: 'numeric',
                month: 'short',
                day: 'numeric',
                hour: '2-digit',
                minute: '2-digit',
                hour12: false,
              })}
              , {h.device}
            </small>
          </span>
          {i === 0 && cur ? (
            <span class="mute">지금</span>
          ) : (
            h.body &&
            !h.deleted && (
              <Btn
                kind="line"
                onClick={() => {
                  change('예전 모습으로', [{ kind: 'drawing', id, body: h.body }]);
                  toast('그때 모습으로 돌렸습니다', 'good');
                  shut();
                }}
              >
                이때로
              </Btn>
            )
          )}
        </div>
      ))}
    </Dialog>
  );
}

// ── 알림 ──
function AlertBox({ a: init }: { a: Partial<Alert> }) {
  const old = !!init.id,
    [a, set0] = useState<Alert>(
      () =>
        ({
          ...newAlert(),
          ...(init.kind === 'drawing'
            ? { scale: chartPref(init.symbol!).scale === 'log' ? ('log' as const) : ('lin' as const) }
            : {}),
          ...init,
          ...(init.price
            ? { price: +init.price.toFixed(digitsOf(init.symbol ?? active.value!.c.symbol, init.price)) }
            : {}),
        }) as Alert,
    ),
    set = (p: Partial<Alert>) => set0({ ...a, ...p }),
    D = docs
      .list<Drawing>('drawing')
      .map((x) => x.body)
      .filter((d) => d.symbol === a.symbol && canAlert(d)),
    d = D.find((x) => x.id === a.drawing),
    q = quoteOf(a.symbol).value,
    lv = d ? levelNow(d) : [],
    [err, setErr] = useState(''),
    mode = a.kind === 'condition' && a.ind ? 'ind' : a.kind,
    dg = digitsOf(a.symbol, a.price ?? q?.price ?? 1);
  const save = () => {
    if (a.kind === 'price' && !(a.price! > 0)) return setErr('가격을 넣어 주세요');
    if (a.kind === 'drawing' && !d) return setErr('알릴 그림을 골라 주세요');
    if (mode === 'condition' && !a.expr?.trim()) return setErr('조건을 적어 주세요');
    saveAlert({ ...a, list: a.kind === 'condition' ? a.list : undefined, active: true });
    toast(
      `${a.kind === 'condition' && a.list ? (watchlists.value.find((l) => l.id === a.list)?.body.name ?? '목록') : codeName(a.symbol)} 알림을 ${old ? '고쳤습니다' : '켰습니다'}`,
      'good',
    );
    shut();
  };
  return (
    <Dialog
      title={
        <>
          {old ? '알림 고치기' : '알림 만들기'}
          <small>
            {a.kind === 'condition' && a.list
              ? watchlists.value.find((l) => l.id === a.list)?.body.name
              : nameOf(a.symbol) + (q ? ` ${formatPrice(q.price, digitsOf(a.symbol, q.price))}` : '')}
          </small>
        </>
      }
      onClose={shut}
      foot={
        <>
          {err && <span class="bad">{err}</span>}
          <span class="gap" />
          <Btn kind="line" onClick={shut}>
            취소
          </Btn>
          <Btn kind="fill" onClick={save}>
            {old ? '저장' : '알림 켜기'}
          </Btn>
        </>
      }
    >
      <Seg
        label="무엇을 볼까"
        v={mode}
        set={(m) => {
          const kind = m === 'ind' ? 'condition' : m;
          setErr('');
          set({
            kind,
            ind:
              m === 'ind'
                ? firstCond(active.value?.c.uses.find((u) => canWatch(u.id)) ?? { id: 'rsi', inputs: {} })
                : undefined,
            ...(kind === 'drawing' && !a.drawing && D[0] ? { drawing: D[0].id } : {}),
            repeat: kind === 'condition' ? 'bar' : a.repeat,
          });
        }}
        items={[
          ['price', '가격'],
          ['drawing', '그림'],
          ['ind', '지표'],
          ['condition', '조건식'],
        ]}
      />
      {a.ind && (
        <p class="lead sum">
          {intervalLabel(a.interval)}봉이 마감할 때 {condText(a.ind, a.op, a.interval)} 알립니다.
        </p>
      )}
      {a.kind === 'price' && (
        <Row label="가격">
          <Num
            v={a.price ?? q?.price ?? 0}
            w={130}
            step={10 ** -dg}
            min={0}
            label="가격"
            set={(price) => set({ price })}
          />
          {q && a.price ? <span class="n mute">지금보다 {((a.price / q.price - 1) * 100).toFixed(2)}%</span> : null}
        </Row>
      )}
      {a.kind === 'drawing' && (
        <>
          {!D.length ? (
            <p class="warn">이 종목에 알림을 걸 수 있는 선이 없습니다.</p>
          ) : (
            <Row label="그림">
              <Select
                label="그림"
                v={a.drawing ?? ''}
                set={(drawing) => set({ drawing, level: undefined })}
                items={D.map((x) => [
                  x.id,
                  x.name || `${toolOf(x.type).name}${x.text ? ` (${x.text.slice(0, 12)})` : ''}`,
                ])}
              />
            </Row>
          )}
          {d?.levels && (
            <Row label="레벨" help="선이 움직이면 알림도 따라갑니다">
              <Select
                label="레벨"
                v={a.level == null ? '' : String(a.level)}
                set={(x) => set({ level: x === '' ? undefined : +x })}
                items={[
                  ['', '보이는 모든 레벨'],
                  ...lv.map(
                    (l) => [String(l.level), `${l.level}  (지금 ${formatPrice(l.price, dg)})`] as [string, string],
                  ),
                ]}
              />
            </Row>
          )}
          {d && !d.levels && lv[0] && (
            <p class="mute n">
              지금 봉에서 이 선은 {formatPrice(lv[0].price, dg)}입니다. 선이 기울어 있으면 시간에 따라 값이 바뀌고
              알림도 따라갑니다.
            </p>
          )}
          <Row
            label="봉 간격"
            help="주봉에 그린 선이면 주봉으로 두세요. 봉 번호로 선을 잇기 때문에 간격이 다르면 값도 조금 다릅니다."
          >
            <Select label="봉 간격" v={a.interval} set={(interval) => set({ interval })} items={IVS} />
          </Row>
        </>
      )}
      {a.kind === 'condition' && (
        <>
          <Row
            label="어느 종목"
            help={
              a.list
                ? '목록에 종목을 넣거나 빼면 알림도 따라갑니다. 여러 종목이 한꺼번에 맞으면 하나로 묶어 알립니다'
                : undefined
            }
          >
            <Select
              label="어느 종목"
              v={a.list ?? ''}
              set={(x) => set({ list: x || undefined, ...(x && +a.interval < 15 ? { interval: '15' } : {}) })}
              items={[
                ['', `${codeName(a.symbol)}만`],
                ...watchlists.value.map(
                  (l) =>
                    [l.id, `${l.body.name} 전체 (${l.body.items.filter((x) => x[0] !== '#').length}개)`] as [
                      string,
                      string,
                    ],
                ),
              ]}
            />
          </Row>
          {a.ind && <IndPick c={a.ind} set={(ind) => set({ ind })} />}
          {!a.ind && (
            <>
              <Row label="조건식">
                <Text
                  area={3}
                  mono
                  v={a.expr ?? ''}
                  ph="ta.crossover(ta.rsi(close, 14), 30)"
                  label="조건식"
                  set={(expr) => set({ expr })}
                />
              </Row>
              <div class="chips">
                {EXPR.map(([n, e]) => (
                  <Btn label={n} kind="line" onClick={() => set({ expr: e })} />
                ))}
              </div>
            </>
          )}
          <Row label="봉 간격" help="봉이 마감할 때 확인합니다">
            <Select
              label="봉 간격"
              v={a.interval}
              set={(interval) => set({ interval })}
              items={a.list ? IVS.filter(([i]) => !(+i < 15)) : IVS}
            />
          </Row>
        </>
      )}
      {mode !== 'condition' && (
        <Row label="언제">
          <Seg
            label="방향"
            v={a.op}
            set={(op) => set({ op })}
            items={[
              ['cross', a.ind ? '지나면' : '닿으면'],
              ['up', PHONE ? '위로' : a.ind ? '위로 올라가면' : '위로 넘으면'],
              ['down', PHONE ? '아래로' : '아래로 내려가면'],
            ]}
          />
        </Row>
      )}
      <Row label="몇 번">
        <Seg
          label="반복"
          v={a.repeat}
          set={(repeat) => set({ repeat })}
          items={[
            ['once', a.kind === 'condition' && a.list ? '종목마다 한 번' : '한 번만'],
            ['bar', '봉마다 한 번'],
          ]}
        />
      </Row>
      <Row label="메모">
        <Text v={a.name} ph="예: 채널 바닥에서 분할 매수" label="메모" set={(name) => set({ name })} />
      </Row>
      <Row label="휴대폰으로도 보내기" help="ntfy나 텔레그램을 연결해 두었을 때">
        <Switch label="휴대폰으로도 보내기" on={a.push !== false} set={(push) => set({ push })} />
      </Row>
    </Dialog>
  );
}
/** 어느 지표의 어느 선을 무엇과 견줄지 고른다 */
function IndPick({ c, set }: { c: IndCond; set: (c: IndCond) => void }) {
  const d = INDICATORS[c.id],
    mine = (active.value?.c.uses ?? []).filter((u) => canWatch(u.id)),
    now = mine.find(
      (u) => u.id === c.id && JSON.stringify(inputsOf(u)) === JSON.stringify(inputsOf({ ...u, inputs: c.inputs })),
    ),
    L = linesOf(c.id),
    main = d.pane === 'main';
  return (
    <>
      <Row label="지표">
        <Select
          label="지표"
          v={now ? `u:${now.uid}` : c.id}
          items={[
            ...mine.map((u) => [`u:${u.uid}`, `${useLabel(u)} (차트에 있음)`] as [string, string]),
            ...Object.entries(INDICATORS)
              .filter(([k]) => canWatch(k))
              .map(([k, x]) => [k, x.name] as [string, string]),
          ]}
          set={(x) => set(firstCond(mine.find((u) => `u:${u.uid}` === x) ?? { id: x, inputs: {} }))}
        />
      </Row>
      {!now && (
        <Inputs
          d={d}
          v={inputsOf({ uid: '', ...c })}
          set={(id, x) => set({ ...c, inputs: { ...c.inputs, [id]: x } })}
        />
      )}
      {L.length > 1 && (
        <Row label="선">
          <Select
            label="선"
            v={c.plot}
            items={L.map((p) => [p.id, p.name] as [string, string])}
            set={(plot) => set({ ...c, plot, to: c.to === plot ? (main ? 'close' : 0) : c.to })}
          />
        </Row>
      )}
      <Row label="견줄 것">
        <Select
          label="견줄 것"
          v={typeof c.to === 'number' ? '#' : c.to}
          items={[
            ...(main ? [['close', '종가'] as [string, string]] : []),
            ['#', '정한 값'],
            ...L.filter((p) => p.id !== c.plot).map((p) => [p.id, p.name] as [string, string]),
          ]}
          set={(x) => set({ ...c, to: x === '#' ? (d.hlines?.at(-1) ?? 0) : x })}
        />
        {typeof c.to === 'number' && <Num label="정한 값" v={c.to} step={1} set={(to) => set({ ...c, to })} />}
      </Row>
    </>
  );
}
const IVS = ['1', '5', '15', '30', '60', '240', '1D', '1W', '2W', '4W', '1M'].map(
  (i) => [i, intervalLabel(i) + '봉'] as [string, string],
);
export const EXPR: [string, string][] = [
  ['RSI 30 위로', 'ta.crossover(ta.rsi(close, 14), 30)'],
  ['골든크로스', 'ta.crossover(ta.sma(close, 50), ta.sma(close, 200))'],
  ['5% 넘게 오름', 'close > close[1] * 1.05'],
  ['5% 넘게 내림', 'close < close[1] * 0.95'],
  ['20일선 돌파', 'ta.crossover(close, ta.sma(close, 20))'],
  ['거래량 3배', 'volume > 3 * ta.sma(volume, 20)'],
  ['52주 신고가', 'high >= ta.highest(high, 252)'],
  ['볼린저 하단', 'close < ta.sma(close, 20) - 2 * ta.stdev(close, 20)'],
];

// ── 가져오기 ──
function ImportBox() {
  const [e, setE] = useState(''),
    box = useRef<HTMLDivElement>(null);
  const read = async () => {
    try {
      for (const it of await navigator.clipboard.read())
        if (it.types.includes('text/html')) {
          const h = await (await it.getType('text/html')).text();
          if (onImport(h)) {
            if (dialog.peek()?.k === 'import') shut();
            return;
          }
        }
      setE(
        kb(
          '클립보드에 TradingView 그림이 없습니다. TradingView에서 그림을 고르고 Ctrl+C로 복사한 뒤 다시 눌러 주세요.',
        ),
      );
    } catch {
      setE('브라우저가 클립보드 읽기를 막았습니다. 아래 칸을 누르고 직접 붙여넣어 주세요.');
    }
  };
  return (
    <Dialog title="TradingView 그림 가져오기" onClose={shut}>
      <ol class="steps">
        <li>{kb('TradingView 차트에서 옮길 그림을 고릅니다. Ctrl을 누른 채 여러 개를 고를 수 있습니다.')}</li>
        <li>{kb('Ctrl+C로 복사합니다.')}</li>
        <li>{kb('Fibo에서 Ctrl+V를 누릅니다. 어느 종목을 보고 있든 그림은 원래 종목으로 들어갑니다.')}</li>
      </ol>
      <Btn kind="fill" icon="paste" label="클립보드에서 가져오기" onClick={() => void read()} />
      {e && <p class="warn">{e}</p>}
      <div
        class="paste"
        ref={box}
        contentEditable
        role="textbox"
        aria-label="여기에 붙여넣기"
        onPaste={(ev) => {
          ev.preventDefault();
          ev.stopPropagation();
          const h = ev.clipboardData?.getData('text/html') ?? '';
          if (!onImport(h))
            setE('붙여넣은 내용에 TradingView 그림이 없습니다. 글자가 아니라 차트 위의 그림을 복사해야 합니다.');
          else if (dialog.peek()?.k === 'import') shut();
        }}
        onInput={(ev) => (ev.currentTarget.textContent = '')}
        data-ph="또는 여기를 누르고 붙여넣기"
      />
      <p class="mute">
        같은 그림을 다시 가져오면 하나만 남기고, 바뀐 곳이 있으면 새 모습으로 고칩니다. 피보나치 채널과 추세선은 실제
        자료로 값까지 확인했습니다. 다른 그림은 가져온 뒤 위치를 살펴보라고 알려 드립니다.
      </p>
    </Dialog>
  );
}
function Imported({ r }: { r: ImportReport }) {
  const L = r.ids.flatMap((i) => docs.get<Drawing>('drawing', i) ?? []),
    wait = L.filter((d) => d.wait),
    note = L.filter((d) => !d.wait && placeText(d));
  return (
    <Dialog
      title="가져온 결과"
      onClose={shut}
      foot={
        <Btn kind="fill" onClick={shut}>
          확인
        </Btn>
      }
    >
      <dl class="sum">
        <dt>새로 넣음</dt>
        <dd class="n">{r.add}</dd>
        {r.update > 0 && (
          <>
            <dt>바뀐 모습으로 고침</dt>
            <dd class="n">{r.update}</dd>
          </>
        )}
        {r.same > 0 && (
          <>
            <dt>이미 있어 그대로 둠</dt>
            <dd class="n">{r.same}</dd>
          </>
        )}
        {wait.length > 0 && (
          <>
            <dt>보관했지만 아직 그리지 않음</dt>
            <dd class="n warn">{wait.length}</dd>
          </>
        )}
        {r.bad.length > 0 && (
          <>
            <dt>가져오지 못함</dt>
            <dd class="n warn">{r.bad.length}</dd>
          </>
        )}
      </dl>
      {wait.length > 0 && (
        <>
          <div class="mh">과거 봉이 모자란 그림</div>
          {wait.map((d) => (
            <Waiting key={d.id} d={d} />
          ))}
        </>
      )}
      {note.length > 0 && (
        <>
          <div class="mh">한번 살펴볼 그림</div>
          {note.map((d) => (
            <div class="told" key={d.id}>
              <Icon n={toolOf(d.type).icon} />
              <div>
                <b>{titleOf(d)}</b>
                <p>{placeText(d)}</p>
              </div>
            </div>
          ))}
        </>
      )}
      {r.bad.length > 0 && (
        <>
          <div class="mh">가져오지 못한 까닭</div>
          {r.bad.map((b) => (
            <Row label={b.type || '알 수 없는 종류'}>
              <span class="mute">{b.why}</span>
            </Row>
          ))}
          <p class="mute">복사한 원본은 보관했습니다. 나중에 지원하게 되면 다시 복사하지 않고 꺼낼 수 있습니다.</p>
        </>
      )}
      {r.unverified.length > 0 && (
        <p class="warn">
          {r.unverified.join(', ')}은(는) 실제 TradingView 자료로 확인하지 못한 종류입니다. 위치와 모양이 원본과 같은지
          한 번 봐 주세요.
        </p>
      )}
      <div class="mh">종목</div>
      {r.symbols.map((s) => {
        const was = r.scale[s],
          cur = chartPref(s).scale === 'log' ? 'log' : 'lin';
        return (
          <Row
            key={s}
            label={`${codeName(s)} ${nameOf(s)}`}
            help={
              was
                ? `복사할 때 ${was === 'log' ? '로그' : '선형'} 눈금, 지금 차트는 ${cur === 'log' ? '로그' : '선형'} 눈금`
                : `지금 차트는 ${cur === 'log' ? '로그' : '선형'} 눈금`
            }
          >
            {was && was !== cur && (
              <Btn
                kind="line"
                label={`${was === 'log' ? '로그' : '선형'}로 바꾸기`}
                onClick={() => setChartPref(s, { scale: was })}
              />
            )}
            {active.value?.c.symbol !== s && (
              <Btn
                kind="line"
                label="차트 열기"
                onClick={() => {
                  openSymbol(s);
                  shut();
                }}
              />
            )}
          </Row>
        );
      })}
    </Dialog>
  );
}
function WaitingBox({ symbol }: { symbol: string }) {
  const L = docs.drawingsOf(symbol).filter((d) => d.wait);
  if (!L.length) queueMicrotask(shut);
  return (
    <Dialog
      title="아직 그리지 않은 그림"
      onClose={shut}
      foot={
        <>
          {L.filter(canCount).length > 1 && (
            <Btn kind="line" onClick={() => placeByCalendar(L)}>
              모두 거래 달력으로 세어 그리기
            </Btn>
          )}
          <Btn kind="fill" onClick={shut}>
            확인
          </Btn>
        </>
      }
    >
      <p class="lead">
        이 그림들은 과거 봉을 세어야 자리가 정해집니다. 셀 봉이 모자라 틀린 자리에 그리지 않고 원본을 보관해 두었습니다.
      </p>
      {L.map((d) => (
        <Waiting key={d.id} d={d} />
      ))}
    </Dialog>
  );
}
/** 보관만 하고 아직 그리지 않은 그림. 무엇이 모자란지와 할 수 있는 일을 함께 보여 준다 */
export function Waiting({ d }: { d: Drawing }) {
  const [busy, setBusy] = useState(false),
    w = d.wait!;
  return (
    <div class="told">
      <Icon n={toolOf(d.type).icon} />
      <div>
        <b>{titleOf(d)}</b>
        <p>{waitText(d)}</p>
        {w.k !== 'check' && (
          <span class="chips">
            {w.k !== 'interval' && (
              <Btn kind="line" label="거래 달력으로 세어 그리기" onClick={() => placeByCalendar([d])} />
            )}
            <Btn
              kind="line"
              label={busy ? '세는 중' : '다시 세기'}
              disabled={busy}
              onClick={() => {
                setBusy(true);
                void retryPlace(d).finally(() => setBusy(false));
              }}
            />
          </span>
        )}
      </div>
    </div>
  );
}

/** 지수·환율·원자재처럼 함께 보는 종목을 한 번에 관심종목으로 */
function Bundles() {
  const add = (b: (typeof BUNDLES)[number], fresh: boolean) => {
    const L = curList.peek();
    if (fresh) {
      const id = `w_${Date.now().toString(36)}`;
      change('종목 묶음 넣기', [
        ...(docs.list('watchlist').length ? [] : [{ kind: 'watchlist' as const, id: 'main', body: L.body }]),
        {
          kind: 'watchlist',
          id,
          body: {
            name: b.name,
            items: b.items,
            order: Math.max(0, ...watchlists.peek().map((x) => x.body.order ?? 0)) + 1,
          },
        },
      ]);
      setLayout({ list: id, panel: 'watch' });
    } else {
      // 이미 있는 종목은 빼고, 비게 된 구역 이름도 넣지 않는다
      const have = new Set(L.body.items),
        rest = b.items.filter((x) => x[0] === '#' || !have.has(x)),
        items = rest.filter((x, i) => x[0] !== '#' || (rest[i + 1] && rest[i + 1][0] !== '#'));
      if (!items.length) return void toast('이 묶음의 종목이 이미 모두 들어 있습니다');
      saveList(L.id, { items: [...L.body.items, ...items] }, '종목 묶음 넣기');
      setLayout({ panel: 'watch' });
    }
    toast(`"${b.name}" 묶음을 넣었습니다`, 'good', { label: '되돌리기', run: undo });
    shut();
  };
  return (
    <Dialog title="종목 묶음" onClose={shut} class="bundles">
      {BUNDLES.map((b) => (
        <div class="told" key={b.name}>
          <div>
            <b>{b.name}</b>
            <p>
              {b.about}. {b.items.filter((x) => x[0] !== '#').length}종목
            </p>
          </div>
          <span class="put">
            <Btn kind="line" onClick={() => add(b, false)}>
              지금 목록에 넣기
            </Btn>
            <Btn kind="line" onClick={() => add(b, true)}>
              새 목록으로
            </Btn>
          </span>
        </div>
      ))}
    </Dialog>
  );
}
function EventBox() {
  const [t, setT] = useState(''),
    [d, setD] = useState(new Date().toISOString().slice(0, 10)),
    save = () => {
      if (!t.trim()) return;
      docs.put('event', `e_${Date.now().toString(36)}`, { title: t.trim(), at: Date.parse(d) / 1000 });
      shut();
    };
  return (
    <Dialog
      title="내 일정"
      onClose={shut}
      class="small"
      foot={
        <>
          <Btn kind="line" onClick={shut}>
            취소
          </Btn>
          <Btn kind="fill" onClick={save}>
            적기
          </Btn>
        </>
      }
    >
      <Row label="날짜">
        <input type="date" class="input" value={d} aria-label="날짜" onInput={(e) => setD(e.currentTarget.value)} />
      </Row>
      <Row label="내용">
        <Text v={t} set={setT} auto label="내용" ph="예: AAPL 실적 발표" onEnter={save} />
      </Row>
    </Dialog>
  );
}

const KEYS: [string, [string, string][]][] = [
  [
    '움직이기',
    [
      ['글자 입력', '종목 찾기'],
      ['숫자 입력', '봉 간격 바꾸기 (5, 60, 1D, W)'],
      ['Space, Shift+Space', '관심종목 다음, 이전'],
      ['← →', '차트 옮기기'],
      ['↑ ↓', '넓히기, 좁히기'],
      ['Alt+R', '처음 위치로'],
      ['Alt+G', '날짜로 이동'],
      ['두 번 누르기', '가격축은 자동 맞춤, 빈 곳은 칸 크게'],
    ],
  ],
  [
    '그리기',
    [
      ['Alt+T', '추세선'],
      ['Alt+N', '피보나치 채널'],
      ['Alt+F', '피보나치 되돌림'],
      ['Alt+H, Alt+J, Alt+V, Alt+C', '수평선, 반직선, 수직선, 십자선'],
      ['Alt+Shift+R', '사각형'],
      ['Shift', '수평, 수직, 45도로 고정'],
      ['Ctrl', '자석을 잠시 켜거나 끄기'],
      ['Ctrl+드래그', '그림 복제, 빈 곳에서는 상자로 여러 개 고르기'],
      ['Ctrl+누르기, Ctrl+A', '여러 그림 고르기'],
      ['Shift+누르기', '빈 곳에서 자로 재기'],
      ['Delete', '지우기'],
      ['Ctrl+C, Ctrl+V', '복사, 붙여넣기 (TradingView 그림도)'],
    ],
  ],
  [
    '그 밖',
    [
      ['Ctrl+Z, Ctrl+Y', '되돌리기, 다시 실행'],
      ['/', '지표'],
      ['Ctrl+K', '모든 명령'],
      ['Alt+A', '알림 만들기'],
      ['Alt+L, Alt+P, Alt+I', '로그, %, 뒤집기'],
      ['Ctrl+Alt+H', '그림 숨기기'],
      ['Alt+S', '차트 그림 저장'],
      ['Alt+W', '옆 패널 여닫기'],
      ['Alt+1 ~ Alt+4', '관심종목, 그림, 알림, 뉴스·일정'],
      ['Alt+5, Alt+6', '스크리너, 전략'],
      ['Alt+0', '차트만 보기'],
      ['Shift+→', '리플레이 한 봉 앞으로'],
      ['Tab', '여러 차트 사이 옮기기'],
      ['?', '이 표'],
    ],
  ],
];
const Help = () => (
  <Dialog title="단축키" onClose={shut} wide class="help">
    <div class="keys">
      {KEYS.map(([g, L]) => (
        <section>
          <div class="mh">{g}</div>
          {L.map(([k, d]) => (
            <div class="kv">
              <span>
                {kb(k)
                  .split(', ')
                  .map((x, i) => (
                    <>
                      {i > 0 && ' '}
                      <kbd>{x}</kbd>
                    </>
                  ))}
              </span>
              <span>{d}</span>
            </div>
          ))}
        </section>
      ))}
    </div>
  </Dialog>
);
const Syntax = () => (
  <Dialog title="스크립트 문법" onClose={shut} wide class="help">
    <p class="lead">
      Pine Script 5와 6의 자주 쓰는 부분을 지원합니다. 지원하지 않는 것을 쓰면 줄 번호와 함께 알려 드립니다.
    </p>
    <div class="keys syn">
      {HELP.map(([g, L]) => (
        <section>
          <div class="mh">{g}</div>
          {L.map(([k, d]) => (
            <div class="kv">
              <code>{k}</code>
              <span>{d}</span>
            </div>
          ))}
        </section>
      ))}
    </div>
  </Dialog>
);
