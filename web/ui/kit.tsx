import { signal } from '@preact/signals';
import type { ComponentChildren, HTMLAttributes, RefObject } from 'preact';
import { createPortal } from 'preact/compat';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks';
import { kb } from '../keyname.ts';
import { PHONE } from '../state/app.ts';
import { Icon, type IconName } from './icons.tsx';

export const cx = (...a: (string | false | null | undefined)[]) => a.filter(Boolean).join(' ');
type BtnProps = {
  icon?: IconName;
  label?: string;
  on?: boolean;
  tip?: string;
  tipKey?: string;
  side?: 'right' | 'bottom' | 'top' | 'left';
  kind?: 'plain' | 'fill' | 'line' | 'danger';
  children?: ComponentChildren;
} & Omit<HTMLAttributes<HTMLButtonElement>, 'icon' | 'label'> & { disabled?: boolean; type?: string };
/** 단추. tip이 있으면 잠시 머물 때 이름과 단축키를 보여 준다. */
export function Btn({
  icon,
  label,
  on,
  tip,
  tipKey,
  side = 'bottom',
  kind = 'plain',
  children,
  class: c,
  ...p
}: BtnProps) {
  const t = useRef(0),
    show = (e: any) => {
      if (!tip || e.pointerType === 'touch') return;
      const r = e.currentTarget.getBoundingClientRect();
      clearTimeout(t.current);
      t.current = window.setTimeout(() => (hint.value = { r, text: tip, key: tipKey, side }), hint.value ? 0 : 420);
    },
    hide = () => {
      clearTimeout(t.current);
      t.current = 0;
      hint.value = null;
    };
  useEffect(() => hide, []);
  return (
    <button
      type="button"
      class={cx('btn', kind, icon && !label && !children && 'ic', on && 'on', c as string)}
      aria-label={label ? undefined : tip}
      aria-pressed={on}
      onPointerEnter={show}
      onPointerLeave={hide}
      {...(p as any)}
      onPointerDown={(e) => {
        hide();
        (p as any).onPointerDown?.(e);
      }}
    >
      {icon && <Icon n={icon} />}
      {label && <span>{label}</span>}
      {children}
    </button>
  );
}
const hint = signal<{ r: DOMRect; text: string; key?: string; side: string } | null>(null);
export function Hint() {
  const h = hint.value,
    ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const e = ref.current;
    if (!h || !e) return;
    const b = e.getBoundingClientRect(),
      x =
        h.side === 'right'
          ? h.r.right + 8
          : h.side === 'left'
            ? h.r.left - b.width - 8
            : h.r.left + h.r.width / 2 - b.width / 2,
      y =
        h.side === 'bottom'
          ? h.r.bottom + 6
          : h.side === 'top'
            ? h.r.top - b.height - 6
            : h.r.top + h.r.height / 2 - b.height / 2;
    e.style.left = `${Math.max(6, Math.min(innerWidth - b.width - 6, x))}px`;
    e.style.top = `${Math.max(6, Math.min(innerHeight - b.height - 6, y))}px`;
  }, [h]);
  return h ? (
    <div class="hint" ref={ref} role="tooltip">
      {h.text}
      {h.key && <kbd>{kb(h.key)}</kbd>}
    </div>
  ) : null;
}

