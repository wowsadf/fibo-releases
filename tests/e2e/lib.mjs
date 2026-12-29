import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { chromium } from 'playwright-core';
import { tmp } from '../tmp.ts';

export const root = path.resolve(import.meta.dirname, '../..');
/** 받아 둔 시세를 시험 서버들이 나눠 쓰게 한다. 시험할 때마다 바깥 서비스에 같은 자료를 여러 번 묻지 않는다. */
function warmCache() {
  const from = path.join(root, '.cache/dev-data/cache.db'),
    to = path.join(root, '.cache/seed-cache.db');
  if (!fs.existsSync(from)) return null;
  if (fs.existsSync(to) && Date.now() - fs.statSync(to).mtimeMs < 2 * 36e5) return to;
  const tmp = `${to}.${process.pid}`,
    db = new DatabaseSync(from);
  // 여러 시험이 함께 시작하면 같은 때에 사본을 만든다. 기다렸다 만들고, 먼저 만든 것이 있으면 그것을 쓴다
  db.exec('PRAGMA busy_timeout=20000');
  db.exec(`VACUUM INTO '${tmp.replaceAll('\\', '/').replaceAll("'", "''")}'`);
  db.close();
  // "처음 여는 종목"으로 시험하는 것들은 늘 비워 둔다
  const seed = new DatabaseSync(tmp),
    gone = "('US:ZTS','US:MDLZ','US:HSY')";
  seed.exec(`DELETE FROM bars WHERE s IN (SELECT id FROM series WHERE symbol IN ${gone});
    DELETE FROM series WHERE symbol IN ${gone}`);
  seed.close();
  try {
    fs.renameSync(tmp, to);
  } catch (e) {
    fs.rmSync(tmp, { force: true });
    if (!fs.existsSync(to) || Date.now() - fs.statSync(to).mtimeMs > 60e3) throw e;
  }
  return to;
}
/** 시험마다 새 자료 폴더로 서버를 띄운다. 사용자의 data 폴더는 건드리지 않는다. */
export async function server(port, env = {}, data = tmp()) {
  const seed = warmCache();
  if (seed && !fs.existsSync(path.join(data, 'cache.db'))) fs.copyFileSync(seed, path.join(data, 'cache.db'));
  const p = spawn(
    process.execPath,
    [...(env.CHAOS_FILE ? ['--import', './tests/e2e/chaos.mjs'] : []), 'server/main.ts'],
    {
      cwd: root,
      env: { ...process.env, FIBO_DATA: data, FIBO_PORT: String(port), FIBO_TOAST: '0', ...env },
    },
  );
  let log = '';
  p.stdout.on('data', (d) => (log += d));
  p.stderr.on('data', (d) => (log += d));
  for (let i = 0; i < 100; i++) {
    try {
      if ((await fetch(`http://127.0.0.1:${port}/api/boot`)).ok) break;
    } catch {
      /* 아직 켜지는 중 */
    }
    if (p.exitCode !== null) throw new Error('서버가 켜지지 않음: ' + log);
    await new Promise((r) => setTimeout(r, 100));
  }
  return {
    url: `http://127.0.0.1:${port}/`,
    data,
    port,
    log: () => log,
    stop: () =>
      new Promise((r) => {
        if (p.exitCode !== null || p.signalCode) return r();
        p.once('exit', r);
        p.kill('SIGKILL');
      }),
  };
}
export const browser = () => chromium.launch({ channel: 'chrome', args: ['--force-color-profile=srgb'] });
export const PC = { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 },
  PHONE = { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true };
export async function open(b, url, o = PC, { first = false, ...extra } = {}) {
  const c = await b.newContext({ ...o, locale: 'ko-KR', ...extra }),
    p = await c.newPage();
  p.setDefaultTimeout(9000);
  p.errors = [];
  p.on('pageerror', (e) => p.errors.push('오류: ' + e.message));
  p.on('console', (m) => {
    if (m.type() === 'error' && !/WebSocket|ERR_CONNECTION|Failed to load resource/.test(m.text()))
      p.errors.push(m.text());
  });
  await p.goto(url);
  await p.waitForFunction(() => window.fibo?.active.value?.status.value === 'ready', null, { timeout: 20000 });
  // 시험은 PLTR 화면에서 시작한다. 제품의 기본 종목이 무엇이든 처음 연 화면은 PLTR로 맞춘다 (first: 기본값 그대로 본다)
  if (
    !first &&
    (await p.evaluate(() => !fibo.docs.peek('layout', fibo.DEVICE) && fibo.active.value.c.symbol !== 'US:PLTR'))
  ) {
    await p.evaluate(() => fibo.active.value.set({ symbol: 'US:PLTR' }));
    await ready(p, 'US:PLTR', 20000);
  }
  await p.evaluate(() => document.fonts.ready);
  await p.waitForTimeout(250);
  return p;
}
/** 실제 붙여넣기와 같은 방식으로 클립보드 내용을 보낸다 */
export const paste = (p, html, text = '') =>
  p.evaluate(
    ([h, t]) => {
      const d = new DataTransfer();
      d.setData('text/html', h);
      d.setData('text/plain', t);
      document.body.dispatchEvent(new ClipboardEvent('paste', { clipboardData: d, bubbles: true, cancelable: true }));
    },
    [html, text],
  );
