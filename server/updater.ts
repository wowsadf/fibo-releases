import fs from 'node:fs';
import path from 'node:path';
import { config, log } from './config.ts';

/** 처음 확인하기까지, 그 뒤로 확인하는 사이, 창이 닫힌 뒤 바꾸기까지 */
const FIRST = 5 * 60e3,
  EVERY = 3 * 3600e3,
  QUIET = 2 * 60e3;
const speed = Number(process.env.FIBO_UPDATE_SPEED) || 1; // 시험할 때만 빨리 돌린다

/**
 * 켜져 있는 동안의 자동 업데이트 (배포본만).
 *
 * 실행기는 Fibo를 켤 때만 새 버전을 확인한다. 창을 닫아도 뒤에서 며칠씩 도는 프로그램이라 그것만으로는 늦다.
 * 서명을 확인한 새 버전을 미리 받아 두고, 아무도 화면을 보고 있지 않으면 새 버전으로 다시 켠다.
 * 보고 있으면 알려만 주고 하던 일을 끊지 않는다. 켜지지 않으면 실행기가 이전 버전으로 돌아간다.
 */
export class Updater {
  /** 받아 두어 다시 켜기만 하면 되는 버전 */
  ready = '';
  private readonly root = process.env.FIBO_LAUNCH_ROOT;
  private readonly file = path.join(config.data, 'pending.fibo');
  private readonly note = path.join(config.data, 'update-tried.json');
  private readonly version: string;
  private readonly watching: () => boolean;
  private readonly restart: () => void;
  private seenAt = Date.now();
  private sha = '';
  private busy = false;
  onReady: (version: string) => void = () => {};
  constructor(version: string, watching: () => boolean, restart: () => void) {
    this.version = version;
    this.watching = watching;
    this.restart = restart;
  }
  start() {
    if (!this.root || config.offline || process.env.FIBO_UPDATES === '0') return;
    setTimeout(() => {
      void this.look();
      setInterval(() => void this.look(), EVERY / speed).unref();
    }, FIRST / speed).unref();
    setInterval(() => this.quiet(), 15000 / speed).unref();
  }
  /** 새 버전이 있으면 서명을 확인하고 받아 둔다 */
  async look() {
    if (this.busy || this.ready || fs.existsSync(this.file)) return;
    this.busy = true;
    try {
      const { repo, publicKey } = JSON.parse(fs.readFileSync(path.join(this.root!, 'channel.json'), 'utf8')),
        // @ts-expect-error 실행기와 같은 서명 검증 모듈
        { check, localPackage } = await import('../scripts/update.mjs'),
        base = process.env.FIBO_UPDATE_URL ?? `https://github.com/${repo}/releases/latest/download/`,
        m = JSON.parse((await get(base + 'fibo.json', 4096, 15000)).toString());
      if (!check(m, publicKey, this.version) || this.tried() === m.sha256) return;
      const buffer = Buffer.concat([
        Buffer.from(JSON.stringify(m) + '\n'),
        await get(base + 'fibo.gz', 32 * 1024 * 1024, 300000),
      ]);
      localPackage(buffer, publicKey, this.version);
      fs.writeFileSync(this.file + '.tmp', buffer);
      fs.renameSync(this.file + '.tmp', this.file);
      this.sha = m.sha256;
      this.ready = m.version;
      log(`새 버전 ${m.version}을 받아 두었습니다`);
      this.onReady(m.version);
    } catch (e) {
      // 인터넷이 끊겼거나 아직 공개한 버전이 없다. 다음에 다시 본다
      if ((e as Error).message !== 'GitHub 404') log('새 버전 확인 실패', e as Error);
    } finally {
      this.busy = false;
    }
  }
  /** 다시 켜기 직전에 적어 둔다. 새 버전이 켜지지 않아 돌아왔을 때 같은 것을 되풀이하지 않는다 */
  mark() {
    if (this.sha) fs.writeFileSync(this.note, JSON.stringify({ sha256: this.sha, version: this.ready }));
  }
  private tried(): string {
    try {
      return JSON.parse(fs.readFileSync(this.note, 'utf8')).sha256;
    } catch {
      return '';
    }
  }
  private quiet() {
    if (this.watching()) this.seenAt = Date.now();
    else if (this.ready && Date.now() - this.seenAt > QUIET / speed) {
      const v = this.ready;
      this.ready = '';
      log(`창이 닫혀 있어 새 버전 ${v}으로 다시 켭니다`);
      this.restart();
    }
  }
}
async function get(url: string, max: number, timeout: number): Promise<Buffer> {
  const r = await fetch(url, { signal: AbortSignal.timeout(timeout) });
  if (!r.ok || !r.body) throw new Error('GitHub ' + r.status);
  const out: Uint8Array[] = [];
  let n = 0;
  for await (const x of r.body) {
    if ((n += x.length) > max) throw new Error('업데이트가 너무 큽니다');
    out.push(x);
  }
  return Buffer.concat(out);
}
