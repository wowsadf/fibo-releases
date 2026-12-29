import { signal } from '@preact/signals';
import { useRef } from 'preact/hooks';
import { toolOf, type Drawing } from '../../shared/drawing.ts';
import {
  PHONE,
  cloneDrawing,
  dialog,
  editDrawing,
  editMany,
  removeDrawing,
  removeMany,
  selDrawing,
  selMany,
  setSetting,
  settings,
  toast,
  type Cell,
} from '../state/app.ts';
import * as docs from '../state/docs.ts';
import { Btn, ColorPick, Drop, DropMenu, Seg, cx, type Item } from './kit.tsx';

const pos = signal<{ x: number; y: number } | null>(null);
const SHUT = ['fibRetr', 'fibExt', 'fibChannel'];
export const canAlert = (d: Drawing) =>
  ![
    'text',
    'note',
    'priceLabel',
    'arrowUp',
    'arrowDown',
    'brush',
    'marker',
    'vline',
    'ellipse',
    'circle',
    'triangle',
    'rotRect',
    'priceRange',
    'dateRange',
    'measure',
    'vprofile',
    'fibTime',
    'fibCircles',
    'xabcd',
    'abcd',
    'hs',
    'elliott5',
    'elliott3',
    'path',
  ].includes(d.type);
export const drawingMenu = (d: Drawing): (Item | false)[] => {
  const all = docs
      .list<Drawing>('drawing')
      .filter((x) => x.body.symbol === d.symbol)
      .map((x) => x.body.z),
    up = Math.max(0, ...all) + 1,
    low = Math.min(0, ...all) - 1;
  return [
    { label: '설정', icon: 'gear', run: () => (dialog.value = { k: 'drawing', id: d.id }) },
    canAlert(d) && {
      label: '이 선에 알림',
      icon: 'bell',
      run: () => (dialog.value = { k: 'alert', a: { kind: 'drawing', drawing: d.id, symbol: d.symbol } }),
    },
    { label: '복제', icon: 'copy', key: 'Ctrl+드래그', run: () => cloneDrawing(d.id) },
    { line: true },
    {
      label: d.locked ? '잠금 풀기' : '잠그기',
      icon: d.locked ? 'unlock' : 'lock',
      run: () => editDrawing(d.id, { locked: !d.locked }, d.locked ? '잠금 해제' : '그림 잠금'),
    },
    {
      label: '숨기기',
      icon: 'eyeOff',
      run: () => {
        editDrawing(d.id, { visible: false }, '그림 숨김');
        toast('숨겼습니다. 그림 목록에서 다시 보이게 할 수 있습니다.');
      },
    },
    { label: '맨 앞으로', icon: 'up', run: () => editDrawing(d.id, { z: up }, '그림 순서') },
    { label: '맨 뒤로', icon: 'down', run: () => editDrawing(d.id, { z: low }, '그림 순서') },
    { label: '예전 모습 보기', icon: 'history', run: () => (dialog.value = { k: 'history', id: d.id }) },
    { line: true },
    { label: '모양 저장과 불러오기', icon: 'star', run: () => (dialog.value = { k: 'styles', id: d.id }) },
    {
      label: '이 모양을 기본값으로',
      run: () => {
        const { target: _, stop: __, ...style } = d.style;
        setSetting({ styles: { ...settings.peek().styles, [d.type]: { style, levels: d.levels } } });
        toast(`앞으로 그리는 ${toolOf(d.type).name}에 이 모양을 씁니다`, 'good');
      },
    },
    { label: '지우기', icon: 'trash', key: 'Delete', danger: true, run: () => removeDrawing(d.id) },
  ];
};

