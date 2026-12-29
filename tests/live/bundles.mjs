/** 종목 묶음에 넣은 모든 종목이 실제로 봉을 받아 오는지 본다: node tests/live/bundles.mjs */
import { BUNDLES } from '../../shared/instruments.ts';
import { calendars } from '../../shared/calendar.ts';
import { calOf } from '../../shared/symbols.ts';
import { fetchBars } from '../../server/providers.ts';
const ids = [...new Set(BUNDLES.flatMap((b) => b.items).filter((x) => x[0] !== '#'))],
  now = Date.now() / 1000,
  bad = [],
  slow = [];
let k = 0,
  least = [Infinity, ''];
await Promise.all(
  Array.from({ length: 12 }, async () => {
    while (k < ids.length) {
      const id = ids[k++];
      try {
        const { bars: b } = await fetchBars(id, '1d', 0, false),
          n = b.t.length,
          late = Math.round((now - b.t[n - 1]) / 86400);
        if (n < least[0]) least = [n, id];
        // 달마다 나오는 경제지표가 아니라면 일주일 안의 봉이 있어야 한다
        if (n < 60 || (late > 7 && calendars[calOf(id)].id !== 'data')) bad.push(`${id}: ${n}봉, ${late}일 전`);
        else if (late > 75) slow.push(`${id}: ${late}일 전`);
        for (let i = 1; i < n; i++) if (b.t[i] <= b.t[i - 1]) bad.push(`${id}: 순서`);
      } catch (e) {
        bad.push(`${id}: ${e.message}`);
      }
    }
  }),
);
console.log(`${ids.length}종목, 가장 짧은 것 ${least.join('봉 ')}`);
if (slow.length) console.log('오래된 자료:', slow.join(', '));
console.log(bad.length ? `실패 ${bad.length}\n  ${bad.join('\n  ')}` : '모두 받음');
process.exit(bad.length ? 1 : 0);
