import { config } from './config.ts';
/** 공급원별 동시 요청 수·간격·재시도를 지키는 요청기. 차단당하지 않는 것이 빠른 것보다 중요하다. */
export class HttpError extends Error {
  status: number;
  constructor(status: number, host: string) {
    super(
      status === 429
        ? `${host}가 요청이 많다며 잠시 막았습니다`
        : status === 404
          ? '이 종목의 자료가 없습니다. 상장폐지됐거나 코드가 바뀌었을 수 있습니다.'
          : `${host} 응답 오류 (${status})`,
    );
    this.status = status;
  }
  /** 잠시 뒤 다시 하면 될 수 있는 실패인가 */
  get temporary() {
    return this.status === 429 || this.status === 418 || this.status >= 500;
  }
}
const later = (m: string) => Object.assign(new Error(m), { temporary: true });
export class Source {
  readonly name: string;
  private max: number;
  private gap: number;
  private busy = 0;
  private timer?: ReturnType<typeof setTimeout>;
  private last = 0;
  private queue: { run: () => void; hot: boolean }[] = [];
  /** 이 시각까지는 요청하지 않는다 */
  pausedUntil = 0;
  fails = 0;
  lastOk = 0;
  lastError = '';
  constructor(name: string, max: number, gap: number) {
    this.name = name;
    this.max = max;
    this.gap = gap;
  }
  private pump() {
    if (this.busy >= this.max || !this.queue.length) return;
    const wait = Math.max(this.last + this.gap, this.pausedUntil) - Date.now();
    if (wait > 0) {
      this.timer ??= setTimeout(
        () => {
          this.timer = undefined;
          this.pump();
        },
        Math.min(wait, 5000),
      );
      return;
    }
    const i = Math.max(
      0,
      this.queue.findIndex((q) => q.hot),
    );
    this.busy++;
    this.last = Date.now();
    this.queue.splice(i, 1)[0].run();
    this.pump();
  }
  async get(
    url: string,
    o: { hot?: boolean; timeout?: number; headers?: Record<string, string>; retry?: number } = {},
  ): Promise<Response> {
    if (config.offline) throw new Error('오프라인 모드입니다');
    // 사람이 화면 앞에서 기다리는 요청은 줄 세워 두지 않고 바로 이유를 알린다
    if (this.pausedUntil > Date.now() + (o.hot ? 2000 : 20000)) throw new HttpError(429, this.name);
    await new Promise<void>((run) => {
      this.queue.push({ run, hot: !!o.hot });
      this.pump();
    });
    try {
      const r = await fetch(url, {
        headers: { 'user-agent': 'Mozilla/5.0', accept: '*/*', ...o.headers },
        signal: AbortSignal.timeout(o.timeout ?? 12000),
        redirect: 'follow',
      });
      if (!r.ok) {
        if (r.status === 429 || r.status === 418)
          this.pausedUntil = Date.now() + Math.min(15 * 60e3, 15e3 * 2 ** this.fails++);
        await r.body?.cancel();
        throw new HttpError(r.status, this.name);
      }
      this.fails = 0;
      this.lastOk = Date.now();
      this.lastError = '';
      return r;
    } catch (e) {
      const x = e as Error & { status?: number },
        m =
          x.name === 'TimeoutError'
            ? `${this.name}가 제때 응답하지 않습니다`
            : x instanceof HttpError
              ? x.message
              : `${this.name}에 연결할 수 없습니다`;
      if (x.status !== 404 && x.status !== 400) this.lastError = m;
      if ((o.retry ?? 1) > 0 && (!x.status || x.status >= 500)) {
        await new Promise((r) => setTimeout(r, 400 + Math.random() * 400));
        return this.get(url, { ...o, retry: (o.retry ?? 1) - 1 });
      }
      throw x instanceof HttpError ? x : later(m);
    } finally {
      this.busy--;
      this.pump();
    }
  }
  async json<T = any>(url: string, o?: Parameters<Source['get']>[1]): Promise<T> {
    const r = await this.get(url, o);
    try {
      return (await r.json()) as T;
    } catch {
      this.lastError = `${this.name}가 알 수 없는 내용을 보냈습니다`;
      throw later(this.lastError);
    }
  }
}
export const src = {
  yahoo: new Source('Yahoo Finance', 4, 60),
  naver: new Source('네이버 금융', 4, 50),
  binance: new Source('Binance', 6, 20),
  binanceF: new Source('Binance 선물', 6, 40),
  upbit: new Source('Upbit', 1, 130),
  bithumb: new Source('Bithumb', 2, 80),
  bybit: new Source('Bybit', 3, 90),
  okx: new Source('OKX', 3, 110),
  coinbase: new Source('Coinbase', 4, 120),
  bitstamp: new Source('Bitstamp', 3, 60),
  kraken: new Source('Kraken', 1, 1000),
  bitfinex: new Source('Bitfinex', 1, 2100),
  bitget: new Source('Bitget', 2, 150),
  gate: new Source('Gate', 4, 50),
  kucoin: new Source('KuCoin', 4, 60),
  mexc: new Source('MEXC', 4, 60),
  cboe: new Source('Cboe', 1, 200),
  fred: new Source('FRED', 2, 200),
  news: new Source('뉴스', 3, 100),
  files: new Source('종목 목록', 3, 50),
  econ: new Source('경제 일정', 1, 1000),
  alpha: new Source('Alpha Vantage', 1, 1500),
};
export const sourceStatus = () =>
  Object.values(src)
    .filter((s) => s.lastOk || s.lastError)
    .map((s) => ({
      name: s.name,
      lastOk: s.lastOk,
      error: s.lastError,
      pausedUntil: s.pausedUntil > Date.now() ? s.pausedUntil : 0,
    }));
