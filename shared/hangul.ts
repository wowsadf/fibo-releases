const CHO = 'ㄱㄲㄴㄷㄸㄹㅁㅂㅃㅅㅆㅇㅈㅉㅊㅋㅌㅍㅎ';
export const chosung = (s: string) =>
  [...s]
    .map((c) => {
      const n = c.charCodeAt(0) - 0xac00;
      return n >= 0 && n < 11172 ? CHO[Math.floor(n / 588)] : c;
    })
    .join('');
export const isChosung = (s: string) => /^[ㄱ-ㅎ]+$/.test(s);
const JUNG = 'ㅏㅐㅑㅒㅓㅔㅕㅖㅗㅘㅙㅚㅛㅜㅝㅞㅟㅠㅡㅢㅣ',
  JONG = [
    '',
    'ㄱ',
    'ㄲ',
    'ㄳ',
    'ㄴ',
    'ㄵ',
    'ㄶ',
    'ㄷ',
    'ㄹ',
    'ㄺ',
    'ㄻ',
    'ㄼ',
    'ㄽ',
    'ㄾ',
    'ㄿ',
    'ㅀ',
    'ㅁ',
    'ㅂ',
    'ㅄ',
    'ㅅ',
    'ㅆ',
    'ㅇ',
    'ㅈ',
    'ㅊ',
    'ㅋ',
    'ㅌ',
    'ㅍ',
    'ㅎ',
  ];
const KEY: Record<string, string> = {
  q: 'ㅂ',
  w: 'ㅈ',
  e: 'ㄷ',
  r: 'ㄱ',
  t: 'ㅅ',
  y: 'ㅛ',
  u: 'ㅕ',
  i: 'ㅑ',
  o: 'ㅐ',
  p: 'ㅔ',
  a: 'ㅁ',
  s: 'ㄴ',
  d: 'ㅇ',
  f: 'ㄹ',
  g: 'ㅎ',
  h: 'ㅗ',
  j: 'ㅓ',
  k: 'ㅏ',
  l: 'ㅣ',
  z: 'ㅋ',
  x: 'ㅌ',
  c: 'ㅊ',
  v: 'ㅍ',
  b: 'ㅠ',
  n: 'ㅜ',
  m: 'ㅡ',
};
const JOIN: Record<string, string> = {
  ㅗㅏ: 'ㅘ',
  ㅗㅐ: 'ㅙ',
  ㅗㅣ: 'ㅚ',
  ㅜㅓ: 'ㅝ',
  ㅜㅔ: 'ㅞ',
  ㅜㅣ: 'ㅟ',
  ㅡㅣ: 'ㅢ',
  ㄱㅅ: 'ㄳ',
  ㄴㅈ: 'ㄵ',
  ㄴㅎ: 'ㄶ',
  ㄹㄱ: 'ㄺ',
  ㄹㅁ: 'ㄻ',
  ㄹㅂ: 'ㄼ',
  ㄹㅅ: 'ㄽ',
  ㄹㅌ: 'ㄾ',
  ㄹㅍ: 'ㄿ',
  ㄹㅎ: 'ㅀ',
  ㅂㅅ: 'ㅄ',
};
/** 한영 전환을 잊고 영문으로 친 한글을 되돌린다: tkatjd → 삼성. 대문자는 구분하지 않는다. */
export function fromQwerty(s: string): string {
  if (!/^[a-z]+$/i.test(s)) return '';
  const J = [...s.toLowerCase()].map((c) => KEY[c]),
    isV = (c?: string) => !!c && JUNG.includes(c);
  let out = '',
    i = 0;
  while (i < J.length) {
    if (isV(J[i]) || !isV(J[i + 1])) {
      out += J[i++];
      continue;
    }
    const cho = CHO.indexOf(J[i++]);
    let v = J[i++];
    if (isV(J[i]) && JOIN[v + J[i]]) v = JOIN[v + J[i++]];
    let t = '';
    if (J[i] && !isV(J[i]) && !isV(J[i + 1]) && JONG.includes(J[i])) {
      t = J[i++];
      if (J[i] && !isV(J[i]) && !isV(J[i + 1]) && JOIN[t + J[i]]) t = JOIN[t + J[i++]];
    }
    out += String.fromCharCode(0xac00 + (cho * 21 + JUNG.indexOf(v)) * 28 + JONG.indexOf(t));
  }
  return out;
}

/** 앞말의 끝소리에 맞는 조사. 숫자와 영문은 읽는 소리로 본다: josa('RSI 14', '이', '가') → '가' */
export function josa(word: string, closed: string, open: string): string {
  const c = word.replace(/[\s"'”’)\]]+$/, '').at(-1) ?? '';
  if (/[가-힣]/.test(c)) return (c.charCodeAt(0) - 0xac00) % 28 ? closed : open;
  return /[013678lmnrLMNR]/.test(c) ? closed : open;
}
export const withJosa = (word: string, closed: string, open: string) => word + josa(word, closed, open);