/** 눌러서 여는 작은 창. 바깥을 누르거나 Esc로 닫힌다. */
export function Pop({
  anchor,
  onClose,
  children,
  class: c,
  align = 'start',
  side = 'bottom',
}: {
  anchor: RefObject<HTMLElement> | { x: number; y: number };
  onClose(): void;
  children: ComponentChildren;
  class?: string;
  align?: 'start' | 'end';
  side?: 'bottom' | 'right' | 'top';
}) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const e = ref.current!;
    const place = () => {
      const b = e.getBoundingClientRect();
      let x, y;
      if ('x' in anchor) {
        x = anchor.x + b.width > innerWidth - 6 ? anchor.x - b.width : anchor.x;
        y = anchor.y + b.height > innerHeight - 6 ? innerHeight - b.height - 6 : anchor.y;
      } else {
        const r = anchor.current?.getBoundingClientRect();
        if (!r) return;
        if (side === 'right') {
          x = r.right + 5;
          y = r.top;
        } else {
          x = align === 'end' ? r.right - b.width : r.left;
          y = side === 'top' ? r.top - b.height - 4 : r.bottom + 4;
        }
      }
      e.style.left = `${Math.max(6, Math.min(innerWidth - b.width - 6, x))}px`;
      e.style.top = `${Math.max(6, Math.min(innerHeight - b.height - 6, y))}px`;
      e.style.visibility = 'visible';
    };
    place();
    const ro = new ResizeObserver(place);
    ro.observe(e);
    return () => ro.disconnect();
  }, []);
  useEffect(() => {
    const down = (e: PointerEvent) => {
        const t = e.target as Node;
        if (
          ref.current?.contains(t) ||
          (!('x' in anchor) && anchor.current?.contains(t)) ||
          (t as Element).closest?.('.pop')
        )
          return;
        onClose();
      },
      key = (e: KeyboardEvent) => {
        if (e.key === 'Escape') {
          e.stopPropagation();
          onClose();
        }
      };
    const id = setTimeout(() => addEventListener('pointerdown', down, true));
    addEventListener('keydown', key, true);
    return () => {
      clearTimeout(id);
      removeEventListener('pointerdown', down, true);
      removeEventListener('keydown', key, true);
    };
  }, [onClose]);
  return createPortal(
    <div class={cx('pop', c)} ref={ref}>
      {children}
    </div>,
    document.getElementById('over')!,
  );
}
export function Drop({
  children,
  button,
  class: c,
  align,
  side,
  popClass,
}: {
  button: (o: { open: boolean; toggle(): void; ref: RefObject<any> }) => ComponentChildren;
  children: (close: () => void) => ComponentChildren;
  class?: string;
  popClass?: string;
  align?: 'start' | 'end';
  side?: 'bottom' | 'right' | 'top';
}) {
  const [open, set] = useState(false),
    ref = useRef<any>(null),
    close = useMemo(() => () => set(false), []);
  return (
    <span class={cx('drop', c)}>
      {button({ open, toggle: () => set((o) => !o), ref })}
      {open && (
        <Pop anchor={ref} onClose={close} align={align} side={side} class={popClass}>
          {children(close)}
        </Pop>
      )}
    </span>
  );
}

export interface Item {
  label?: ComponentChildren;
  icon?: IconName;
  key?: string;
  on?: boolean;
  run?: () => void;
  danger?: boolean;
  disabled?: boolean;
  line?: boolean;
  head?: string;
  end?: ComponentChildren;
  keep?: boolean;
}
export function Menu({ items, close }: { items: (Item | false | null | undefined)[]; close(): void }) {
  const ref = useRef<HTMLDivElement>(null),
    L = items.filter((x): x is Item => !!x),
    icons = L.some((x) => x.icon || x.on !== undefined);
  useEffect(() => {
    if (!PHONE)
      (
        (ref.current?.querySelector('[role^=menuitem].on') as HTMLElement) ??
        (ref.current?.querySelector('[role^=menuitem]') as HTMLElement)
      )?.focus({ preventScroll: true });
  }, []);
  const key = (e: KeyboardEvent) => {
    const B = [...ref.current!.querySelectorAll<HTMLElement>('[role^=menuitem]:not([disabled])')],
      i = B.indexOf(document.activeElement as HTMLElement);
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      e.stopPropagation();
      B[(i + (e.key === 'ArrowDown' ? 1 : -1) + B.length) % B.length]?.focus();
    }
  };
  return (
    <div class="menu" role="menu" ref={ref} onKeyDown={key}>
      {L.map((x, i) =>
        x.line ? (
          <hr key={i} />
        ) : x.head ? (
          <div class="mh" key={i}>
            {x.head}
          </div>
        ) : (
          <div class="mi-row" key={i}>
            <button
              type="button"
              role={x.on === undefined ? 'menuitem' : 'menuitemradio'}
              aria-checked={x.on}
              class={cx('mi', x.on && 'on', x.danger && 'danger')}
              disabled={x.disabled}
              onClick={() => {
                x.run?.();
                if (!x.keep) close();
              }}
            >
              {icons && <i>{x.icon ? <Icon n={x.icon} s={18} /> : x.on ? <Icon n="check" s={16} /> : null}</i>}
              <span>{x.label}</span>
              {x.key && <kbd>{kb(x.key)}</kbd>}
            </button>
            {x.end}
          </div>
        ),
      )}
    </div>
  );
}
export const DropMenu = ({
  items,
  ...p
}: {
  items: (Item | false | null | undefined)[] | (() => (Item | false | null | undefined)[]);
  button: any;
  align?: 'start' | 'end';
  side?: 'bottom' | 'right' | 'top';
  popClass?: string;
}) => <Drop {...p}>{(close) => <Menu items={typeof items === 'function' ? items() : items} close={close} />}</Drop>;

