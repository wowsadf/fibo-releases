/**
 * 시험 서버에만 끼우는 고장 장치: node --import ./tests/e2e/chaos.mjs server/main.ts
 * CHAOS_FILE에 적힌 방식대로 바깥 서비스의 응답을 망가뜨린다. 파일을 비우면 정상으로 돌아온다.
 */
import fs from 'node:fs';
const real = globalThis.fetch,
  mode = () => {
    try {
      return fs.readFileSync(process.env.CHAOS_FILE, 'utf8').trim();
    } catch {
      return '';
    }
  };
const json = (x) => new Response(JSON.stringify(x), { headers: { 'content-type': 'application/json' } });
globalThis.fetch = async (url, o) => {
  const m = mode(),
    u = String(url);
  if (!m) return real(url, o);
  if (m === 'down') throw new TypeError('fetch failed');
  if (m === '429') return new Response('Too Many Requests', { status: 429 });
  if (m === 'html') return new Response('<html><body>점검 중</body></html>', { status: 200 });
  if (m === 'half') return new Response((await (await real(url, o)).text()).slice(0, 900));
  if (m === 'hang') return new Promise((_, no) => o?.signal?.addEventListener('abort', () => no(o.signal.reason)));
  if (m === 'junk' && u.includes('/v8/finance/chart/')) {
    // 모양은 맞지만 값이 엉망인 자료: 뒤섞인 시각, 음수, 0, null, 터무니없이 튄 값
    const j = await (await real(url, o)).json(),
      r = j.chart?.result?.[0],
      q = r?.indicators?.quote?.[0];
    if (q?.close?.length > 40) {
      const n = q.close.length;
      q.close[n - 10] = -5;
      q.high[n - 12] = null;
      q.low[n - 14] = 0;
      q.open[n - 16] = 1e12;
      q.high[n - 18] = q.low[n - 18] / 2;
      [r.timestamp[n - 20], r.timestamp[n - 21]] = [r.timestamp[n - 21], r.timestamp[n - 20]];
      r.timestamp[n - 23] = r.timestamp[n - 24];
    }
    return json(j);
  }
  return real(url, o);
};