export const clip = () => fs.readFileSync(path.join(root, 'tests/fixtures/tv-sample-channel.html'), 'utf8');

// ── 시험 묶음 ──
export const ev = (p, f, a) => p.evaluate(f, a);
export const D = (p) => p.evaluate(() => fibo.docs.list('drawing').map((d) => d.body));
/** 종목(과 봉)이 화면에 실제로 뜰 때까지 */
export const ready = (p, sym, timeout = 15000) =>
  p.waitForFunction(
    (s) => {
      const a = window.fibo?.active.value; // 새로고침 직후에는 아직 없다
      return a?.status.value === 'ready' && a.shownKey?.startsWith(s);
    },
    sym,
    { timeout },
  );
/** (일봉이나 1시간봉 화면에서) 창고의 옛 시세를 보여 주며 새로 받는 동안에는 값이 바뀐다. 끝난 봉이 서버의 새 값과 같아진 뒤에 잰다 */
export async function settled(p, main, vs) {
  for (let i = 0; i < 80; i++) {
    const ok = await p.evaluate(
      async ([main, vs]) => {
        const a = fibo.active.value,
          get = async (s) => (await fetch(`/api/bars?s=${encodeURIComponent(s)}&i=${a.c.interval}`)).json(),
          [m, o] = await Promise.all([get(main), vs ? get(vs) : null]),
          n = a.s.bars.t.length;
        if (m.refreshing || o?.refreshing || m.t.length !== n || m.c[n - 2] !== a.s.bars.c[n - 2]) return false;
        return !o || (a.chart.compare[0]?.values[n - 2] === o.c.at(-2) && o.t.at(-1) === m.t.at(-1));
      },
      [main, vs],
    );
    if (ok) return;
    await wait(300);
  }
  throw new Error(`새 시세가 화면에 오지 않음: ${main} ${vs ?? ''}`);
}
export const seen = (p, o = {}) => p.evaluate((o) => fibo.setSetting({ seenHelp: true, magnet: 'off', ...o }), o);
export const wait = (ms) => new Promise((r) => setTimeout(r, ms));
export const saved = (p) => p.waitForFunction(() => fibo.docs.pending.value === 0, null, { timeout: 9000 });
/** 봉 번호와 가격 → 화면 좌표 */
export const xy = (p, i, price) =>
  p.evaluate(
    ([i, price]) => {
      const c = fibo.active.value.chart,
        r = c.host.getBoundingClientRect();
      return [r.left + c.X(i), r.top + c.Y(c.main, price)];
    },
    [i, price],
  );
export const last = (p) => p.evaluate(() => fibo.active.value.chart.last);
/** 서로 독립인 시험을 저마다의 서버에서 동시에 돌리고 표로 보고한다 */
export async function suite(firstPort, tests) {
  const only = process.argv.slice(2),
    b = await browser(),
    res = [];
  let port = firstPort;
  await Promise.all(
    tests.map(async ([name, f, env]) => {
      const at = port++;
      if (only.length && !only.some((o) => name.includes(o))) return;
      const t = Date.now(),
        s = await server(at, typeof env === 'function' ? env() : env);
      let ok = true;
      try {
        await f(b, s);
      } catch (e) {
        ok = false;
        console.log(`✖ ${name}\n  ${(e.stack ?? String(e)).split('\n').slice(0, 8).join('\n  ')}`);
      }
      res.push({ 시험: name, 결과: ok ? '통과' : '실패', ms: Date.now() - t });
      await s.stop();
    }),
  );
  await b.close();
  console.table(res);
  process.exit(res.some((r) => r.결과 === '실패') ? 1 : 0);
}