/** 창. 휴대폰에서는 아래에서 올라오는 판이 된다. */
export function Dialog({
  title,
  onClose,
  children,
  foot,
  wide,
  class: c,
  bare,
}: {
  title?: ComponentChildren;
  onClose(): void;
  children: ComponentChildren;
  foot?: ComponentChildren;
  wide?: boolean;
  class?: string;
  bare?: boolean;
}) {
  const ref = useRef<HTMLDivElement>(null),
    back = useRef<Element | null>(null),
    dy = useRef<number | null>(null);
  useEffect(() => {
    back.current = document.activeElement;
    const f = ref.current?.querySelector<HTMLElement>('[autofocus]');
    if (f && !PHONE) f.focus();
    else if (!ref.current?.contains(document.activeElement)) ref.current?.focus();
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !document.querySelector('.pop')) {
        e.stopPropagation();
        onClose();
      }
      if (e.key === 'Tab' && ref.current) {
        const B = [
          ...ref.current.querySelectorAll<HTMLElement>(
            'button:not([disabled]),input:not([disabled]),select,textarea,a[href],[tabindex="0"]',
          ),
        ].filter((x) => x.offsetParent);
        if (!B.length) return;
        const i = B.indexOf(document.activeElement as HTMLElement);
        if (e.shiftKey ? i <= 0 : i === B.length - 1) {
          e.preventDefault();
          B[e.shiftKey ? B.length - 1 : 0].focus();
        }
      }
    };
    addEventListener('keydown', key);
    return () => {
      removeEventListener('keydown', key);
      (back.current as HTMLElement)?.focus?.({ preventScroll: true });
    };
  }, []);
  const swipe = PHONE
    ? {
        onPointerDown: (e: PointerEvent) => {
          if ((e.target as Element).closest('button')) return;
          dy.current = e.clientY;
          (e.currentTarget as Element).setPointerCapture(e.pointerId);
        },
        onPointerMove: (e: PointerEvent) => {
          if (dy.current !== null)
            ref.current!.style.transform = `translateY(${Math.max(0, e.clientY - dy.current)}px)`;
        },
        onPointerUp: (e: PointerEvent) => {
          if (dy.current === null) return;
          const d = e.clientY - dy.current;
          dy.current = null;
          if (d > 90) onClose();
          else ref.current!.style.transform = '';
        },
      }
    : {};
  return createPortal(
    <div
      class="veil"
      onPointerDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        class={cx('dialog', wide && 'wide', c)}
        role="dialog"
        aria-modal="true"
        aria-label={typeof title === 'string' ? title : undefined}
        tabIndex={-1}
        ref={ref}
      >
        {!bare && (
          <header {...(swipe as any)}>
            <h2>{title}</h2>
            <Btn icon="close" tip="닫기" onClick={onClose} />
          </header>
        )}
        <div class="body">{children}</div>
        {foot && <footer>{foot}</footer>}
      </div>
    </div>,
    document.getElementById('over')!,
  );
}

