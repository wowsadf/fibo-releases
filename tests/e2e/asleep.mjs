/**
 * 꺼지거나 잠든 동안 지나간 알림을 실제 시세로 시험한다. 기준은 Binance에서 바로 받은 1분봉이다.
 * 잠든 것은 시험 서버의 프로세스를 실제로 멈췄다가 깨워서 흉내 낸다(Windows).
 */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { Store } from '../../server/store.ts';
import { server, wait } from './lib.mjs';

const S = 'BINANCE:BTCUSDT',
  H = { 'content-type': 'application/json', 'x-fibo': '1' },
  candles = async (from) => {
    const r = await fetch(
      `https://api.binance.com/api/v3/klines?symbol=BTCUSDT&interval=1m&startTime=${from}&limit=1000`,
    );
    return (await r.json()).map((k) => ({ t: k[0], h: +k[2], l: +k[3], c: +k[4] }));
  },
  /** 두 때 사이의 모든 체결 가격 */
  trades = async (from, to) => {
    const u = 'https://api.binance.com/api/v3/aggTrades?symbol=BTCUSDT&limit=1000',
      out = [];
    let q = `&startTime=${from}&endTime=${to}`;
    for (let i = 0; i < 40; i++) {
      const L = await (await fetch(u + q)).json();
      out.push(...L.filter((x) => x.T <= to).map((x) => +x.p));
      if (L.length < 1000 || L.at(-1).T > to) break;
      q = `&fromId=${L.at(-1).a + 1}`;
    }
    return out;
  },
  add = async (s, L) => {
    const r = await fetch(`${s.url}api/sync`, {
      method: 'POST',
      headers: H,
      body: JSON.stringify({
        ops: L.map((x) => ({
          op: crypto.randomUUID(),
          kind: 'alert',
          id: x.id,
          base: 0,
          body: { symbol: S, name: '', kind: 'price', op: 'cross', interval: '1', scale: 'lin', repeat: 'once', active: true, createdAt: Date.now(), ...x }, // prettier-ignore
        })),
      }),
    });
    assert.ok(r.ok, `저장 ${r.status}`);
  },
  fired = async (s) => (await (await fetch(`${s.url}api/fired`)).json()).items;

async function off() {
  const ago = Math.floor((Date.now() - 6 * 3600e3) / 60e3) * 60e3;
  let s = await server(8921);
  const data = s.data,
    K = (await candles(ago)).filter((k) => k.t >= ago),
    start = K[0].c,
    top = Math.max(...K.map((k) => k.h)),
    low = Math.min(...K.map((k) => k.l)),
    lines = { up: start + (top - start) * 0.6, down: start - (start - low) * 0.6, far: top * 1.05 };
  await add(
    s,
    Object.entries(lines).map(([id, price]) => ({ id, price })),
  );
  await s.stop();
  // 여섯 시간 전에 마지막으로 보고 꺼진 것으로 만든다
  const db = new Store(data);
  db.setKv(
    'alertState',
    Object.fromEntries(
      Object.entries(lines).map(([id, p]) => [id, { side: { p: Math.sign(start - p) }, checked: ago + 60e3 }]),
    ),
  );
  db.close();
  s = await server(8921, {}, data);
  for (let i = 0; i < 40 && (await fired(s)).length < 2; i++) await wait(500);
  await wait(1500);
  const F = await fired(s),
    want = (p) => K.slice(1).find((k) => (start < p ? k.h >= p : k.l <= p))?.t;
  await s.stop();
  for (const id of ['up', 'down']) {
    const f = F.filter((x) => x.alert === id);
    assert.equal(f.length, 1, `${id}: 한 번 울림`);
    assert.equal(f[0].at, want(lines[id]), `${id}: Binance 1분봉에서 처음 닿은 때와 같음`);
    assert.match(f[0].detail, /꺼지거나 잠들어/);
  }
  assert.ok(!F.some((f) => f.alert === 'far'), '닿지 않은 알림은 울리지 않음');
  return `꺼짐: 6시간 가운데 처음 닿은 때가 1분봉과 같음 (${new Date(want(lines.up)).toLocaleTimeString('ko-KR')}, ${new Date(want(lines.down)).toLocaleTimeString('ko-KR')})`;
}

