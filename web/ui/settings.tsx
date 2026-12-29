import { kb } from '../keyname.ts';
import { useEffect, useRef, useState } from 'preact/hooks';
import { boot, dialog, setSetting, settings, startTour, toast } from '../state/app.ts';
import * as docs from '../state/docs.ts';
import { ago } from '../state/market.ts';
import { api, link } from '../state/net.ts';
import { TZS } from './bars.tsx';
import { qr } from './qr.ts';
import { Btn, Dialog, Row, Seg, Select, Switch, Text, clock, confirmBox, cx } from './kit.tsx';

const TABS = [
  ['view', '화면'],
  ['chart', '차트'],
  ['notify', '알림'],
  ['devices', '휴대폰'],
  ['backup', '백업'],
  ['app', '열고 닫기'],
  ['status', '상태'],
] as const;
export function SettingsBox({ tab: t0 }: { tab?: string }) {
  const [tab, set] = useState(t0 ?? 'view');
  return (
    <Dialog title="설정" wide class="settings" onClose={() => (dialog.value = null)}>
      <div class="sg">
        <nav class="snav" role="tablist">
          {TABS.map(([k, n]) => (
            <button
              type="button"
              role="tab"
              aria-selected={k === tab}
              class={cx(k === tab && 'on')}
              onClick={() => set(k)}
            >
              {n}
            </button>
          ))}
        </nav>
        <div class="sbody">
          {tab === 'view' ? (
            <View />
          ) : tab === 'chart' ? (
            <ChartTab />
          ) : tab === 'notify' ? (
            <Notify />
          ) : tab === 'devices' ? (
            <Devices />
          ) : tab === 'backup' ? (
            <Backup />
          ) : tab === 'app' ? (
            <>
              <Update />
              <Program />
            </>
          ) : (
            <Status />
          )}
        </div>
      </div>
    </Dialog>
  );
}
function View() {
  const s = settings.value;
  return (
    <>
      <Row label="밝기">
        <Seg
          v={s.theme}
          label="밝기"
          set={(theme) => setSetting({ theme })}
          items={[
            ['system', '기기 설정대로'],
            ['light', '밝게'],
            ['dark', '어둡게'],
          ]}
        />
      </Row>
      <Row label="봉 색" help="그림 강조는 봉을 무채색으로 두어 그린 선이 돋보입니다">
        <Seg
          v={s.candles}
          label="봉 색"
          set={(candles) => setSetting({ candles })}
          items={[
            ['basic', '초록 오름, 빨강 내림'],
            ['korean', '빨강 오름, 파랑 내림'],
            ['mono', '그림 강조'],
          ]}
        />
      </Row>
      <Row label="소리" help="알림이 울릴 때">
        <Switch label="소리" on={s.sound} set={(sound) => setSetting({ sound })} />
      </Row>
      <Row label="처음 안내">
        <Btn
          kind="line"
          onClick={() => {
            dialog.value = null;
            startTour();
          }}
        >
          다시 보기
        </Btn>
      </Row>
    </>
  );
}
function ChartTab() {
  const s = settings.value,
    S = (k: 'grid' | 'countdown' | 'marks' | 'sessions' | 'extremes', label: string, help?: string) => (
      <Row label={label} help={help}>
        <Switch label={label} on={s[k]} set={(v) => setSetting({ [k]: v })} />
      </Row>
    );
  return (
    <>
      {S('grid', '격자선')}
      {S('countdown', '봉 마감까지 남은 시간', '현재가 아래에 보입니다')}
      {S('marks', '배당과 분할 표시', '시간축 위에 작게 보입니다')}
      {S('sessions', '날짜 구분선', '분봉에서 하루가 바뀌는 곳')}
      {S('extremes', '화면 안 최고가와 최저가')}
      <Row label="시간대" help="분봉의 시간축과 십자선에 씁니다. 일봉보다 긴 봉은 거래소의 날짜를 그대로 씁니다">
        <Select label="시간대" v={s.tz} set={(tz) => setSetting({ tz })} items={TZS} />
      </Row>
      <Row label="자석" help={kb('그릴 때 시고저종에 붙습니다. 그리는 동안 Ctrl을 누르면 잠시 반대로 합니다')}>
        <Seg
          label="자석"
          v={s.magnet}
          set={(magnet) => setSetting({ magnet })}
          items={[
            ['off', '끄기'],
            ['weak', '약하게'],
            ['strong', '강하게'],
          ]}
        />
      </Row>
      <Row label="도구 기본 모양" help="저장해 둔 색과 굵기를 모두 처음 상태로 돌립니다">
        <Btn
          kind="line"
          onClick={() => {
            setSetting({ styles: {} });
            toast('기본 모양으로 돌렸습니다', 'good');
          }}
        >
          처음 상태로
        </Btn>
      </Row>
    </>
  );
}
/** 휴대폰의 ntfy 앱과 잇는다. 주제는 사용자가 누를 때 이 컴퓨터의 화면에만 보인다 */
function Ntfy({ on }: { on: boolean }) {
  const [t, set] = useState(''),
    ref = useRef<HTMLCanvasElement>(null),
    get = () =>
      void api('ntfy', { body: {} })
        .then((r) => {
          set(r.topic);
          if (boot.value) boot.value = { ...boot.value, channels: { ...boot.value.channels, ntfy: true } };
        })
        .catch((e) => toast((e as Error).message, 'bad'));
  useEffect(() => {
    if (t && ref.current) qr(ref.current, `ntfy://ntfy.sh/${t}?display=Fibo`);
  }, [t]);
  return (
    <>
      <Row label="휴대폰 (ntfy)" help="무료이고 가입하지 않아도 되는 알림 앱입니다">
        {on && <span class="good">연결됨</span>}
        <Btn kind="line" onClick={() => (t ? set('') : get())}>
          {t ? '접기' : on ? '다시 보기' : '연결하기'}
        </Btn>
      </Row>
      {t && (
        <div class="pairbox">
          <canvas ref={ref} />
          <ol class="steps">
            <li>휴대폰에 ntfy 앱을 설치합니다. 앱 스토어와 플레이 스토어에서 ntfy를 찾으면 됩니다.</li>
            <li>
              안드로이드는 이 그림을 카메라로 비춥니다. 아이폰은 앱에서 +를 누르고 주제에 <b class="sel">{t}</b>를
              넣습니다.
            </li>
            <li>아래의 "알림 보내 보기"를 눌러 휴대폰에 오는지 봅니다.</li>
          </ol>
        </div>
      )}
    </>
  );
}
const GAS = 'https://script.google.com/home/projects/create';
/** 컴퓨터가 꺼진 동안의 알림: 내 구글 계정의 스크립트가 대신 본다 */
function Away() {
  const [s, set] = useState<any>(null),
    [open, setOpen] = useState(false),
    [url, setUrl] = useState(''),
    [busy, setBusy] = useState(''),
    [err, setErr] = useState(''),
    [r, setR] = useState<any>(null),
    load = () =>
      void api('cloud')
        .then(set)
        .catch(() => {});
  useEffect(() => {
    load();
    const t = setInterval(load, 10000);
    return () => clearInterval(t);
  }, []);
  const run = async (what: string, body: object) => {
    setBusy(what);
    setErr('');
    setR(null);
    try {
      const x = await api('cloud', { body, timeout: 150e3 });
      if (x.feeds) setR(x);
      setOpen(false);
    } catch (e) {
      setErr((e as Error).message);
    }
    setBusy('');
    load();
  };
  const copy = async () => {
    try {
      await navigator.clipboard.writeText((await api('cloud/code')).code);
      toast('스크립트를 복사했습니다', 'good');
    } catch {
      toast('복사하지 못했습니다. cloud 폴더의 fibo-alerts.js를 열어 복사해 주세요', 'bad');
    }
  };
  if (!s) return null;
  const bad = r?.feeds?.filter((f: any) => !f.ok) ?? [],
    // 같은 종목을 한 곳에서라도 받으면 볼 수 있다
    blind = [...new Set<string>((r?.feeds ?? []).map((f: any) => f.n.split(' ')[0]))].filter(
      (n) => !r.feeds.some((f: any) => f.ok && f.n.startsWith(n + ' ')),
    );
  return (
    <>
      <div class="mh">컴퓨터가 꺼져 있을 때</div>
      {!s.on ? (
        <Row label="대신 지켜보기" help="내 구글 계정의 무료 스크립트가 1분마다 시세를 보고 휴대폰으로 알립니다">
          {s.local ? (
            <Btn kind="line" onClick={() => setOpen(!open)}>
              {open ? '접기' : '켜는 방법'}
            </Btn>
          ) : (
            <span class="mute">컴퓨터에서 켤 수 있습니다</span>
          )}
        </Row>
      ) : (
        <>
          <Row
            label="대신 지켜보기"
            help={
              s.error
                ? s.error
                : `알림 ${s.covered}개를 맡겨 두었습니다${s.lastRun ? `. 마지막으로 대신 본 때는 ${ago(clock.value - s.lastRun)}` : ''}`
            }
          >
            <span class={s.error ? 'warn' : 'good'}>{s.error ? '연결 안 됨' : '켜짐'}</span>
          </Row>
          {s.skipped.length > 0 && (
            <details class="skip">
              <summary>컴퓨터가 켜져 있을 때만 볼 수 있는 알림 {s.skipped.length}개</summary>
              {s.skipped.map((x: any) => (
                <p class="mute">
                  {x.symbol}: {x.why}
                </p>
              ))}
            </details>
          )}
          <Row label="메일로도 받기" help="휴대폰 앱을 잇지 않았으면 언제나 메일로 보냅니다">
            <Switch label="메일로도 받기" on={s.mail} set={(on) => void run('mail', { do: 'mail', on })} />
          </Row>
          {s.local && (
            <Row label="확인" help="구글에서 시세가 받아지는지, 휴대폰까지 가는지 실제로 해 봅니다">
              <span class="two">
                <Btn kind="line" disabled={!!busy} onClick={() => void run('test', { do: 'test' })}>
                  {busy === 'test' ? '확인하는 중' : '시험해 보기'}
                </Btn>
                <Btn
                  kind="line"
                  disabled={!!busy}
                  onClick={async () => {
                    if (
                      await confirmBox(
                        '대신 지켜보기 끄기',
                        '구글 스크립트에 맡긴 알림과 상태를 지웁니다. 이 컴퓨터의 알림과 그림은 그대로입니다.',
                        '끄기',
                      )
                    )
                      void run('off', { do: 'off' });
                  }}
                >
                  끄기
                </Btn>
              </span>
            </Row>
          )}
        </>
      )}
      {open && !s.on && (
        <div class="away">
          <ol class="steps">
            <li>
              <Btn kind="line" icon="copy" label="스크립트 복사" onClick={() => void copy()} />
              <a class="btn line" href={GAS} target="_blank" rel="noreferrer">
                구글 스크립트 새로 만들기
              </a>
            </li>
            <li>{kb('열린 화면의 편집기에 있는 글을 모두 지우고 붙여넣은 뒤 Ctrl+S로 저장합니다.')}</li>
            <li>오른쪽 위 "배포", "새 배포"를 누르고, 톱니바퀴에서 "웹 앱"을 고릅니다.</li>
            <li>
              "액세스 권한이 있는 사용자"를 <b>모든 사용자</b>로 바꾸고 "배포"를 누릅니다.
            </li>
            <li>
              "액세스 승인"에서 내 계정을 고릅니다. 확인하지 않은 앱이라고 나오면 "고급"을 눌러 계속합니다. 방금 직접
              붙여넣은 내 스크립트라서 그렇습니다.
            </li>
            <li>나온 "웹 앱" 주소를 복사해 아래에 넣습니다.</li>
          </ol>
          <div class="mh">웹 앱 주소</div>
          <div class="wide">
            <Text v={url} set={setUrl} ph="https://script.google.com/macros/s/…/exec" label="웹 앱 주소" />
          </div>
          <p class="mute">
            켜면 알림의 이름과 가격, 휴대폰 알림 주소가 내 구글 계정의 스크립트에 저장됩니다. 관심종목과 그림 자체는
            보내지 않습니다. 돈은 들지 않고 카드도 필요 없습니다.
          </p>
          <Btn kind="fill" disabled={!!busy || !url.trim()} onClick={() => void run('connect', { do: 'connect', url })}>
            {busy === 'connect' ? '연결하고 시험하는 중' : '연결하기'}
          </Btn>
        </div>
      )}
      {err && <p class="bad">{err}</p>}
      {r && (
        <>
          <p class={r.sent ? 'good' : 'warn'}>
            {!r.sent
              ? `시험 알림을 보내지 못했습니다. ${r.why ?? ''}`
              : r.mailed && r.why
                ? `휴대폰 앱으로는 보내지 못해 메일로 보냈습니다 (${r.why}). 메일이 왔는지 봐 주세요.`
                : `시험 알림을 ${r.mailed ? '메일로 ' : ''}보냈습니다. 왔는지 봐 주세요.`}
          </p>
          {blind.length > 0 ? (
            <p class="warn">
              {blind.join(', ')}의 시세를 구글에서 받지 못했습니다. 이 종목은 컴퓨터가 켜져 있을 때만 알려 드립니다.
            </p>
          ) : (
            <p class="good">구글에서도 시세가 받아집니다.</p>
          )}
          {bad.length > 0 && !blind.length && (
            <p class="mute">막힌 곳이 있어 다른 곳으로 봅니다: {bad.map((f: any) => `${f.n} (${f.why})`).join(', ')}</p>
          )}
        </>
      )}
    </>
  );
}
function Notify() {
  const b = boot.value,
    [r, set] = useState<any[] | null>(null),
    c = b?.channels ?? {};
  return (
    <>
      <p class="lead">창을 닫아도 Fibo가 뒤에서 켜져 있으면 알림을 확인합니다.</p>
      <Row label="이 컴퓨터">
        <span class={cx(c.toast ? 'good' : 'mute')}>{c.toast ? '켜짐' : '꺼짐'}</span>
      </Row>
      {b?.local ? (
        <Ntfy on={!!c.ntfy} />
      ) : (
        <Row label="휴대폰 (ntfy)">
          <span class={cx(c.ntfy ? 'good' : 'mute')}>{c.ntfy ? '연결됨' : '컴퓨터에서 연결할 수 있습니다'}</span>
        </Row>
      )}
      {c.telegram && (
        <Row label="텔레그램">
          <span class="good">연결됨</span>
        </Row>
      )}
      <Row label="시험">
        <Btn
          kind="line"
          onClick={() =>
            void api('notify-test', { body: {} })
              .then((x) => set(x.results))
              .catch((e) => toast((e as Error).message, 'bad'))
          }
        >
          알림 보내 보기
        </Btn>
      </Row>
      {r?.map((x) => (
        <p class={x.ok ? 'good' : 'warn'}>
          {x.channel}: {x.ok ? '보냈습니다' : `실패했습니다. ${x.error}`}
        </p>
      ))}
      <Away />
    </>
  );
}
function Devices() {
  const [L, set] = useState<any>(null),
    [c, setC] = useState<any>(null),
    load = () =>
      void api('devices')
        .then(set)
        .catch((e) => toast((e as Error).message, 'bad'));
  useEffect(load, []);
  const lan = (on: boolean) =>
    api('lan', { body: { on } })
      .then(() => setC(null))
      .catch((e) => toast((e as Error).message, 'bad'))
      .finally(load);
  const left = c ? Math.max(0, Math.round((c.until - clock.value) / 60000)) : 0,
    url = c?.urls?.[0]?.url,
    ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    if (url && ref.current) qr(ref.current, url);
  }, [url]);
  return (
    <>
      {boot.value?.local ? (
        <>
          <Row
            label="휴대폰에서 쓰기"
            help={
              L?.fixed
                ? '.env의 FIBO_HOST로 켜 두었습니다'
                : '켜면 같은 와이파이의 기기가 들어올 수 있습니다. 코드로 연결한 기기에만 차트가 열립니다'
            }
          >
            <Switch label="휴대폰에서 쓰기" on={!!L?.lan} set={(on) => void lan(on)} />
          </Row>
          {L?.error && <p class="warn">{L.error}</p>}
          {L?.lan && !L.urls.length && <p class="warn">와이파이나 유선 연결을 찾지 못했습니다.</p>}
          {L?.lan && L.urls.length > 0 && (
            <>
              <Row label="새 기기 연결" help="코드는 10분 동안 한 번만 쓸 수 있습니다">
                <Btn
                  kind="fill"
                  onClick={() =>
                    void api('pair/code', { body: {} })
                      .then(setC)
                      .catch((e) => toast((e as Error).message, 'bad'))
                  }
                >
                  연결 코드 만들기
                </Btn>
              </Row>
              {c && (
                <div class="pairbox">
                  {url && <canvas ref={ref} class="qr" aria-label="주소 QR 코드" />}
                  <div>
                    <b class="paircode n">
                      {c.code.slice(0, 4)} {c.code.slice(4)}
                    </b>
                    <p>휴대폰에서 QR을 찍거나 아래 주소를 열고 이 코드를 넣으세요. {left}분 남았습니다.</p>
                    {c.urls.map((u: { url: string; far: boolean }) => (
                      <p class="n" key={u.url}>
                        {u.url}
                        {u.far && ' (Tailscale, 집 밖에서도)'}
                      </p>
                    ))}
                  </div>
                </div>
              )}
              <p class="mute">
                휴대폰에서 열리지 않으면 이 컴퓨터의 방화벽이 막은 것일 수 있습니다. 설명서의 &quot;휴대폰에서
                쓰기&quot;를 보세요.
              </p>
            </>
          )}
        </>
      ) : (
        <p class="lead">새 기기는 컴퓨터 화면에서 연결할 수 있습니다.</p>
      )}
      {L?.items?.length > 0 && (
        <>
          <div class="mh">연결된 기기</div>
          {L.items.map((d: any) => (
            <div class="dr">
              <span class="dn1">
                <b>{d.name}</b>
                <small>{ago(clock.value - d.seen)} 접속</small>
              </span>
              {boot.value?.local && (
                <Btn
                  kind="line"
                  onClick={async () => {
                    if (
                      await confirmBox(
                        '기기 연결 끊기',
                        `${d.name}에서 다시 쓰려면 새 코드가 필요합니다.`,
                        '끊기',
                        true,
                      )
                    ) {
                      await api('devices/remove', { body: { id: d.id } });
                      load();
                    }
                  }}
                >
                  연결 끊기
                </Btn>
              )}
            </div>
          ))}
        </>
      )}
    </>
  );
}
function Backup() {
  const [B, set] = useState<any>(null),
    f = useRef<HTMLInputElement>(null),
    [plan, setPlan] = useState<{ file: string; name: string; r: any } | null>(null),
    [busy, setBusy] = useState(false),
    load = () =>
      void api('backups')
        .then(set)
        .catch(() => {});
  useEffect(load, []);
  const n = (k: any) => docs.list(k).length;
  const pick = async (file: File) => {
      try {
        const t = await file.text(),
          j = JSON.parse(t);
        setPlan({ file: t, name: file.name, r: await api('restore?mode=merge&dry=1', { body: j }) });
      } catch (e) {
        toast(
          e instanceof SyntaxError ? '백업 파일이 아니거나 손상됐습니다' : (e as Error).message,
          'bad',
          undefined,
          8000,
        );
      }
    },
    go = async (mode: string) => {
      if (
        mode === 'replace' &&
        !(await confirmBox(
          '파일 내용으로 바꾸기',
          '지금 있는 그림과 설정을 파일 내용으로 바꿉니다. 바꾸기 직전 상태는 자동으로 백업합니다.',
          '바꾸기',
          true,
        ))
      )
        return;
      setBusy(true);
      try {
        const r = await api(`restore?mode=${mode}`, { body: JSON.parse(plan!.file) });
        toast(`복원했습니다. 새로 ${r.add}개, 고침 ${r.update}개${r.remove ? `, 지움 ${r.remove}개` : ''}`, 'good');
        setPlan(null);
        load();
      } catch (e) {
        toast((e as Error).message, 'bad');
      }
      setBusy(false);
    };
  return (
    <>
      <dl class="sum">
        <dt>그림</dt>
        <dd class="n">{n('drawing')}</dd>
        <dt>알림</dt>
        <dd class="n">{n('alert')}</dd>
        <dt>관심목록</dt>
        <dd class="n">{n('watchlist') || 1}</dd>
        <dt>스크립트</dt>
        <dd class="n">{n('script')}</dd>
      </dl>
      {docs.pending.value > 0 && (
        <p class="warn">
          아직 서버에 올리지 못한 변경이 {docs.pending.value}개 있습니다. 이 기기에 안전하게 있고, 연결되면 올립니다.
        </p>
      )}
      <Row label="파일로 저장" help="그림, 알림, 설정, 스크립트가 모두 들어갑니다">
        <a class="btn fill" href="/api/backup" download>
          백업 파일 받기
        </a>
      </Row>
      <Row label="파일에서 되살리기" help="합치기는 더 새것을 남기므로 그림을 잃지 않습니다">
        <Btn kind="line" onClick={() => f.current?.click()}>
          파일 고르기
        </Btn>
        <input
          ref={f}
          type="file"
          accept=".json,application/json"
          hidden
          onChange={(e) => {
            const x = e.currentTarget.files?.[0];
            if (x) void pick(x);
            e.currentTarget.value = '';
          }}
        />
      </Row>
      {plan && (
        <div class="plan">
          <b>{plan.name}</b>
          <p>
            합치면 새로 들어올 것 {plan.r.add}개, 더 새것으로 고칠 것 {plan.r.update}개, 그대로 둘 것 {plan.r.keep}개
          </p>
          <div>
            <Btn kind="fill" disabled={busy} onClick={() => void go('merge')}>
              합치기
            </Btn>
            <Btn kind="line" disabled={busy} onClick={() => void go('replace')}>
              파일 내용으로 바꾸기
            </Btn>
            <Btn onClick={() => setPlan(null)}>그만두기</Btn>
          </div>
        </div>
      )}
      <div class="mh">자동 백업</div>
      <Row
        label={B?.last ? `마지막 백업 ${ago(clock.value - B.last)}` : '아직 없음'}
        help={B ? `${B.items.length}개 보관, ${B.folder}${B.mirror ? ', 두 번째 위치에도 저장' : ''}` : ''}
      >
        <Btn
          kind="line"
          onClick={() =>
            void api('backup-now', { body: {} })
              .then(() => {
                toast('백업했습니다', 'good');
                load();
              })
              .catch((e) => toast((e as Error).message, 'bad'))
          }
        >
          지금 백업
        </Btn>
      </Row>
    </>
  );
}
/** 바탕화면 아이콘, 함께 시작, 끄기 */
function Update() {
  const [busy, setBusy] = useState(false),
    [ready, setReady] = useState('');
  if (!boot.value?.managed) return null;
  const apply = async (file: File) => {
    setBusy(true);
    try {
      const r = await fetch('/api/update', { method: 'POST', headers: { 'x-fibo': '1' }, body: file });
      const j = await r.json();
      if (!r.ok) throw Error(j.error);
      setReady(j.version);
    } catch (e) {
      toast((e as Error).message, 'bad');
    } finally {
      setBusy(false);
    }
  };
  return (
    <Row
      label={'Fibo ' + boot.value?.version}
      help="새 버전을 스스로 받아 두고, 창을 닫아 두면 저절로 바뀝니다. 직접 받은 .fibo 파일도 설치할 수 있습니다."
    >
      {ready ? (
        <Btn
          kind="line"
          disabled={busy || !!docs.pending.value || !!docs.saveError.value}
          onClick={() => {
            setBusy(true);
            void api('app', { body: { do: 'restart' } })
              .then(() => toast('다시 켜고 있습니다. 연결되면 새로 고침을 눌러 주세요', 'good'))
              .catch((e) => {
                setBusy(false);
                toast(e.message, 'bad');
              });
          }}
        >
          {ready} 적용하고 다시 켜기
        </Btn>
      ) : (
        <input
          type="file"
          accept=".fibo"
          aria-label="업데이트 파일"
          style={{ maxWidth: '180px' }}
          disabled={busy}
          onChange={(e) => {
            const x = e.currentTarget.files?.[0];
            if (x) void apply(x);
            e.currentTarget.value = '';
          }}
        />
      )}
    </Row>
  );
}
function Program() {
  const [a, set] = useState<any>(null),
    [busy, setBusy] = useState(''),
    load = () =>
      void api('app')
        .then(set)
        .catch(() => set({ win: false })),
    run = (body: object, done?: string) => {
      setBusy(JSON.stringify(body));
      void api('app', { body })
        .then(() => {
          if (done) toast(done, 'good');
          load();
        })
        .catch((e) => toast((e as Error).message, 'bad'))
        .finally(() => setBusy(''));
    };
  useEffect(load, []);
  if (!a) return <p class="mute">확인하는 중</p>;
  if (a.mac)
    return (
      <>
        <p class="mute">
          {a.background
            ? '창을 닫아도 알림을 확인합니다. 응용 프로그램의 Fibo를 Dock에 추가할 수 있습니다.'
            : '터미널 창을 닫으면 알림 확인이 멈춥니다.'}
        </p>
        <Row label="따로 뜨는 창으로 열기" help="Chrome 또는 Edge가 있어야 합니다.">
          <Switch label="따로 뜨는 창으로 열기" on={a.window} set={(on) => run({ do: 'window', on })} />
        </Row>
        <Row label="Fibo 종료" help="종료하면 이 Mac에서 알림을 확인하지 않습니다.">
          <Btn kind="line" onClick={() => run({ do: 'quit' }, 'Fibo를 껐습니다')}>
            끄기
          </Btn>
        </Row>
      </>
    );
  if (!a.win)
    return <p class="mute">여기의 설정은 Fibo가 켜져 있는 Windows 컴퓨터에서 열었을 때만 바꿀 수 있습니다.</p>;
  return (
    <>
      <p class="mute">
        {a.background
          ? '창을 닫아도 Fibo는 뒤에서 계속 돌며 알림을 확인합니다. 시계 옆의 Fibo 아이콘을 누르면 다시 열립니다.'
          : '지금은 명령창에서 켠 상태라, 그 창을 닫으면 알림도 멈춥니다. 바탕화면 아이콘으로 켜면 뒤에서 계속 돕니다.'}
      </p>
      <Row label="바탕화면 아이콘" help={a.icon ? '바탕화면에 있습니다' : '두 번 누르면 바로 열립니다'}>
        <Btn kind="line" disabled={!!busy} onClick={() => run({ do: 'icon' }, '바탕화면에 Fibo 아이콘을 만들었습니다')}>
          {a.icon ? '다시 만들기' : '만들기'}
        </Btn>
      </Row>
      <Row label="컴퓨터를 켤 때 함께 시작" help="창은 열지 않고 뒤에서 켜져 알림을 확인합니다">
        <Switch label="컴퓨터를 켤 때 함께 시작" on={a.start} set={(on) => run({ do: 'start', on })} />
      </Row>
      <Row label="따로 뜨는 창으로 열기" help="브라우저 탭 대신 주소창이 없는 창으로 엽니다">
        <Switch label="따로 뜨는 창으로 열기" on={a.window} set={(on) => run({ do: 'window', on })} />
      </Row>
      <Row label="Fibo 끄기" help="끄면 이 컴퓨터에서는 알림을 확인하지 않습니다">
        <span class="two">
          <Btn kind="line" onClick={() => run({ do: 'restart' }, '다시 켜고 있습니다')}>
            다시 켜기
          </Btn>
          <Btn kind="line" onClick={() => run({ do: 'quit' }, 'Fibo를 껐습니다. 이 창은 닫아도 됩니다')}>
            끄기
          </Btn>
        </span>
      </Row>
    </>
  );
}
function Status() {
  const [s, set] = useState<any>(null),
    b = boot.value;
  useEffect(() => {
    const f = () =>
      void api('status')
        .then(set)
        .catch(() => set(null));
    f();
    const t = setInterval(f, 5000);
    return () => clearInterval(t);
  }, []);
  return (
    <>
      <Row label="서버">
        <span class={link.value === 'on' ? 'good' : 'warn'}>
          {link.value === 'on' ? `연결됨, 버전 ${b?.version ?? ''}` : '끊김'}
        </span>
      </Row>
      {s?.streams?.map((x: any) => (
        <Row label={x.name}>
          <span class={x.connected ? 'good' : 'warn'}>{x.connected ? '연결됨' : '다시 연결 중'}</span>
        </Row>
      ))}
      <div class="mh">자료 공급원</div>
      {s?.sources?.map((x: any) => (
        <Row label={x.name} help={x.pausedUntil ? x.error : undefined}>
          <span class={cx(x.pausedUntil ? 'warn' : 'mute')}>
            {x.pausedUntil
              ? '잠시 쉬는 중'
              : x.lastOk
                ? `정상, ${ago(clock.value - x.lastOk)}`
                : x.error
                  ? '응답 없음'
                  : ''}
          </span>
        </Row>
      ))}
      <p class="mute">
        Yahoo와 네이버 시세는 공식으로 제공되는 통로가 아니라서 예고 없이 멈출 수 있습니다. 멈추면 여기와 차트에 바로
        표시합니다.
      </p>
    </>
  );
}
