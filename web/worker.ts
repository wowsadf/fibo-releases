import { calendars, type CalId } from '../shared/calendar.ts';
import { runScript } from '../shared/script.ts';
/** 스크립트는 화면과 떨어진 곳에서 계산해 차트가 멈추지 않게 한다 */
self.onmessage = (e: MessageEvent) => {
  const { id, source, bars, cal, inputs, lot, tick } = e.data;
  try {
    self.postMessage({ id, r: runScript(source, bars, { cal: calendars[cal as CalId], inputs, lot, tick }) });
  } catch (x) {
    self.postMessage({ id, error: (x as Error).message });
  }
};
