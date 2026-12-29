import { test } from 'node:test';
import assert from 'node:assert/strict';
import { digitsOf, formatPrice } from '../shared/symbols.ts';
import { fromQwerty } from '../shared/hangul.ts';

test('가격 글자가 표준 함수와 같다', () => {
  let seed = 7;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < 20000; i++) {
    const d = Math.floor(rnd() * 9),
      v = (rnd() - 0.3) * 10 ** Math.floor(rnd() * 12 - 3),
      s = Number(v.toFixed(d));
    assert.equal(
      formatPrice(s, d),
      s
        .toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d })
        .replace('-0', s === 0 ? '0' : '-0')
        .replace('-', '−'),
    );
  }
  assert.equal(formatPrice(1234567.5, 2), '1,234,567.50');
  assert.equal(formatPrice(-0.001, 2), '0.00');
  assert.equal(formatPrice(NaN, 2), '없음');
  assert.equal(digitsOf('US:PLTR', -26.3), 2);
});
test('한영 전환을 잊고 친 글자를 되돌린다', () => {
  assert.deepEqual(['tkatjdwjswk', 'dpsqleldk', 'xptmffk', 'zkzkdh', 'rhkd', 'dks', 'dksk', 'rkqt'].map(fromQwerty), [
    '삼성전자',
    '엔비디아',
    '테슬라',
    '카카오',
    '광',
    '안',
    '아나',
    '값',
  ]);
  assert.equal(fromQwerty('BRK.B'), '');
});
