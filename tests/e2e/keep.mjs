/** 자료의 보존: 받는 중에 온 변경, 끊긴 사이의 변경, 서버의 자료가 바뀐 경우에도 그림과 배치를 잃지 않는다 */
import assert from 'node:assert/strict';
import { ev, open, ready, saved, seen, server, suite, wait } from './lib.mjs';

const line = (id) => ({
  id,
  symbol: 'US:NVDA',
  type: 'trend',
  points: [
    { t: 1.7e9, p: 100 },
    { t: 1.71e9, p: 120 },
  ],
  style: { color: '#2f74b5', width: 1, dash: 0 },
  z: 1,
  visible: true,
  locked: false,
  splitAt: 2e9,
  createdAt: 1,
});
let n = 0;
/** 다른 기기가 그림을 저장한 것처럼 */
const other = async (url, id) => {
  const r = await fetch(url + 'api/sync', {
    method: 'POST',
    headers: { 'x-fibo': '1', 'content-type': 'application/json' },
    body: JSON.stringify({ ops: [{ op: `other-${id}-${n++}`, kind: 'drawing', id, base: 0, body: line(id) }] }),
  }).then((r) => r.json());
  assert.equal(r.results[0].status, 'ok');
};
const ids = (p) => ev(p, () => fibo.docs.list('drawing').map((d) => d.id).sort()); // prettier-ignore
const has = (p, id, timeout = 9000) =>
  p.waitForFunction((id) => window.fibo?.docs.list('drawing').some((d) => d.id === id), id, { timeout });
/** 화면을 새로 그릴 때마다 그림이 있는지 본다. 한 번이라도 없었으면 남는다 */
const guard = (p, id) =>
  ev(
    p,
    (id) => {
      window.__lost = 0;
      const f = () => {
        if (!fibo.docs.list('drawing').some((d) => d.id === id)) window.__lost++;
        setTimeout(f, 0);
      };
      f();
    },
    id,
  );
const begin = async (b, s) => {
  const p = await open(b, s.url);
  await seen(p);
  await ev(p, () => fibo.openSymbol('US:NVDA', '1D'));
  await ready(p, 'US:NVDA|1D');
  await ev(p, (d) => fibo.docs.put('drawing', d.id, d), line('keep'));
  await wait(900); // 배치는 조금 모았다가 저장한다
  await saved(p);
  return p;
};
await suite(8905, [
  [
    '자료를 받는 중에 다른 기기의 변경이 먼저 와도 비우고 다시 받지 않는다',
    async (b, s) => {
      const p = await begin(b, s),
        full = [];
      let go;
      const held = new Promise((r) => (go = r));
      let first = true;
      await p.route('**/api/sync?since=*', async (r) => {
        if (r.request().url().endsWith('since=0')) full.push(1);
        const a = await r.fetch();
        if (first) {
          first = false;
          await held;
        }
        await r.fulfill({ response: a });
      });
      await p.reload();
      await p.waitForFunction(() => window.fibo?.link?.value !== 'off');
      await has(p, 'keep');
      await wait(600);
      await other(s.url, 'other');
      await has(p, 'other');
      await guard(p, 'keep');
      go();
      await ready(p, 'US:NVDA|1D');
      await wait(600);
      assert.equal(full.length, 0, '처음부터 다시 받지 않는다');
      assert.equal(await ev(p, () => window.__lost), 0, '그림이 한순간도 사라지지 않는다');
      assert.deepEqual(await ids(p), ['keep', 'other']);
      assert.deepEqual(p.errors, []);
    },
  ],
  [
    '끊긴 사이의 변경을 받지 못했으면, 그 뒤의 변경이 먼저 와도 될 때까지 다시 받는다',
    async (b, s) => {
      const p = await begin(b, s);
      let s2;
      try {
        await ev(p, () => {
          window.__WS = WebSocket;
          // 이어지지 않는 동안을 흉내 낸다
          window.WebSocket = function () {
            this.readyState = 3;
            this.close = () => {};
            setTimeout(() => this.onclose?.(), 20);
          };
        });
        let block = true;
        await p.route('**/api/sync?since=*', (r) => (block ? r.abort() : r.continue()));
        await s.stop();
        s2 = await server(s.port, {}, s.data);
        await other(s2.url, 'missed');
        await ev(p, () => (window.WebSocket = window.__WS));
        await p.waitForFunction(() => !document.querySelector('.save.warn'), null, { timeout: 15000 });
        for (let i = 0; i < 40 && !(await ids(p)).includes('later'); i++) {
          await other(s2.url, 'later');
          await wait(300);
        }
        assert.deepEqual(await ids(p), ['keep', 'later'], '실시간으로 온 것만 있다');
        block = false;
        await has(p, 'missed', 12000);
        assert.deepEqual(await ids(p), ['keep', 'later', 'missed']);
      } finally {
        await s2?.stop();
      }
    },
  ],
  [
    '서버의 자료가 다른 것으로 바뀌면 이 기기에만 있는 그림을 물어보고, 답하기 전에 닫아도 남는다',
    async (b, s) => {
      const p = await begin(b, s);
      let s2;
      try {
        let block = true;
        await p.route('**/api/sync', (r) => (block && r.request().method() === 'POST' ? r.abort() : r.continue()));
        await ev(p, (d) => fibo.docs.put('drawing', d.id, d), line('unsent'));
        await guard(p, 'unsent');
        await s.stop();
        s2 = await server(s.port);
        // 새 자료의 번호가 이 기기가 알던 번호를 넘어서도 알아본다
        for (let i = 0; i < 40; i++) await other(s2.url, `new${i % 2}`).catch(() => {});
        const seq = (await fetch(s2.url + 'api/sync?since=0').then((r) => r.json())).seq;
        for (let i = seq; i < 60; i++)
          await fetch(s2.url + 'api/sync', {
            method: 'POST',
            headers: { 'x-fibo': '1', 'content-type': 'application/json' },
            body: JSON.stringify({
              ops: [{ op: `g${i}`, kind: 'drawing', id: 'new0', base: 0, body: { ...line('new0'), z: i } }],
            }),
          });
        const ask = () => p.getByText(/이 기기에는 서버에 없는 그림 1개/).waitFor({ timeout: 15000 });
        await ask();
        assert.equal(await ev(p, () => window.__lost), 0, '아직 올리지 못한 그림은 한순간도 사라지지 않는다');
        assert.deepEqual(await ids(p), ['new0', 'new1', 'unsent']);
        await p.reload();
        await ask();
        block = false;
        await saved(p);
        await p.getByRole('button', { name: '되살리기' }).click();
        await has(p, 'keep');
        await saved(p);
        const on = (await fetch(s2.url + 'api/sync?since=0').then((r) => r.json())).docs;
        assert.deepEqual(
          on.filter((d) => d.kind === 'drawing' && !d.deleted).map((d) => d.id).sort(), // prettier-ignore
          ['keep', 'new0', 'new1', 'unsent'],
        );
        await p.reload();
        await has(p, 'keep');
        await wait(800);
        assert.equal(await p.getByText(/이 기기에만 남은 자료/).count(), 0, '답한 뒤에는 다시 묻지 않는다');
      } finally {
        await s2?.stop();
      }
    },
  ],
]);
