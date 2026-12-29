import '@fontsource/ibm-plex-sans-kr/400.css';
import '@fontsource/ibm-plex-sans-kr/500.css';
import '@fontsource/ibm-plex-sans-kr/600.css';
import './styles.css';
import { render } from 'preact';
import { Component, type ComponentChildren } from 'preact';
import { attachKeys } from './keys.ts';
import { PHONE, active, bare, dismiss, startApp, toasts } from './state/app.ts';
import * as docs from './state/docs.ts';
import { link } from './state/net.ts';
import * as tv from './state/tv.ts';
import { FootBar, ToolRail, TopBar } from './ui/bars.tsx';
import { Bottom } from './ui/bottom.tsx';
import { Grid } from './ui/chartview.tsx';
import { Dialogs } from './ui/dialogs.tsx';
import { Asking, Btn, Hint, cx } from './ui/kit.tsx';
import { Phone } from './ui/mobile.tsx';
import { ContextMenu, Locked, Orphans, Tour } from './ui/misc.tsx';
import { Panel } from './ui/panels.tsx';

/** 한 부분이 고장 나도 차트와 그림은 계속 쓸 수 있게 한다 */
class Guard extends Component<{ name: string; children: ComponentChildren }, { e: Error | null }> {
  state = { e: null as Error | null };
  static getDerivedStateFromError(e: Error) {
    return { e };
  }
  componentDidCatch(e: Error) {
    console.error(this.props.name, e);
  }
  render() {
    return this.state.e ? (
      <div class="crash" role="alert">
        <b>{this.props.name}에 문제가 생겼습니다</b>
        <p>그림과 설정은 안전합니다.</p>
        <Btn kind="line" onClick={() => this.setState({ e: null })}>
          다시 열기
        </Btn>
      </div>
    ) : (
      this.props.children
    );
  }
}

function Toasts() {
  return (
    <div class="toasts" role="status" aria-live="polite">
      {toasts.value.map((t) => (
        <div key={t.id} class={cx('toast', t.tone)}>
          <span>{t.text}</span>
          {t.action && (
            <button
              type="button"
              onClick={() => {
                t.action!.run();
                dismiss(t.id);
              }}
            >
              {t.action.label}
            </button>
          )}
          <Btn icon="close" aria-label="닫기" onClick={() => dismiss(t.id)} />
        </div>
      ))}
    </div>
  );
}
function App() {
  if (link.value === 'locked') return <Locked />;
  if (!docs.ready.value || !active.value)
    return (
      <div class="boot" role="status">
        {link.value === 'off' ? '서버를 기다리고 있습니다. 컴퓨터에서 Fibo가 켜져 있는지 확인해 주세요.' : ''}
      </div>
    );
  return (
    <>
      {PHONE ? (
        <Phone />
      ) : (
        <div class={cx('app', bare.value && 'bare')}>
          <Guard name="위 막대">
            <TopBar />
          </Guard>
          <Guard name="그리기 도구">
            <ToolRail />
          </Guard>
          <main>
            <Guard name="차트">
              <Grid />
            </Guard>
            <FootBar />
            <Guard name="아래 패널">
              <Bottom />
            </Guard>
          </main>
          <Guard name="옆 패널">
            <Panel />
          </Guard>
          {bare.value && (
            <button
              type="button"
              class="unbare"
              title="막대와 패널 다시 보기 (Esc)"
              onClick={() => (bare.value = false)}
            >
              돌아가기 <kbd>Esc</kbd>
            </button>
          )}
        </div>
      )}
      <Guard name="창">
        <Dialogs />
      </Guard>
      <ContextMenu />
      <Orphans />
      <Tour />
      <Toasts />
      <Asking />
      <Hint />
    </>
  );
}
attachKeys();
render(<App />, document.getElementById('app')!);
void Promise.all(['400', '500', '600'].map((w) => document.fonts.load(`${w} 12px "IBM Plex Sans KR"`, '0월'))).catch(
  () => {},
);
void startApp().then(tv.startPlacer);
if ('serviceWorker' in navigator && import.meta.env.PROD)
  void navigator.serviceWorker.register('/sw.js').catch(() => {});
import * as app from './state/app.ts';
import { TOOLS } from '../shared/drawing.ts';
import * as market from './state/market.ts';
/** 화면 시험과 문제 확인용 */
(window as any).fibo = { ...app, tv, docs, market, link, TOOLS };