export const Row = ({
  label,
  children,
  help,
  class: c,
}: {
  label: ComponentChildren;
  children?: ComponentChildren;
  help?: ComponentChildren;
  class?: string;
}) => (
  <div class={cx('row', c)}>
    <div class="rl">
      {label}
      {help && <small>{help}</small>}
    </div>
    <div class="rc">{children}</div>
  </div>
);
export const Switch = ({ on, set, label }: { on: boolean; set(v: boolean): void; label?: string }) => (
  <button
    type="button"
    role="switch"
    aria-checked={on}
    aria-label={label}
    class={cx('switch', on && 'on')}
    onClick={() => set(!on)}
  >
    <i />
  </button>
);
export const Seg = <T extends string>({
  v,
  set,
  items,
  label,
}: {
  v: T;
  set(v: T): void;
  items: [T, ComponentChildren, string?][];
  label?: string;
}) => (
  <div class="seg" role="radiogroup" aria-label={label}>
    {items.map(([k, t, tip]) => (
      <button
        type="button"
        role="radio"
        aria-checked={k === v}
        class={cx(k === v && 'on')}
        title={tip}
        onClick={() => set(k)}
      >
        {t}
      </button>
    ))}
  </div>
);
/** 숫자 칸. 글자를 다 치고 Enter나 칸을 벗어날 때 반영한다. 위아래 화살표로 조금씩 바꾼다. */
export function Num({
  v,
  set,
  step = 1,
  min = -Infinity,
  max = Infinity,
  w = 84,
  label,
  unit,
  int,
}: {
  v: number;
  set(v: number): void;
  step?: number;
  min?: number;
  max?: number;
  w?: number;
  label?: string;
  unit?: string;
  int?: boolean;
}) {
  const [t, st] = useState<string | null>(null),
    fix = (x: number) => {
      const n = Math.min(max, Math.max(min, int ? Math.round(x) : +x.toFixed(10)));
      return n;
    },
    done = () => {
      if (t === null) return;
      const n = Number(t.replace(/,/g, ''));
      if (t.trim() !== '' && Number.isFinite(n) && fix(n) !== v) set(fix(n));
      st(null);
    };
  return (
    <span class="num" style={{ width: `${w}px` }}>
      <input
        inputMode="decimal"
        aria-label={label}
        value={t ?? String(v)}
        onFocus={(e) => (e.currentTarget as HTMLInputElement).select()}
        onInput={(e) => st((e.currentTarget as HTMLInputElement).value)}
        onBlur={done}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            done();
            (e.currentTarget as HTMLElement).blur();
          }
          if (e.key === 'Escape' && t !== null) {
            e.stopPropagation();
            st(null);
          }
          if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
            e.preventDefault();
            set(
              fix(
                (t !== null && Number.isFinite(+t) ? +t : v) +
                  (e.key === 'ArrowUp' ? 1 : -1) * step * (e.shiftKey ? 10 : 1),
              ),
            );
            st(null);
          }
        }}
      />
      {unit && <em>{unit}</em>}
    </span>
  );
}
export const Text = ({
  v,
  set,
  ph,
  label,
  auto,
  area,
  mono,
  onEnter,
}: {
  v: string;
  set(v: string): void;
  ph?: string;
  label?: string;
  auto?: boolean;
  area?: number;
  mono?: boolean;
  onEnter?: () => void;
}) =>
  area ? (
    <textarea
      class={cx('input', mono && 'code')}
      rows={area}
      aria-label={label}
      placeholder={ph}
      value={v}
      autofocus={auto}
      spellcheck={false}
      onInput={(e) => set(e.currentTarget.value)}
    />
  ) : (
    <input
      class="input"
      aria-label={label}
      placeholder={ph}
      value={v}
      autofocus={auto}
      spellcheck={false}
      onInput={(e) => set(e.currentTarget.value)}
      onKeyDown={(e) => {
        if (e.key === 'Enter' && !e.isComposing) onEnter?.();
      }}
    />
  );
export const Select = ({
  v,
  set,
  items,
  label,
}: {
  v: string;
  set(v: string): void;
  items: [string, string][];
  label?: string;
}) => (
  <span class="select">
    <select aria-label={label} value={v} onChange={(e) => set(e.currentTarget.value)}>
      {items.map(([k, t]) => (
        <option value={k}>{t}</option>
      ))}
    </select>
    <Icon n="down" s={16} />
  </span>
);

