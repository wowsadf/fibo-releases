import { createHash, randomBytes, randomInt, timingSafeEqual } from 'node:crypto';
import type { IncomingMessage } from 'node:http';
import net from 'node:net';
import { config } from './config.ts';
import type { Store } from './store.ts';

const hash = (s: string) => createHash('sha256').update(s).digest('hex');
const LOOP = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1']);
/** 이 머리말이 하나라도 있으면 중간에 다른 프로그램(프록시, 터널)을 거쳐 온 요청이다 */
const RELAYED = [
  'x-forwarded-for',
  'x-forwarded-host',
  'x-forwarded-proto',
  'x-real-ip',
  'forwarded',
  'via',
  'cf-connecting-ip',
  'true-client-ip',
  'tailscale-user-login',
];
const hostName = (r: IncomingMessage) =>
  (r.headers.host ?? '')
    .toLowerCase()
    .replace(/:\d+$/, '')
    .replace(/^\[|\]$/g, '');
/** 이 컴퓨터는 바로 쓰고, 다른 기기는 여기서 만든 8자리 코드를 한 번 입력해야 한다. */
export class Auth {
  private store: Store;
  private code: { v: string; until: number; tries: number } | null = null;
  /** 와이파이의 다른 기기를 받는 중인가 */
  private lan: () => boolean;
  constructor(s: Store, lan: () => boolean) {
    this.store = s;
    this.lan = lan;
  }
  /**
   * 이 컴퓨터의 브라우저가 직접 보낸 요청인가. 역방향 프록시를 거친 바깥 요청도 연결은 127.0.0.1에서 오므로,
   * 거쳐 온 흔적이 없고 주소창의 이름까지 이 컴퓨터(localhost)일 때만 믿는다.
   */
  isLocal(r: IncomingMessage) {
    const h = hostName(r);
    return (
      config.trustLocal &&
      !config.extraHosts.length &&
      LOOP.has(r.socket.remoteAddress ?? '') &&
      (h === 'localhost' || LOOP.has(h)) &&
      !RELAYED.some((k) => r.headers[k] !== undefined)
    );
  }
  /** 허용된 주소로 들어온 요청만 받는다 (DNS 리바인딩 차단) */
  hostOk(r: IncomingMessage) {
    const h = hostName(r);
    return (
      h === 'localhost' ||
      LOOP.has(h) ||
      config.extraHosts.includes(h) ||
      (this.lan() && net.isIP(h) !== 0) ||
      (h.endsWith('.ts.net') && LOOP.has(r.socket.remoteAddress ?? ''))
    );
  }
  originOk(r: IncomingMessage) {
    const o = r.headers.origin;
    if (!o) return true;
    try {
      return new URL(o).host === r.headers.host;
    } catch {
      return false;
    }
  }
  private token(r: IncomingMessage) {
    return /(?:^|;\s*)fibo=([A-Za-z0-9_-]{43})/.exec(r.headers.cookie ?? '')?.[1];
  }
  device(r: IncomingMessage): string | null {
    if (this.isLocal(r)) return '이 컴퓨터';
    const t = this.token(r);
    if (!t) return null;
    const d = this.store.db.prepare('SELECT name,seen FROM devices WHERE token=?').get(hash(t)) as
      { name: string; seen: number } | undefined;
    if (!d) return null;
    if (Date.now() - d.seen > 36e5)
      this.store.db.prepare('UPDATE devices SET seen=? WHERE token=?').run(Date.now(), hash(t));
    return d.name;
  }
  newCode() {
    this.code = { v: String(randomInt(0, 1e8)).padStart(8, '0'), until: Date.now() + 10 * 60e3, tries: 0 };
    return { code: this.code.v, until: this.code.until };
  }
  pair(code: unknown, name: unknown, secure: boolean): { cookie?: string; error?: string } {
    const c = this.code;
    if (!c || c.until < Date.now()) return { error: '코드가 만료됐습니다. 컴퓨터에서 새 코드를 만들어 주세요.' };
    if (++c.tries > 5) {
      this.code = null;
      return { error: '여러 번 틀려서 코드를 폐기했습니다. 새 코드를 만들어 주세요.' };
    }
    const g = String(code ?? '')
      .replace(/\D/g, '')
      .padEnd(8, 'x')
      .slice(0, 8);
    if (!timingSafeEqual(Buffer.from(g), Buffer.from(c.v)))
      return { error: `코드가 다릅니다. ${5 - c.tries}번 더 시도할 수 있습니다.` };
    this.code = null;
    const t = randomBytes(32).toString('base64url');
    this.store.db.prepare('INSERT INTO devices VALUES(?,?,?,?)').run(
      hash(t),
      String(name || '휴대폰')
        .replace(/[<>&"]/g, '')
        .slice(0, 40),
      Date.now(),
      Date.now(),
    );
    return { cookie: `fibo=${t}; Path=/; HttpOnly; SameSite=Strict; Max-Age=31536000${secure ? '; Secure' : ''}` };
  }
  devices() {
    return (
      this.store.db.prepare('SELECT rowid id,name,created,seen FROM devices ORDER BY seen DESC').all() as any[]
    ).map((d) => ({ ...d }));
  }
  remove(id: number) {
    this.store.db.prepare('DELETE FROM devices WHERE rowid=?').run(id);
  }
}
