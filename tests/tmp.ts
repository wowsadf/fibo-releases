import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

/** 시험용 임시 폴더. 시험이 끝나면 지운다. 도중에 끊긴 시험이 남긴 것은 하루가 지나면 다음 시험이 치운다 */
const HEAD = 'fibo-test-',
  mine: string[] = [],
  open: { close(): void }[] = [];
const drop = (d: string) => {
  try {
    fs.rmSync(d, { recursive: true, force: true, maxRetries: 5, retryDelay: 60 });
  } catch {
    /* 아직 쓰는 프로그램이 있으면 다음에 치운다 */
  }
};
/** 열린 파일은 지울 수 없으므로, 시험이 끝날 때 먼저 닫는다 */
export const closing = <T extends { close(): void }>(x: T): T => (open.push(x), x);
export function tmp(): string {
  if (!mine.length) {
    process.once('exit', () => {
      for (const x of open)
        try {
          x.close();
        } catch {
          /* 이미 닫았다 */
        }
      mine.forEach(drop);
    });
    for (const n of fs.readdirSync(os.tmpdir())) {
      if (!n.startsWith(HEAD)) continue;
      const d = path.join(os.tmpdir(), n),
        s = fs.statSync(d, { throwIfNoEntry: false });
      if (s && Date.now() - s.mtimeMs > 864e5) drop(d);
    }
  }
  const d = fs.mkdtempSync(path.join(os.tmpdir(), HEAD));
  mine.push(d);
  return d;
}
