/** iPad도 자기를 Mac이라고 하지만 손가락으로 누른다 */
export const MAC = /^Mac/.test(navigator.platform) && navigator.maxTouchPoints < 2;
/**
 * 단축키와 그 설명을 맥의 글쇠 이름으로 바꾼다. 누르는 자리는 같다(Ctrl은 ⌘, Alt는 ⌥).
 * 맥이나 브라우저가 먼저 쓰는 두 가지만 다르다: ⌘⌥H는 다른 앱 숨기기, ⌘Y는 방문 기록이다.
 */
export const kb = (s: string) =>
  MAC
    ? s
        .replace(/Ctrl([ +])Alt/g, '⌃$1⌥')
        .replace(/Ctrl([ +])Y/g, '⌘$1Shift$1Z')
        .replaceAll('Ctrl을', '⌘를')
        .replaceAll('Ctrl', '⌘')
        .replaceAll('Alt', '⌥')
    : s;
