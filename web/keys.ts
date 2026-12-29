import { kb } from './keyname.ts';
import type { ToolType } from '../shared/drawing.ts';
import {
  active,
  bare,
  cells,
  chartPref,
  cloneDrawing,
  copyDrawing,
  dialog,
  hideAll,
  layout,
  nextSymbol,
  pasteOwn,
  pickTool,
  redo,
  removeDrawing,
  removeMany,
  selDrawing,
  selMany,
  selected,
  setChartPref,
  setLayout,
  snapshot,
  toast,
  toggleBottom,
  togglePanel,
  toggleScale,
  tool,
  undo,
} from './state/app.ts';
import { onImport } from './state/tv.ts';
import { quoteOf } from './state/market.ts';

const DRAW: Record<string, ToolType> = {
  KeyT: 'trend',
  KeyH: 'hline',
  KeyJ: 'hray',
  KeyV: 'vline',
  KeyC: 'cross',
  KeyF: 'fibRetr',
  KeyN: 'fibChannel',
};
const typing = (e: Event) => {
  const t = e.target as HTMLElement;
  return (
    t.closest?.('input,textarea,select,[contenteditable]') !== null &&
    t.closest?.('input,textarea,select,[contenteditable]') !== undefined
  );
};
/** 단축키. 글자 위치(e.code)로 보므로 한글 입력 상태에서도 그대로 듣는다. */
export function attachKeys() {
  addEventListener('keydown', (e) => {
    const c = active.value,
      ch = c?.chart,
      m = e.ctrlKey || e.metaKey;
    ch?.input.keys(e.shiftKey, m);
    if (!typing(e) && dialog.value?.k === 'search' && e.key.length === 1 && !m && !e.altKey) {
      dialog.value = { ...dialog.value, start: (dialog.value.start ?? '') + e.key.toUpperCase() };
      e.preventDefault();
      return;
    }
    if (typing(e) || dialog.value || e.isComposing) {
      if (e.key === 'Escape' && typing(e)) (e.target as HTMLElement).blur();
      return;
    }
    const go = (f: () => void) => {
      e.preventDefault();
      f();
    };
    if (e.key === 'Escape') {
      if (ch?.input.cancel()) return;
      if (c?.picking.value) return void (c.picking.value = false);
      if (tool.value) return pickTool(null);
      if (selMany.value.length || selected.value) return ch?.select(null);
      if (bare.value) bare.value = false;
      return;
    }
    if (m && e.altKey) {
      if (e.code === 'KeyH') go(() => (hideAll.value = !hideAll.value));
      return;
    }
    if (m) {
      switch (e.code) {
        case 'Comma':
          return go(() => (dialog.value = { k: 'settings' }));
        case 'KeyZ':
          return go(e.shiftKey ? redo : undo);
        case 'KeyY':
          return go(redo);
        case 'KeyK':
          return go(() => (dialog.value = { k: 'commands' }));
        case 'KeyA': {
          const c2 = active.value?.chart;
          if (c2) go(() => c2.setMulti(c2.drawings.filter((d) => d.visible).map((d) => d.id)));
          return;
        }
        case 'KeyD': {
          const id = selected.value;
          if (id) go(() => cloneDrawing(id));
          return;
        }
      }
      return;
    }
    if (e.altKey) {
      const s = c?.c.symbol;
      if (e.shiftKey && e.code === 'KeyR') return go(() => pickTool('rect'));
      if (e.shiftKey) return;
      if (DRAW[e.code]) return go(() => pickTool(DRAW[e.code]));
      switch (e.code) {
        case 'KeyR':
          return go(() => {
            ch?.setAuto(ch.panes[0], true);
            ch?.home();
          });
        case 'KeyI':
          return go(() => {
            if (s) setChartPref(s, { invert: !chartPref(s).invert });
          });
        case 'KeyL':
          return go(() => toggleScale('log'));
        case 'KeyP':
          return go(() => toggleScale('pct'));
        case 'KeyS':
          return go(() => void snapshot());
        case 'KeyA':
          return go(() => {
            const q = s ? quoteOf(s).value : null;
            dialog.value = { k: 'alert', a: ch?.cross ? { price: ch.cross.price } : q ? { price: q.price } : {} };
          });
        case 'KeyG':
          return go(() => document.querySelector<HTMLElement>('[data-goto]')?.click());
        case 'KeyW':
          return go(() => togglePanel());
        case 'Digit0':
          return go(() => (bare.value = !bare.value));
        case 'Digit1':
        case 'Digit2':
        case 'Digit3':
        case 'Digit4':
          return go(() => togglePanel((['watch', 'drawings', 'alerts', 'news'] as const)[+e.code[5] - 1]));
        case 'Digit5':
          return go(() => toggleBottom('screener'));
        case 'Digit6':
          return go(() => toggleBottom('strategy'));
      }
      return;
    }
    switch (e.key) {
      case 'Delete':
      case 'Backspace':
        if (selMany.value.length > 1) go(() => removeMany(selMany.value));
        else if (selected.value) go(() => removeDrawing(selected.value!));
        return;
      case ' ':
        if ((e.target as Element).closest?.('button,a,[role=switch]')) return;
        return go(() => {
          if (c?.replay.value) c.play(!c.replay.value.playing);
          else nextSymbol(e.shiftKey ? -1 : 1);
        });
      case 'Tab':
        if (cells.value.length > 1 && (document.activeElement === document.body || !document.activeElement))
          go(() =>
            setLayout({
              active: (layout.value.active + (e.shiftKey ? -1 : 1) + cells.value.length) % cells.value.length,
            }),
          );
        return;
      case 'ArrowLeft':
      case 'ArrowRight': {
        const d = e.key === 'ArrowLeft' ? -1 : 1;
        if (c?.replay.value && e.shiftKey) return go(() => c.step(d));
        if (selDrawing.value && !selDrawing.value.locked && !m && ch)
          return go(() => ch.nudge(d * (e.shiftKey ? 10 : 1), 0));
        return go(() => {
          ch?.stop();
          ch?.pan(-d * Math.max(ch.space, 6) * (e.shiftKey ? 20 : 3));
        });
      }
      case 'ArrowUp':
      case 'ArrowDown': {
        const d = e.key === 'ArrowUp' ? 1 : -1;
        if (selDrawing.value && !selDrawing.value.locked && ch) return go(() => ch.nudge(0, d * (e.shiftKey ? 10 : 1)));
        return go(() => ch?.zoom(d > 0 ? 1.15 : 1 / 1.15, ch.plotW));
      }
      case 'Home':
        return go(() => ch?.show(-1, 200));
      case 'End':
        return go(() => ch?.home());
      case 'Enter':
        if (ch?.input.end()) e.preventDefault();
        return;
      case '/':
        return go(() => (dialog.value = { k: 'indicators' }));
      case '?':
        return go(() => (dialog.value = { k: 'help' }));
    }
    if (
      e.key.length === 1 &&
      /[\p{L}\p{N}]/u.test(e.key) &&
      (document.activeElement === document.body || !(document.activeElement as HTMLElement)?.closest?.('.menu,.tb'))
    ) {
      dialog.value = {
        k: 'search',
        start: /^Digit|^Numpad/.test(e.code) ? e.key : /[ㄱ-ㅎㅏ-ㅣ가-힣]/.test(e.key) ? '' : e.key.toUpperCase(),
      };
      if (!/[ㄱ-ㅎㅏ-ㅣ가-힣]/.test(e.key)) e.preventDefault();
    }
  });
  addEventListener('keyup', (e) => active.value?.chart?.input.keys(e.shiftKey, e.ctrlKey || e.metaKey));
  addEventListener('paste', (e) => {
    if (typing(e)) return;
    const h = e.clipboardData?.getData('text/html') ?? '',
      t = e.clipboardData?.getData('text/plain') ?? '';
    if (h.includes('data-tradingview-clip')) {
      e.preventDefault();
      onImport(h);
      return;
    }
    if (t.startsWith('fibo-drawings:')) {
      e.preventDefault();
      if (pasteOwn(t)) toast('붙여넣었습니다', 'good', undefined, 1500);
      return;
    }
    if (!dialog.value && (h || t))
      toast(kb('붙여넣은 내용에 그림이 없습니다. TradingView 차트의 그림을 고르고 Ctrl+C로 복사해 주세요.'));
  });
  addEventListener('copy', (e) => {
    if (typing(e) || dialog.value || !getSelection()?.isCollapsed) return;
    copyDrawing(e);
  });
  addEventListener('cut', (e) => {
    if (typing(e) || dialog.value) return;
    if (copyDrawing(e)) {
      if (selMany.value.length > 1) removeMany(selMany.value);
      else if (selected.value) removeDrawing(selected.value);
    }
  });
}