async function asleep() {
  if (process.platform !== 'win32') return '잠듦: Windows에서만 시험함 (건너뜀)';
  const s = await server(8922),
    pid = Number(
      execFileSync('powershell.exe', [
        '-NoProfile',
        '-Command',
        '(Get-NetTCPConnection -LocalPort 8922 -State Listen)[0].OwningProcess',
      ]).toString(),
    ),
    nt = (f) =>
      execFileSync('powershell.exe', [
        '-NoProfile',
        '-Command',
        `$t=Add-Type -PassThru -Name N${f} -Namespace W -MemberDefinition '[DllImport("ntdll.dll")] public static extern int ${f}(IntPtr h);'; $p=[Diagnostics.Process]::GetProcessById(${pid}); exit $t::${f}($p.Handle)`,
      ]);
  try {
    const px = (await candles(Date.now() - 120e3)).at(-1).c;
    await add(
      s,
      Array.from({ length: 41 }, (_, i) => ({ id: 'g' + (i - 20), price: +(px + (i - 20) * 1.5).toFixed(2) })),
    );
    // 알림마다 가격이 어느 쪽인지 기억하게 둔다. 만든 그 1분 안의 일은 만들기 전인지 알 수 없으므로 다음 1분까지 기다린다
    await wait(6000);
    await wait(60e3 - (Date.now() % 60e3) + 4000);
    const before = new Set((await fired(s)).map((f) => f.alert)),
      t0 = Date.now();
    nt('NtSuspendProcess');
    await wait(66e3); // 1분 넘게 멈춰야 잠든 것으로 본다
    nt('NtResumeProcess');
    const t1 = Date.now();
    await wait(3000);
    const P = await trades(t0 + 1000, t1 - 1000),
      [low, high] = [Math.min(...P), Math.max(...P)],
      // 잠든 동안의 체결이 넘나든 선은 하나도 빠짐없이 울려야 한다
      must = Array.from({ length: 41 }, (_, i) => i - 20).filter((i) => {
        const p = +(px + i * 1.5).toFixed(2);
        return !before.has('g' + i) && low < p && high > p;
      });
    assert.ok(must.length, `잠든 동안 가격이 선을 지나지 않아 확인하지 못함 (${low}~${high}). 다시 돌려야 한다`);
    // 첫 시도가 막히면 30초 뒤에 다시 받는다. 늦는 것과 놓치는 것을 나눠 본다
    let F, lost;
    for (;;) {
      F = (await fired(s)).filter((f) => !before.has(f.alert));
      const got = new Set(F.map((f) => f.alert));
      lost = must.filter((i) => !got.has('g' + i));
      if (!lost.length || Date.now() - t1 > 75e3) break;
      await wait(500);
    }
    const took = Math.round((Date.now() - t1) / 1000),
      late = F.filter((f) => /꺼지거나 잠들어/.test(f.detail));
    assert.deepEqual(lost, [], `잠든 동안 지나간 선을 놓치지 않음 (${took}초 기다림)`);
    assert.equal(new Set(F.map((f) => f.alert)).size, F.length, '두 번 울리지 않음');
    return `잠듦: ${Math.round((t1 - t0) / 1000)}초 멈춘 동안 지나간 선 ${must.length}개를 모두 알림 (체결 ${P.length}건과 비교, 되짚어 울린 것 ${late.length}개, 깨어난 뒤 ${took}초 안에)`;
  } finally {
    try {
      nt('NtResumeProcess');
    } catch {
      /* 이미 깨어 있다 */
    }
    await s.stop();
  }
}
const R = await Promise.allSettled([off(), asleep()]);
for (const r of R) console.log(r.status === 'fulfilled' ? `통과  ${r.value}` : `실패  ${r.reason.stack}`);
process.exit(R.some((r) => r.status === 'rejected') ? 1 : 0);