export const INKS = [
  '#18262b',
  '#7d8b8f',
  '#c8503f',
  '#c2562d',
  '#c98a1b',
  '#8a9a1f',
  '#2f8f5b',
  '#1f8a8a',
  '#2f74b5',
  '#4a53a8',
  '#9a4f8f',
  '#ffffff',
];
const toHex = (c: string) => {
  const m = /rgba?\((\d+), ?(\d+), ?(\d+)(?:, ?([\d.]+))?\)/.exec(c);
  if (m)
    return {
      hex: '#' + [m[1], m[2], m[3]].map((x) => (+x).toString(16).padStart(2, '0')).join(''),
      a: m[4] === undefined ? 1 : +m[4],
    };
  if (/^#[0-9a-f]{8}$/i.test(c)) return { hex: c.slice(0, 7), a: parseInt(c.slice(7), 16) / 255 };
  return { hex: /^#[0-9a-f]{6}$/i.test(c) ? c : '#2f74b5', a: 1 };
};
export const withAlpha = (hex: string, a: number) =>
  a >= 1
    ? hex
    : `rgba(${parseInt(hex.slice(1, 3), 16)}, ${parseInt(hex.slice(3, 5), 16)}, ${parseInt(hex.slice(5, 7), 16)}, ${+a.toFixed(2)})`;
export function ColorPick({
  v,
  set,
  alpha,
  label = '색',
}: {
  v: string;
  set(v: string): void;
  alpha?: boolean;
  label?: string;
}) {
  const { hex, a } = toHex(v);
  return (
    <Drop
      button={({ toggle, ref }) => (
        <button type="button" ref={ref} class="swatch" aria-label={label} title={label} onClick={toggle}>
          <i style={{ background: v }} />
        </button>
      )}
    >
      {(close) => (
        <div class="colors">
          <div class="inks">
            {INKS.map((c) => (
              <button
                type="button"
                class={cx('ink', c.toLowerCase() === hex.toLowerCase() && 'on')}
                style={{ background: c }}
                aria-label={c}
                onClick={() => {
                  set(withAlpha(c, a));
                  if (!alpha) close();
                }}
              />
            ))}
          </div>
          <label class="hex">
            <input
              type="color"
              value={hex}
              aria-label="다른 색 고르기"
              onInput={(e) => set(withAlpha((e.currentTarget as HTMLInputElement).value, a))}
            />
            <span>다른 색</span>
            <b>{hex}</b>
          </label>
          {alpha && (
            <label class="alpha">
              <span>진하기</span>
              <input
                type="range"
                min="0.03"
                max="1"
                step="0.01"
                value={a}
                onInput={(e) => set(withAlpha(hex, +(e.currentTarget as HTMLInputElement).value))}
              />
              <b>{Math.round(a * 100)}%</b>
            </label>
          )}
        </div>
      )}
    </Drop>
  );
}

export const Empty = ({ icon, title, children }: { icon?: IconName; title: string; children?: ComponentChildren }) => (
  <div class="empty">
    {icon && <Icon n={icon} s={28} />}
    <b>{title}</b>
    {children && <div>{children}</div>}
  </div>
);
/** 확인 질문. 되돌릴 수 없는 일에만 쓴다. */
export const asking = signal<{
  title: string;
  text: string;
  ok: string;
  danger?: boolean;
  done(v: boolean): void;
} | null>(null);
export const confirmBox = (title: string, text: string, ok: string, danger = false) =>
  new Promise<boolean>((done) => {
    asking.value = {
      title,
      text,
      ok,
      danger,
      done: (v) => {
        asking.value = null;
        done(v);
      },
    };
  });
export const Asking = () => {
  const a = asking.value;
  return a ? (
    <Dialog
      title={a.title}
      onClose={() => a.done(false)}
      class="ask"
      foot={
        <>
          <Btn kind="line" onClick={() => a.done(false)}>
            취소
          </Btn>
          <Btn kind={a.danger ? 'danger' : 'fill'} autofocus onClick={() => a.done(true)}>
            {a.ok}
          </Btn>
        </>
      }
    >
      <p>{a.text}</p>
    </Dialog>
  ) : null;
};
export const signed = (x: number, d = 2) =>
  Number.isFinite(x) ? `${x > 0 ? '+' : x < 0 ? '−' : ''}${Math.abs(x).toFixed(d)}` : '–';
export const pct = (x: number, d = 2) => (Number.isFinite(x) ? signed(x, d) + '%' : '–');
export const toneOf = (x: number) => (x > 0 ? 'up' : x < 0 ? 'down' : '');
export const Pct = ({ v, d = 2 }: { v: number; d?: number }) => <span class={cx('n', toneOf(v))}>{pct(v, d)}</span>;
const now = signal(Date.now());
setInterval(() => (now.value = Date.now()), 5000);
export const clock = now;
export const dateText = (
  t: number,
  o: Intl.DateTimeFormatOptions = { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false },
) => new Intl.DateTimeFormat('ko-KR', o).format(t);
/** 글을 복사한다. 휴대폰에서 http 주소로 열면 브라우저가 클립보드를 주지 않아 옛 방법을 쓴다 */
export async function copyText(t: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(t);
    return true;
  } catch {
    const e = document.createElement('textarea');
    e.value = t;
    e.setAttribute('readonly', '');
    e.className = 'offscreen';
    document.body.append(e);
    e.select();
    const ok = document.execCommand('copy');
    e.remove();
    return ok;
  }
}
