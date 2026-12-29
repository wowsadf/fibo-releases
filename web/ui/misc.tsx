import { kb } from '../keyname.ts';
import { withJosa } from '../../shared/hangul.ts';
import { useState } from 'preact/hooks';
import { digitsOf, formatPrice } from '../../shared/symbols.ts';
import type { Drawing } from '../../shared/drawing.ts';
import {
  PHONE,
  active,
  addLine,
  chartPref,
  dialog,
  hideAll,
  menuAt,
  pasteOwn,
  pickTool,
  quickAlert,
  setChartPref,
  setSetting,
  settings,
  snapshot,
  toast,
  toggleScale,
} from '../state/app.ts';
import * as docs from '../state/docs.ts';
import { api, connect } from '../state/net.ts';
import { clearAll } from './bars.tsx';
import { drawingMenu } from './drawbar.tsx';
import { Icon } from './icons.tsx';
import { copyText, Btn, Dialog, Menu, Pop, type Item } from './kit.tsx';

/** 차트에서 오른쪽 단추 */
export function ContextMenu() {
  const m = menuAt.value,
    a = active.value;
  if (!m || !a) return null;
  const close = () => (menuAt.value = null),
    { price, id, zone, pane } = m.at,
    s = a.c.symbol,
    p = chartPref(s),
    t = formatPrice(price, digitsOf(s, price)),
    d = id && docs.peek<Drawing>('drawing', id),
    ch = a.chart!;
  const items: (Item | false)[] =
    zone === 'plus'
      ? [
          { label: `${t}에 알림`, icon: 'bell', run: () => quickAlert(price) },
          { label: `${t}에 수평선`, icon: 'hline', run: () => addLine(price) },
          { label: '알림 자세히 만들기', icon: 'gear', run: () => (dialog.value = { k: 'alert', a: { price } }) },
          {
            label: '가격 복사',
            icon: 'copy',
            run: () =>
              void copyText(t).then((ok) =>
                toast(ok ? `${withJosa(t, '을', '를')} 복사했습니다` : '이 브라우저에서는 복사할 수 없습니다'),
              ),
          },
        ]
      : d
        ? drawingMenu(d)
        : zone === 'price'
          ? [
              { label: '자동 맞춤', on: a.auto.value, run: () => ch.setAuto(pane ?? ch.panes[0], !a.auto.peek()) },
              { line: true },
              { label: '선형', on: !p.scale || p.scale === 'lin', run: () => setChartPref(s, { scale: 'lin' }) },
              { label: '로그', on: p.scale === 'log', key: 'Alt L', run: () => toggleScale('log') },
              { label: '%', on: p.scale === 'pct', key: 'Alt P', run: () => toggleScale('pct') },
              { line: true },
              {
                label: '위아래 뒤집기',
                on: !!p.invert,
                key: 'Alt I',
                run: () => setChartPref(s, { invert: !p.invert }),
              },
            ]
          : [
              pane?.id === 'main' && { label: `${t}에 알림`, icon: 'bell', run: () => quickAlert(price) },
              pane?.id === 'main' && {
                label: '알림 자세히 만들기',
                icon: 'gear',
                key: 'Alt A',
                run: () => (dialog.value = { k: 'alert', a: { price } }),
              },
              pane?.id === 'main' && {
                label: '가격 복사',
                icon: 'copy',
                run: () =>
                  void copyText(t).then((ok) =>
                    toast(ok ? `${withJosa(t, '을', '를')} 복사했습니다` : '이 브라우저에서는 복사할 수 없습니다'),
                  ),
              },
              { line: true },
              {
                label: '붙여넣기',
                icon: 'paste',
                key: 'Ctrl V',
                run: () => {
                  // http 주소로 연 휴대폰에는 클립보드가 없다. 그때는 붙여넣을 칸을 보여 준다
                  void Promise.resolve()
                    .then(() => navigator.clipboard.readText())
                    .then((x) => {
                      if (!x.startsWith('fibo-drawings:') || !pasteOwn(x)) dialog.value = { k: 'import' };
                    })
                    .catch(() => (dialog.value = { k: 'import' }));
                },
              },
              { label: '피보나치 채널 그리기', icon: 'fibChannel', key: 'Alt N', run: () => pickTool('fibChannel') },
              { label: '지표 추가', icon: 'indicator', key: '/', run: () => (dialog.value = { k: 'indicators' }) },
              { line: true },
              {
                label: '처음 위치로',
                icon: 'target',
                key: 'Alt R',
                run: () => {
                  ch.setAuto(ch.panes[0], true);
                  ch.home();
                },
              },
              {
                label: hideAll.value ? '그림 보이기' : '그림 숨기기',
                icon: 'eyeOff',
                key: 'Ctrl Alt H',
                run: () => (hideAll.value = !hideAll.value),
              },
              { label: '차트 그림 복사', icon: 'camera', run: () => void snapshot(true) },
              { label: '이 종목 그림 모두 지우기', icon: 'trash', danger: true, run: () => void clearAll() },
            ];
  return (
    <Pop anchor={{ x: m.x, y: m.y }} onClose={close} key={`${m.x},${m.y},${id}`}>
      <Menu items={items} close={close} />
    </Pop>
  );
}
/** 서버에 없는 그림이 이 기기에 남아 있을 때 */
export function Orphans() {
  const o = docs.orphans.value;
  if (!o.length) return null;
  const n = o.filter((d) => d.kind === 'drawing').length;
  return (
    <Dialog
      title="이 기기에만 남은 자료"
      onClose={() => docs.dropOrphans()}
      foot={
        <>
          <Btn kind="line" onClick={() => docs.dropOrphans()}>
            그대로 두기
          </Btn>
          <Btn
            kind="fill"
            onClick={() => {
              docs.adoptOrphans();
              toast('서버에 되살렸습니다', 'good');
            }}
          >
            되살리기
          </Btn>
        </>
      }
    >
      <p>
        서버의 자료가 예전 상태로 돌아간 것 같습니다. 이 기기에는 서버에 없는 {n ? `그림 ${n}개` : `자료 ${o.length}개`}
        가 남아 있습니다. 되살리면 서버에 다시 저장합니다.
      </p>
    </Dialog>
  );
}
/** 다른 기기에서 처음 열었을 때 */
export function Locked() {
  const [c, set] = useState(''),
    [e, setE] = useState(''),
    [b, setB] = useState(false),
    go = async () => {
      setB(true);
      setE('');
      try {
        await api('pair', {
          body: {
            code: c,
            name: /iPhone/.test(navigator.userAgent)
              ? '아이폰'
              : /iPad/.test(navigator.userAgent)
                ? '아이패드'
                : /Android/.test(navigator.userAgent)
                  ? '안드로이드 휴대폰'
                  : '다른 컴퓨터',
          },
        });
        connect();
        location.reload();
      } catch (x) {
        setE((x as Error).message);
      }
      setB(false);
    };
  return (
    <div class="locked">
      <form
        onSubmit={(x) => {
          x.preventDefault();
          void go();
        }}
      >
        <Icon n="logo" s={36} />
        <h1>이 기기를 연결합니다</h1>
        <p>컴퓨터의 Fibo에서 설정, 휴대폰, "연결 코드 만들기"를 누르면 나오는 8자리 숫자를 넣으세요.</p>
        <input
          class="input codein n"
          inputMode="numeric"
          autocomplete="one-time-code"
          aria-label="연결 코드"
          value={c}
          autofocus
          onInput={(x) => {
            const v = x.currentTarget.value.replace(/\D/g, '').slice(0, 8);
            set(v);
            x.currentTarget.value = v.replace(/(\d{4})(?=\d)/, '$1 ');
          }}
          placeholder="0000 0000"
        />
        {e && (
          <p class="bad" role="alert">
            {e}
          </p>
        )}
        <Btn kind="fill" type="submit" disabled={c.length < 8 || b} onClick={() => void go()}>
          연결하기
        </Btn>
      </form>
    </div>
  );
}
/** 처음 한 번만 보이는 안내. 세 가지만 말한다. */
export function Tour() {
  const s = settings.value;
  if (s.seenHelp || !docs.ready.value) return null;
  const done = () => setSetting({ seenHelp: true });
  return (
    <div class="tour" role="note">
      <b>TradingView에서 옮겨 오기</b>
      <p>{kb('TradingView 차트에서 그림을 고르고 Ctrl+C, 여기서 Ctrl+V. 같은 자리에 그대로 들어옵니다.')}</p>
      {!PHONE && (
        <>
          <b>종목 바꾸기</b>
          <p>아무 데서나 종목 이름을 바로 치면 됩니다. 한글 초성도 됩니다.</p>
          <b>선 긋기</b>
          <p>
            왼쪽 도구의 오른쪽 아래 세모를 누르면 다른 도구가 나옵니다.{' '}
            {kb('Ctrl을 누르면 자석이 잠시 켜지고, Shift를 누르면 수평이 됩니다.')}
          </p>
        </>
      )}
      <div>
        <Btn kind="fill" onClick={done}>
          시작하기
        </Btn>
        {!PHONE && (
          <Btn
            onClick={() => {
              done();
              dialog.value = { k: 'help' };
            }}
          >
            단축키 보기
          </Btn>
        )}
      </div>
    </div>
  );
}
