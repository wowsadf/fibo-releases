import { fromS, shiftPoint, toS, toolOf, type Drawing, type Point } from '../../shared/drawing.ts';
import { DRAW, OVER, type Chart, type Handle, type Pane } from './chart.ts';

type Mode =
  | null
  | { k: 'pan'; p: Pane | null; vx: number; t: number }
  | { k: 'price'; p: Pane; y0: number; lo: number; hi: number }
  | { k: 'time'; s0: number; x0: number; i: number }
  | { k: 'sep'; i: number; y0: number; a: number; b: number }
  | { k: 'edit'; h: Handle; base: Drawing; ox: number; oy: number; moved: boolean }
  | { k: 'move'; base: Drawing; x0: number; y0: number; moved: boolean; copy: boolean }
  | { k: 'alert'; id: string }
  | { k: 'box'; x: number; y: number }
  | { k: 'plus' }
  | { k: 'brush' }
  | { k: 'cursor' }
  | { k: 'look' }
  | { k: 'pinch'; d: number; cx: number; cy: number; vert: boolean }
  | { k: 'wait' };

/** 마우스·터치·펜 입력. 터치에서는 손가락이 대상을 가리지 않도록 항상 "움직인 만큼" 옮긴다. */
export function attachInput(c: Chart): () => void {
  const el = c.host,
    ptr = new Map<number, { x: number; y: number }>();
  let mode: Mode = null,
    down = { x: 0, y: 0, t: 0 },
    moved = false,
    hold = 0,
    lastTap = { t: 0, x: 0, y: 0 },
    stick = false,
    keys = { shift: false, ctrl: false };
  const at = (e: PointerEvent | MouseEvent | WheelEvent) => {
    const r = el.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };
  const zone = (x: number, y: number) =>
    y > c.plotH ? (x > c.plotW ? 'corner' : 'time') : x > c.plotW ? 'price' : 'plot';
  const sepAt = (y: number) =>
    c.panes.findIndex((p, i) => i > 0 && p.h > 0 && !p.full && Math.abs(y - (p.top - 1)) < (c.touch ? 9 : 4));
  const alertAt = (x: number, y: number) =>
    x > c.plotW - 34 && x <= c.plotW
      ? (c.alerts.find((a) => a.movable && Math.abs(c.Y(c.main, toS(a.price, c.scale)) - y) < (c.touch ? 16 : 8))?.id ??
        null)
      : null;
  const handleAt = (x: number, y: number): Handle | null => {
    const s = c.sel;
    if (!s) return null;
    let b: Handle | null = null,
      m = c.touch ? 26 : 9;
    for (const h of c.handles(s)) {
      const d = Math.hypot(h.x - x, h.y - y);
      if (d < m) {
        m = d;
        b = h;
      }
    }
    return b;
  };
  const cur = (s: string) => {
    if (el.style.cursor !== s) el.style.cursor = s;
  };

  // ── 새 그림 ──
  const lock = (a: Point | undefined, p: Pane, x: number, y: number) => {
    // Shift: 수평·수직·45도
    if (!a || !keys.shift) return { x, y };
    const ax = c.X(c.data.axis.indexOf(a.t)),
      ay = c.Y(p, toS(a.p, c.scaleOf(p))),
      dx = x - ax,
      dy = y - ay,
      k = Math.round(Math.atan2(dy, dx) / (Math.PI / 4));
    if (k % 4 === 0) return { x, y: ay };
    if (k % 2 === 0) return { x: ax, y };
    const l = Math.max(Math.abs(dx), Math.abs(dy));
    return { x: ax + Math.sign(dx) * l, y: ay + Math.sign(dy) * l };
  };
  const point = (x: number, y: number, p: Pane, free = false) => {
    const q = lock(c.draft?.points.at(-2) ?? undefined, p, x, y),
      r = c.pointAt(q.x, q.y, p, { magnet: keys.ctrl ? c.o.magnet === 'off' : undefined, free });
    if (keys.shift && c.draft && Math.abs(q.y - y) > 0.01 && !free) {
      const a = c.draft.points.at(-2);
      if (a && q.y === c.Y(p, toS(a.p, c.scaleOf(p)))) return { ...r, p: a.p, snap: true };
    }
    return r;
  };
  const paneFor = (y: number) => (c.draft ? c.paneOf(c.draft) : c.paneAt(y)) ?? c.main;
  const preview = (x: number, y: number) => {
    const d = c.draft;
    if (!d) return;
    const p = paneFor(y);
    const { snap: _, ...q } = point(x, y, p);
    d.points = [...d.points.slice(0, -1), q];
    c.mark(OVER | DRAW);
  };
  const finish = (d: Drawing) => {
    c.draft = null;
    const stay = c.o.stay || d.type === 'brush' || d.type === 'marker',
      text = d.type === 'text' || d.type === 'note';
    c.ev.commit(d, null);
    if (!stay) {
      c.tool = null;
      c.cursor = null;
      el.classList.remove('drawing');
      c.select(d.id);
      c.ev.toolDone();
    } else c.ev.draft(0, toolOf(d.type).n);
    if (text) c.ev.text(d);
    c.mark(DRAW | OVER);
  };
  const place = (x: number, y: number) => {
    if (!c.tool) return;
    const n = toolOf(c.tool).n,
      p = paneFor(y);
    if (!c.draft) {
      const { snap: _, ...a } = point(x, y, p);
      const d = c.newDrawing([a], p);
      if (n === 1) return finish(d);
      d.points = [a, a];
      c.draft = d;
      c.ev.draft(1, n);
      c.mark(DRAW | OVER);
      return;
    }
    preview(x, y);
    const d = c.draft,
      k = d.points.length;
    if (k === n) {
      const [a, b] = d.points.slice(-2);
      if (n === 2 && a.t === b.t && a.p === b.p) return;
      return finish(d);
    }
    d.points = [...d.points, d.points[k - 1]];
    c.ev.draft(k, n);
    c.mark(DRAW | OVER);
  };
  /** 꺾은선 끝내기 */
  const end = () => {
    const d = c.draft;
    if (d && toolOf(d.type).n === -1 && d.points.length > 2) {
      const P = d.points.slice(0, -1);
      if (P.length > 1 && P.at(-1)!.t === P.at(-2)!.t && P.at(-1)!.p === P.at(-2)!.p) P.pop();
      finish({ ...d, points: P });
      return true;
    }
    return false;
  };
  const cancel = () => {
    if (c.draft) {
      const d = c.draft;
      if (d.points.length > 2) {
        d.points = d.points.slice(0, -1);
        c.ev.draft(d.points.length - 1, toolOf(d.type).n);
      } else {
        c.draft = null;
        c.ev.draft(0, c.tool ? toolOf(c.tool).n : 0);
      }
      c.mark(DRAW | OVER);
      return true;
    }
    if (c.ruler) {
      c.ruler = null;
      c.mark(OVER);
      return true;
    }
    if (c.editing) {
      c.editing = null;
      mode = { k: 'wait' };
      c.mark(DRAW | OVER);
      return true;
    }
    return false;
  };
  Object.assign(c, {
    input: {
      place: () => {
        if (c.cursor) {
          const p = paneFor(c.cursor.y),
            Y = Math.max(p.top + 1, Math.min(p.top + p.h - 1, c.cursor.y));
          place(c.cursor.x, Y);
        }
      },
      end,
      cancel,
      undoPoint: cancel,
      keys: (s: boolean, k: boolean) => {
        keys = { shift: s, ctrl: k };
      },
    },
  });

  const shifted = (b: Drawing, di: number, ds: number): Drawing => {
    const p = c.paneOf(b) ?? c.main,
      sc = c.scaleOf(p),
      f = c.factor(b),
      mv = (v: number) => {
        const k = 10 ** Math.min(10, c.data.digits + 4);
        return Math.round((fromS(toS(v * f, sc) + ds, sc) / f) * k) / k;
      },
      ax = c.data.axis;
    return {
      ...b,
      points: b.points.map((q) => ({ ...shiftPoint(ax, q, di), p: ds ? mv(q.p) : q.p })),
      style: {
        ...b.style,
        ...(b.style.target != null ? { target: mv(b.style.target) } : {}),
        ...(b.style.stop != null ? { stop: mv(b.style.stop) } : {}),
      },
    };
  };
  const drag = (x: number, y: number) => {
    if (mode?.k === 'edit') {
      const p = c.paneOf(mode.base) ?? c.main,
        X = x + mode.ox,
        Y = Math.max(p.top, Math.min(p.top + p.h, y + mode.oy));
      let q = lock(
        mode.base.points.length > 1 ? scaled(mode.base, mode.h.id === 0 ? 1 : mode.h.id - 1) : undefined,
        p,
        X,
        Y,
      );
      const n = c.pointAt(q.x, q.y, p, { magnet: keys.ctrl ? c.o.magnet === 'off' : undefined });
      c.editing = mode.h.set(n, mode.base);
      mode.moved = true;
      c.setCross(c.X(c.data.axis.indexOf(n.t)), c.Y(p, toS(n.p, c.scaleOf(p))));
      c.mark(DRAW | OVER);
    } else if (mode?.k === 'move') {
      const p = c.paneOf(mode.base) ?? c.main;
      let dx = x - mode.x0,
        dy = y - mode.y0;
      if (keys.shift) {
        if (Math.abs(dx) > Math.abs(dy)) dy = 0;
        else dx = 0;
      }
      if (!mode.moved && Math.hypot(dx, dy) < 3) return;
      mode.moved = true;
      c.editing = {
        ...shifted(mode.base, Math.round(dx / c.space), c.S(p, mode.y0 + dy) - c.S(p, mode.y0)),
        id: mode.copy ? 'copy' : mode.base.id,
      };
      if (mode.copy) c.draft = c.editing;
      else if (c.multi.has(mode.base.id)) {
        const di = Math.round(dx / c.space),
          ds = c.S(p, mode.y0 + dy) - c.S(p, mode.y0);
        c.extra.clear();
        for (const id of c.multi) {
          const o = c.drawings.find((q) => q.id === id);
          if (o && !o.locked) c.extra.set(id, shifted(o, di, ds));
        }
      }
      c.mark(DRAW | OVER);
    }
  };
  const scaled = (d: Drawing, i: number): Point | undefined => {
    const q = d.points[i];
    return q && { ...q, p: q.p * c.factor(d) };
  };

  /** 가격축 옆 + 단추 위인가 */
  const onPlus = (x: number, y: number) =>
    !c.touch &&
    !c.tool &&
    !c.replayPick &&
    c.paneAt(y) === c.main &&
    x > c.plotW - 24 &&
    x <= c.plotW &&
    !alertAt(x, y);
  const press = (e: PointerEvent) => {
    if (e.button === 1) return;
    const touch = e.pointerType === 'touch';
    if (c.touch !== touch) {
      c.touch = touch;
      c.mark(OVER);
    }
    const { x, y } = at(e);
    ptr.set(e.pointerId, { x, y });
    try {
      el.setPointerCapture(e.pointerId);
    } catch {
      /* 이미 끝난 터치 */
    }
    c.stop();
    c.ev.focus();
    keys = { shift: e.shiftKey, ctrl: e.ctrlKey || e.metaKey };
    if (ptr.size === 2) {
      clearTimeout(hold);
      if (mode?.k === 'edit' || mode?.k === 'move') {
        c.editing = null;
        c.draft = mode.k === 'move' && mode.copy ? null : c.draft;
      }
      const [a, b] = [...ptr.values()];
      mode = {
        k: 'pinch',
        d: Math.hypot(a.x - b.x, a.y - b.y),
        cx: (a.x + b.x) / 2,
        cy: (a.y + b.y) / 2,
        vert: Math.abs(a.y - b.y) > Math.abs(a.x - b.x) * 2.5,
      };
      moved = true;
      return;
    }
    if (ptr.size > 2) return;
    down = { x, y, t: e.timeStamp };
    moved = false;
    const z = zone(x, y);
    if (e.button === 2) {
      mode = { k: 'wait' };
      return;
    }
    const s = sepAt(y);
    if (s > 0 && z !== 'time') {
      mode = { k: 'sep', i: s, y0: y, a: c.panes[s - 1].h, b: c.panes[s].h };
      return;
    }
    if (z === 'price') {
      const p = c.paneAt(y);
      if (p) mode = { k: 'price', p, y0: y, lo: p.lo, hi: p.hi };
      return;
    }
    if (z === 'time') {
      mode = { k: 'time', s0: c.space, x0: x, i: c.I(c.plotW) };
      return;
    }
    if (z !== 'plot') return;
    if (c.replayPick) {
      mode = { k: 'wait' };
      return;
    }
    if (c.tool) {
      const n = toolOf(c.tool).n;
      if (n === 0) {
        const p = c.paneAt(y) ?? c.main;
        c.draft = c.newDrawing([c.pointAt(x, y, p, { free: true })], p);
        mode = { k: 'brush' };
        return;
      }
      if (touch) {
        mode = { k: 'cursor' };
        c.cursor ??= { x: c.plotW / 2, y: c.main.top + c.main.h / 2 };
        return;
      }
      place(x, y);
      mode = { k: 'wait' };
      stick = !!c.draft && c.draft.points.length === 2;
      return;
    }
    if (keys.shift && !touch && !c.hit(x, y)) {
      const p = c.paneAt(y);
      if (p) {
        const a = c.pointAt(x, y, p);
        c.ruler = { a, b: a, pane: p.id };
        mode = { k: 'wait' };
        stick = true;
        c.mark(OVER);
        return;
      }
    }
    if (c.ruler) {
      c.ruler = null;
      c.mark(OVER);
      mode = { k: 'wait' };
      return;
    }
    if (e.button === 0 && !touch && onPlus(x, y)) {
      mode = { k: 'plus' };
      return;
    }
    const al = alertAt(x, y);
    if (al) {
      mode = { k: 'alert', id: al };
      c.alertHot = al;
      return;
    }
    const h = handleAt(x, y);
    if (h) {
      const d = c.sel!;
      mode = { k: 'edit', h, base: d, ox: h.x - x, oy: h.y - y, moved: false };
      return;
    }
    const id = c.hit(x, y, touch ? 16 : 7);
    if (id && (!touch || id === c.selected)) {
      const d = c.drawings.find((q) => q.id === id)!;
      if (!keys.ctrl && !c.multi.has(id)) c.select(id);
      if (!d.locked && !c.o.lockDrawings) {
        mode = { k: 'move', base: d, x0: x, y0: y, moved: false, copy: keys.ctrl };
        return;
      }
      mode = { k: 'pan', p: c.paneAt(y), vx: 0, t: performance.now() };
      return;
    }
    if (keys.ctrl && !touch) {
      mode = { k: 'box', x, y };
      return;
    }
    if (!touch) c.select(null);
    mode = { k: 'pan', p: c.paneAt(y), vx: 0, t: performance.now() };
    if (touch)
      hold = window.setTimeout(() => {
        if (!moved && ptr.size === 1) {
          mode = { k: 'look' };
          c.setCross(x, y, true);
          navigator.vibrate?.(8);
        }
      }, 330);
  };
  const move = (e: PointerEvent) => {
    const q = at(e),
      { x, y } = q,
      prev = ptr.get(e.pointerId);
    keys = { shift: e.shiftKey, ctrl: e.ctrlKey || e.metaKey };
    if (!prev) {
      if (e.pointerType === 'touch') return;
      if (c.touch) {
        c.touch = false;
        c.mark(OVER);
      }
      return hoverAt(x, y);
    }
    const dx = x - prev.x,
      dy = y - prev.y;
    if (ptr.size === 1 && !moved) {
      if (Math.hypot(x - down.x, y - down.y) < (c.touch ? 9 : 3)) return;
      moved = true;
      clearTimeout(hold);
    }
    ptr.set(e.pointerId, q);
    switch (mode?.k) {
      case 'pinch': {
        const [a, b] = [...ptr.values()];
        if (!b) return;
        const d = Math.hypot(a.x - b.x, a.y - b.y),
          cx = (a.x + b.x) / 2,
          cy = (a.y + b.y) / 2;
        if (d > 10 && mode.d > 10) {
          if (mode.vert) {
            const p = c.paneAt(cy);
            if (p) c.zoomY(p, mode.d / d, cy);
          } else c.zoom(d / mode.d, cx);
        }
        c.pan(cx - mode.cx, cy - mode.cy, c.paneAt(cy));
        mode.d = d;
        mode.cx = cx;
        mode.cy = cy;
        return;
      }
      case 'pan': {
        const n = performance.now(),
          dt = Math.max(1, n - mode.t);
        mode.vx = mode.vx * 0.6 + (dx / dt) * 0.4;
        mode.t = n;
        c.pan(dx, dy, mode.p);
        if (!c.touch) {
          cur('grabbing');
          c.setCross(x, y);
        }
        return;
      }
      case 'price': {
        const f = Math.exp((y - mode.y0) / 180),
          m = (mode.lo + mode.hi) / 2,
          h = ((mode.hi - mode.lo) / 2) * f;
        mode.p.auto = false;
        mode.p.lo = m - h;
        mode.p.hi = m + h;
        if (mode.p === c.main) c.ev.scaleAuto(false);
        c.mark(7);
        return;
      }
      case 'time': {
        c.space = Math.max(0.05, Math.min(c.plotW / 4, mode.s0 * Math.exp((mode.x0 - x) / -260)));
        c.right = mode.i;
        c.limit();
        c.mark(7);
        c.ev.view();
        return;
      }
      case 'sep': {
        const a = c.panes[mode.i - 1],
          b = c.panes[mode.i],
          d = Math.max(-(mode.a - 40), Math.min(mode.b - 40, y - mode.y0)),
          sum = a.weight + b.weight,
          h = mode.a + mode.b;
        a.weight = (sum * (mode.a + d)) / h;
        b.weight = sum - a.weight;
        c.layout();
        c.mark(7);
        return;
      }
      case 'edit':
      case 'move':
        drag(x, y);
        return;
      case 'alert': {
        const a = c.alerts.find((k) => k.id === (mode as { id: string }).id);
        if (a) {
          a.price = c.pointAt(x, y, c.main).p;
          c.mark(OVER);
        }
        return;
      }
      case 'box':
        c.box = { x0: Math.min(mode.x, x), y0: Math.min(mode.y, y), x1: Math.max(mode.x, x), y1: Math.max(mode.y, y) };
        c.mark(OVER);
        return;
      case 'brush': {
        const p = c.paneOf(c.draft!)!,
          d = c.draft!,
          { snap: _, ...n } = c.pointAt(x, Math.max(p.top, Math.min(p.top + p.h, y)), p, { free: true });
        d.points.push(n);
        d.points = [...d.points];
        c.mark(DRAW);
        return;
      }
      case 'cursor': {
        const slow = Math.hypot(dx, dy) < 2.2 ? 0.55 : 1,
          k = c.cursor!;
        k.x = Math.max(0, Math.min(c.plotW - 1, k.x + dx * slow));
        k.y = Math.max(0, Math.min(c.plotH - 1, k.y + dy * slow));
        c.setCross(k.x, k.y, true);
        preview(k.x, k.y);
        return;
      }
      case 'look':
        c.setCross(x, y, true);
        return;
      case 'wait':
        if (c.draft) {
          c.setCross(x, y, true);
          preview(x, y);
        } else if (c.ruler && stick) {
          const p = c.panes.find((k) => k.id === c.ruler!.pane)!;
          c.ruler.b = c.pointAt(x, y, p);
          c.setCross(x, y);
        }
        return;
    }
  };
  const release = (e: PointerEvent) => {
    if (!ptr.has(e.pointerId)) return;
    const { x, y } = at(e);
    ptr.delete(e.pointerId);
    clearTimeout(hold);
    const m = mode,
      dead = e.type === 'pointercancel';
    if (m?.k === 'pinch') {
      if (ptr.size === 1) {
        const [q] = [...ptr.values()];
        down = { ...q, t: 0 };
        mode = c.tool && c.touch ? { k: 'cursor' } : { k: 'pan', p: c.paneAt(q.y), vx: 0, t: performance.now() };
      } else mode = null;
      return;
    }
    mode = null;
    // 화면이 바빠 늦게 처리돼도 사람이 실제로 누른 시간으로 잰다. 마우스는 오래 눌러도 클릭이다.
    const quick = !moved && (!c.touch || e.timeStamp - down.t < 450);
    if (m?.k === 'edit') {
      const d = c.editing;
      c.editing = null;
      if (d && m.moved && !dead) c.ev.commit(d, m.base);
      c.setCross(null);
      c.mark(7);
      return;
    }
    if (m?.k === 'plus') {
      const p = c.main;
      if (quick) c.ev.plus(c.priceAt(p, y), e.clientX, e.clientY);
      return;
    }
    if (m?.k === 'box') {
      const B = c.box;
      c.box = null;
      if (B && moved) {
        const L = c.drawings.filter((d) => {
          const p = c.paneOf(d),
            q = p?.h ? c.geometry(d) : null;
          if (!q || !p) return false;
          const v = c.view(p);
          return q.P.some((w) => {
            const X = v.x(w.x),
              Y = v.y(w.y) + p.top;
            return X >= B.x0 && X <= B.x1 && Y >= B.y0 && Y <= B.y1;
          });
        });
        c.setMulti(L.map((d) => d.id));
      }
      c.mark(OVER);
      return;
    }
    if (m?.k === 'move' && m.copy && !m.moved) {
      if (quick) c.toggle(m.base.id);
      return;
    }
    if (m?.k === 'move' && c.extra.size) {
      const L = [...c.extra.values()].map((n) => [n, c.drawings.find((q) => q.id === n.id)!] as [Drawing, Drawing]);
      c.extra.clear();
      c.editing = null;
      if (m.moved && !dead) c.ev.commitMany(L);
      c.mark(DRAW | OVER);
      return;
    }
    if (m?.k === 'move') {
      const d = c.editing;
      c.editing = null;
      if (m.copy) c.draft = null;
      if (d && m.moved && !dead) {
        if (m.copy) c.ev.commit({ ...d, id: m.base.id }, m.base, true);
        else c.ev.commit(d, m.base);
      }
      c.mark(DRAW | OVER);
      if (quick) {
        if (c.multi.size) c.select(m.base.id);
        taps(x, y);
      }
      return;
    }
    if (m?.k === 'alert') {
      const a = c.alerts.find((k) => k.id === m.id);
      c.alertHot = null;
      if (a && moved) c.ev.alertMove(a.id, a.price);
      c.mark(OVER);
      return;
    }
    if (m?.k === 'sep') {
      c.ev.paneSize(Object.fromEntries(c.panes.map((p) => [p.id, +p.weight.toFixed(3)])));
      return;
    }
    if (m?.k === 'brush') {
      const d = c.draft;
      c.draft = null;
      if (d && d.points.length > 1 && !dead) finish({ ...d, points: simplify(d.points, c) });
      else c.mark(DRAW);
      return;
    }
    if (m?.k === 'cursor') {
      if (quick) place(c.cursor!.x, c.cursor!.y);
      return;
    }
    if (m?.k === 'pan') {
      cur('default');
      if (c.touch && moved && performance.now() - m.t < 60) c.flick(m.vx);
      if (quick && c.touch) {
        if (c.cross) c.setCross(null);
        else c.select(c.hit(x, y, 18));
      }
      if (quick) taps(x, y);
      return;
    }
    if (m?.k === 'wait') {
      if (c.replayPick && quick) {
        c.ev.pickBar(Math.round(c.I(x)));
        return;
      }
      if (c.draft && stick && Math.hypot(x - down.x, y - down.y) > 8) place(x, y);
      if (c.ruler && moved) stick = false;
      stick = c.ruler ? stick : false;
      return;
    }
    if (quick && (m?.k === 'price' || m?.k === 'time')) taps(x, y);
  };
  const taps = (x: number, y: number) => {
    const n = performance.now();
    if (n - lastTap.t < 340 && Math.hypot(x - lastTap.x, y - lastTap.y) < 18) {
      lastTap.t = 0;
      double(x, y);
    } else lastTap = { t: n, x, y };
  };
  const double = (x: number, y: number) => {
    const z = zone(x, y),
      p = c.paneAt(y);
    if (z === 'price' && p) return c.setAuto(p, true);
    if (z === 'time') return c.home();
    const id = c.hit(x, y, c.touch ? 18 : 7);
    if (id) return c.ev.open(id);
    if (p && c.panes.length > 1) {
      const f = !p.full;
      for (const q of c.panes) q.full = false;
      p.full = f;
      c.layout();
      c.mark(7);
    }
  };
  const hoverAt = (x: number, y: number) => {
    const z = zone(x, y);
    if (z === 'plot') c.setCross(x, y, !!c.tool);
    else c.setCross(null);
    if (c.ruler && stick) {
      const p = c.panes.find((k) => k.id === c.ruler!.pane)!;
      c.ruler.b = c.pointAt(x, y, p);
      c.mark(OVER);
    }
    if (c.draft) preview(x, y);
    if (c.tool || c.replayPick) return cur('crosshair');
    if (z !== 'time' && sepAt(y) > 0) return cur('row-resize');
    if (z === 'price') return cur('ns-resize');
    if (z === 'time') return cur('ew-resize');
    const al = alertAt(x, y);
    if (al !== c.alertHot) {
      c.alertHot = al;
      c.mark(OVER);
    }
    if (al) return cur('ns-resize');
    const pl = z === 'plot' && onPlus(x, y);
    if (pl !== c.plusHot) {
      c.plusHot = pl;
      c.mark(OVER);
    }
    if (pl) return cur('pointer');
    if (handleAt(x, y)) return cur('grab');
    const h = c.hit(x, y);
    if (h !== c.hover) {
      c.hover = h;
      c.mark(DRAW);
    }
    cur(h ? 'pointer' : 'crosshair');
  };
  const leave = (e: PointerEvent) => {
    if (ptr.size || e.pointerType === 'touch') return;
    c.setCross(null);
    if (c.hover) {
      c.hover = null;
      c.mark(DRAW);
    }
  };
  let pinch = 1;
  const gesture = (e: Event) => {
    e.preventDefault();
    const { scale, clientX } = e as Event & { scale: number; clientX: number };
    if (e.type === 'gesturestart') {
      pinch = scale || 1;
      c.stop();
      return;
    }
    if (scale > 0 && Number.isFinite(scale)) {
      c.zoom(
        scale / pinch,
        Number.isFinite(clientX)
          ? Math.min(c.plotW, Math.max(0, clientX - el.getBoundingClientRect().left))
          : c.plotW / 2,
      );
      pinch = scale;
    }
  };
  const wheel = (e: WheelEvent) => {
    e.preventDefault();
    c.stop();
    const { x, y } = at(e),
      k = e.deltaMode === 1 ? 32 : e.deltaMode === 2 ? 400 : 1,
      dx = (e.shiftKey ? e.deltaY + e.deltaX : e.deltaX) * k,
      dy = e.shiftKey ? 0 : e.deltaY * k,
      p = c.paneAt(y);
    if (x > c.plotW && p) return c.zoomY(p, Math.exp(Math.max(-60, Math.min(60, dy)) / 420), y);
    if (!e.ctrlKey && Math.abs(dx) > Math.abs(dy)) c.pan(-dx);
    else if (dy) c.zoom(Math.exp(-Math.max(-120, Math.min(120, dy)) / (e.ctrlKey ? 110 : 620)), Math.min(x, c.plotW));
    hoverAt(x, y);
  };
  const menu = (e: MouseEvent) => {
    e.preventDefault();
    if (c.touch) return;
    if (c.tool) {
      if (!cancel()) {
        c.setTool(null);
        c.ev.toolDone();
      }
      return;
    }
    const { x, y } = at(e),
      p = c.paneAt(y),
      z = zone(x, y),
      id = z === 'plot' ? c.hit(x, y) : null;
    if (id) c.select(id);
    c.ev.menu(e.clientX, e.clientY, {
      price: p ? c.priceAt(p, y) : 0,
      i: Math.round(c.I(x)),
      id,
      pane: p,
      zone: z === 'corner' ? 'price' : z,
    });
  };
  const dbl = (e: MouseEvent) => {
    e.preventDefault();
    end();
  };
  el.addEventListener('pointerdown', press);
  el.addEventListener('pointermove', move);
  el.addEventListener('pointerup', release);
  el.addEventListener('pointercancel', release);
  el.addEventListener('pointerleave', leave);
  for (const t of ['gesturestart', 'gesturechange']) el.addEventListener(t, gesture, { passive: false });
  el.addEventListener('wheel', wheel, { passive: false });
  el.addEventListener('contextmenu', menu);
  el.addEventListener('dblclick', dbl);
  return () => {
    clearTimeout(hold);
    el.removeEventListener('pointerdown', press);
    el.removeEventListener('pointermove', move);
    el.removeEventListener('pointerup', release);
    el.removeEventListener('pointercancel', release);
    el.removeEventListener('pointerleave', leave);
    for (const t of ['gesturestart', 'gesturechange']) el.removeEventListener(t, gesture);
    el.removeEventListener('wheel', wheel);
    el.removeEventListener('contextmenu', menu);
    el.removeEventListener('dblclick', dbl);
  };
}
/** 붓 자국에서 눈에 띄지 않는 점을 솎아 저장 용량을 줄인다 (화면 0.6px 이내) */
function simplify(P: Point[], c: Chart): Point[] {
  const xy = P.map((p) => [c.X(c.data.axis.indexOf(p.t) + (p.f ?? 0)), c.Y(c.main, toS(p.p, c.scale))]),
    keep = new Uint8Array(P.length);
  keep[0] = keep[P.length - 1] = 1;
  const go = (a: number, b: number) => {
    let m = 0.6,
      k = -1;
    const [x1, y1] = xy[a],
      [x2, y2] = xy[b],
      l = Math.hypot(x2 - x1, y2 - y1) || 1;
    for (let i = a + 1; i < b; i++) {
      const d = Math.abs((x2 - x1) * (y1 - xy[i][1]) - (x1 - xy[i][0]) * (y2 - y1)) / l;
      if (d > m) {
        m = d;
        k = i;
      }
    }
    if (k > 0) {
      keep[k] = 1;
      go(a, k);
      go(k, b);
    }
  };
  go(0, P.length - 1);
  return P.filter((_, i) => keep[i]);
}
export interface InputApi {
  place(): void;
  end(): boolean;
  cancel(): boolean;
  undoPoint(): boolean;
  keys(shift: boolean, ctrl: boolean): void;
}
