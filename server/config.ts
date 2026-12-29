import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
/** 시험할 때는 사용자의 .env를 건드리지 않게 다른 파일을 쓴다 */
const envFile = process.env.FIBO_ENV_FILE ?? path.join(root, '.env');
if (fs.existsSync(envFile)) process.loadEnvFile(envFile);
const e = process.env;
/** 실행 설정. 비밀 값(키·토큰)은 이 객체 밖으로 내보내지 않는다. */
export const config = {
  root,
  /** 켜 둔 프로그램을 건드리지 않고 새 화면을 시험할 때만 바꾼다 */
  dist: path.resolve(root, e.FIBO_DIST ?? 'dist'),
  data: path.resolve(root, e.FIBO_DATA ?? 'data'),
  port: Number(e.FIBO_PORT ?? 8790),
  /** 기본은 이 컴퓨터에서만 접속. 휴대폰에서 쓰려면 0.0.0.0 */
  host: e.FIBO_HOST ?? '127.0.0.1',
  /** 와이파이와 유선이 함께 있을 때 휴대폰용 문을 열 주소를 직접 고른다 */
  lanAddress: e.FIBO_LAN_ADDRESS ?? '',
  /** 인터넷에 공개된 서버로 옮길 때 0으로 두면 같은 컴퓨터의 접속도 연결 코드를 요구한다 */
  trustLocal: e.FIBO_TRUST_LOCAL !== '0',
  extraHosts: (e.FIBO_HOSTS ?? '')
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean),
  backupDir: e.FIBO_BACKUP_DIR ? path.resolve(e.FIBO_BACKUP_DIR) : '',
  offline: e.FIBO_OFFLINE === '1',
  /** 이 컴퓨터의 알림 창. Windows와 맥에서 된다 */
  toast: e.FIBO_TOAST !== '0' && ['win32', 'darwin'].includes(process.platform),
  secrets: {
    alphaVantage: e.ALPHAVANTAGE_KEY ?? '',
    ntfy: e.NTFY_TOPIC ?? '',
    telegramToken: e.TELEGRAM_TOKEN ?? '',
    telegramChat: e.TELEGRAM_CHAT ?? '',
  },
};
/** 비밀 값을 .env에 적어 둔다. 있던 줄은 그 줄만 바꾸고 나머지는 그대로 둔다 */
export function keep(name: string, value: string) {
  const was = fs.existsSync(envFile) ? fs.readFileSync(envFile, 'utf8') : '',
    line = `${name}=${value}`,
    re = new RegExp(`^\\s*${name}\\s*=.*$`, 'm');
  fs.writeFileSync(
    envFile,
    re.test(was) ? was.replace(re, line) : was + (was && !was.endsWith('\n') ? '\n' : '') + line + '\n',
  );
}
const hidden = () => Object.values(config.secrets).filter((s) => s.length > 5);
/** 기록이나 화면으로 나가는 글에서 비밀 값을 지운다 */
export const redact = (s: string) => hidden().reduce((t, k) => t.replaceAll(k, '***'), s);
export function log(...a: unknown[]) {
  const s = a.map((x) => (x instanceof Error ? x.message : typeof x === 'string' ? x : JSON.stringify(x))).join(' ');
  console.log(`${new Date().toLocaleTimeString('ko-KR', { hour12: false })} ${redact(s)}`);
}