/** 선택한 그림의 도구막대. 자주 바꾸는 것만 두고 나머지는 설정 창에 둔다. 끌어서 옮길 수 있다. */
export function DrawBar({ cell }: { cell: Cell }) {
  if (selMany.value.length > 1) return <ManyBar />;
  const d = selDrawing.value,
    ref = useRef<HTMLDivElement>(null),
    g = useRef<{ x: number; y: number; ox: number; oy: number } | null>(null);
  if (!d || d.symbol !== cell.c.symbol) return null;
  const t = toolOf(d.type),
    o = t.opts ?? [],
    st = (p: Partial<Drawing['style']>, l = '그림 모양 변경') =>
      editDrawing(d.id, (x) => ({ ...x, style: { ...x.style, ...p } }), l, false),
    p = pos.value;
  return (
    <div
      class={cx('drawbar', PHONE && 'onphone', !p && !PHONE && 'mid')}
      ref={ref}
      role="toolbar"
      aria-label={`${t.name} 편집`}
      style={p && !PHONE ? { left: `${p.x}px`, top: `${p.y}px` } : undefined}
    >
      {!PHONE && (
        <span
          class="grip"
          onPointerDown={(e) => {
            const r = ref.current!.getBoundingClientRect(),
              b = ref.current!.parentElement!.getBoundingClientRect();
            g.current = { x: e.clientX, y: e.clientY, ox: r.left - b.left, oy: r.top - b.top };
            (e.currentTarget as Element).setPointerCapture(e.pointerId);
          }}
          onPointerMove={(e) => {
            const q = g.current,
              b = ref.current!.parentElement!.getBoundingClientRect();
            if (q)
              pos.value = {
                x: Math.max(0, Math.min(b.width - 120, q.ox + e.clientX - q.x)),
                y: Math.max(0, Math.min(b.height - 40, q.oy + e.clientY - q.y)),
              };
          }}
          onPointerUp={() => (g.current = null)}
        />
      )}
      {!PHONE && <span class="kind">{d.name || t.name}</span>}
      {d.levels ? (
        <Btn label="레벨" tip="레벨 숫자와 색" onClick={() => (dialog.value = { k: 'drawing', id: d.id })} />
      ) : (
        <ColorPick v={d.style.color} label="선 색" set={(color) => st({ color })} />
      )}
      {d.levels && (
        <ColorPick
          v={d.levels.find((l) => l.on)?.color ?? d.style.color}
          label="모든 레벨 색"
          set={(color) =>
            editDrawing(d.id, (x) => ({
              ...x,
              style: { ...x.style, color },
              levels: x.levels!.map((l) => ({ ...l, color })),
            }))
          }
        />
      )}
      {o.includes('fill') && !SHUT.includes(d.type) && (
        <ColorPick v={d.style.fill ?? 'transparent'} alpha label="채움 색" set={(fill) => st({ fill, fillOn: true })} />
      )}
      <Drop
        button={({ toggle, ref: r, open }) => (
          <button
            type="button"
            ref={r}
            class={cx('btn', 'wid', open && 'on')}
            aria-label="굵기와 선 모양"
            onClick={toggle}
          >
            <LineSample w={d.style.width} d={d.style.dash} />
          </button>
        )}
      >
        {() => (
          <div class="lines">
            <Seg
              v={String(d.style.width)}
              label="굵기"
              set={(w) => st({ width: +w })}
              items={['1', '2', '3', '4'].map((w) => [w, <LineSample w={+w} d={0} />, `${w}px`])}
            />
            <Seg
              v={String(d.style.dash)}
              label="선 모양"
              set={(x) => st({ dash: +x as 0 | 1 | 2 })}
              items={(['실선', '긴 점선', '짧은 점선'] as const).map((n, k) => [
                String(k),
                <LineSample w={1.5} d={k} />,
                n,
              ])}
            />
          </div>
        )}
      </Drop>
      {o.includes('text') && <Btn icon="text" tip="글 쓰기" onClick={() => (dialog.value = { k: 'text', id: d.id })} />}
      <Btn icon="gear" tip="설정" onClick={() => (dialog.value = { k: 'drawing', id: d.id })} />
      {canAlert(d) && (
        <Btn
          icon="bell"
          tip="이 선에 알림"
          onClick={() => (dialog.value = { k: 'alert', a: { kind: 'drawing', drawing: d.id, symbol: d.symbol } })}
        />
      )}
      {!PHONE && <Btn icon="copy" tip="복제" tipKey="Ctrl+드래그" onClick={() => cloneDrawing(d.id)} />}
      <Btn
        icon={d.locked ? 'lock' : 'unlock'}
        on={d.locked}
        tip={d.locked ? '잠금 풀기' : '잠그기'}
        onClick={() => editDrawing(d.id, { locked: !d.locked }, d.locked ? '잠금 해제' : '그림 잠금')}
      />
      <Btn icon="trash" tip="지우기" tipKey="Delete" onClick={() => removeDrawing(d.id)} />
      <DropMenu
        align="end"
        side={PHONE ? 'top' : 'bottom'}
        button={({ toggle, ref: r }: any) => (
          <button type="button" ref={r} class="btn ic" aria-label="더보기" onClick={toggle}>
            <More />
          </button>
        )}
        items={() => drawingMenu(d)}
      />
    </div>
  );
}
function ManyBar() {
  const ids = selMany.value,
    L = ids.map((i) => docs.get<Drawing>('drawing', i)).filter((d): d is Drawing => !!d),
    lk = L.every((d) => d.locked),
    st = (p: Partial<Drawing['style']>, color?: string) =>
      editMany(
        ids,
        (d) => ({
          ...d,
          style: { ...d.style, ...p },
          levels: color && d.levels ? d.levels.map((l) => ({ ...l, color })) : d.levels,
        }),
        `그림 ${ids.length}개 모양`,
      );
  return (
    <div class={cx('drawbar', PHONE ? 'onphone' : 'mid')} role="toolbar">
      <span class="kind">{ids.length}개 고름</span>
      <ColorPick v={L[0]?.style.color ?? '#2f74b5'} label="모두 이 색으로" set={(color) => st({ color }, color)} />
      <Drop
        button={({ toggle, ref }) => (
          <button type="button" ref={ref} class="btn wid" aria-label="굵기" onClick={toggle}>
            <LineSample w={L[0]?.style.width ?? 1} d={L[0]?.style.dash ?? 0} />
          </button>
        )}
      >
        {() => (
          <div class="lines">
            <Seg
              v={String(L[0]?.style.width)}
              label="굵기"
              set={(w) => st({ width: +w })}
              items={['1', '2', '3', '4'].map((w) => [w, <LineSample w={+w} d={0} />, `${w}px`])}
            />
          </div>
        )}
      </Drop>
      <Btn
        icon="eyeOff"
        tip="숨기기"
        onClick={() => editMany(ids, (d) => ({ ...d, visible: false }), `그림 ${ids.length}개 숨김`)}
      />
      <Btn
        icon={lk ? 'lock' : 'unlock'}
        tip={lk ? '모두 잠금 풀기' : '모두 잠그기'}
        onClick={() => editMany(ids, (d) => ({ ...d, locked: !lk }), '여러 그림 잠금')}
      />
      <Btn icon="trash" tip="모두 지우기" tipKey="Delete" onClick={() => removeMany(ids)} />
    </div>
  );
}
const More = () => (
  <svg width="20" height="20" viewBox="0 0 20 20" fill="currentColor" aria-hidden="true">
    <circle cx="5" cy="10" r="1.3" />
    <circle cx="10" cy="10" r="1.3" />
    <circle cx="15" cy="10" r="1.3" />
  </svg>
);
export const LineSample = ({ w, d }: { w: number; d: number }) => (
  <svg width="24" height="16" viewBox="0 0 24 16" aria-hidden="true">
    <path
      d="M2 8h20"
      stroke="currentColor"
      stroke-width={w}
      stroke-dasharray={d === 1 ? '5 3' : d === 2 ? '1.5 2.5' : undefined}
      fill="none"
    />
  </svg>
);
