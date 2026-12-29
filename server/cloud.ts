/**
 * 컴퓨터가 꺼진 동안의 알림. 사용자의 구글 계정에 붙여넣은 스크립트(cloud/fibo-alerts.js)가 대신 본다.
 *
 * 켜져 있는 동안 2분마다 "켜져 있음"과 알림의 상태를 보내고, 알림이나 그림이 바뀌면 새 계획을 보낸다.
 * 돌아왔을 때는 그동안의 일을 먼저 받은 뒤 남은 만큼만 되짚는다. 그래서 같은 일로 두 번 울리지 않는다.
 */
import { randomBytes } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { parseInterval } from '../shared/bars.ts';
import { calendars } from '../shared/calendar.ts';
import { calOf, codeOf, digitsOf } from '../shared/symbols.ts';
import type { Alerts, Away, Mark } from './alerts.ts';
import { config, log } from './config.ts';
import { always, feedsOf, type Feed } from './feeds.ts';

const DAY = 86400,
  BEAT = 120e3;
export const CODE = path.join(config.root, 'cloud', 'fibo-alerts.js');
/** 스크립트의 저장 공간은 모두 500KB다 */
const ROOM = 300e3;
interface Saved {
  url: string;
  key: string;
  mail: boolean;
}
type Send = (m: Record<string, unknown>, timeout?: number) => Promise<any>;
export class Cloud {
  private saved: Saved | null = null;
  private timer: NodeJS.Timeout | null = null;
  private soon: NodeJS.Timeout | null = null;
  private hash = '';
  private planned = 0;
  private stale = true;
  private ack = 0;
  /** 마지막으로 주고받은 때 (ms) */
  private met = 0;
  private busy: Promise<void> = Promise.resolve();
  private error = '';
  private lastRun = 0;
  private bad: Record<string, { at: number; why: string }> = {};
  private covered = 0;
  private skipped: { symbol: string; why: string }[] = [];
  private until = 0;
  private alerts: Alerts;
  private file: string;
  private wire: Send;
  constructor(alerts: Alerts, file = path.join(config.data, 'cloud.json'), wire?: Send) {
    this.alerts = alerts;
    this.file = file;
    this.wire = wire ?? ((m, t) => this.post(m, t));
    try {
      this.saved = JSON.parse(fs.readFileSync(file, 'utf8'));
    } catch {
      /* 아직 연결하지 않았다 */
    }
    alerts.before = (since) => this.back(since);
  }
  status() {
    return {
      on: !!this.saved,
      mail: this.saved?.mail ?? true,
      met: this.met,
      lastRun: this.lastRun * 1000,
      error: this.error,
      covered: this.covered,
      skipped: this.skipped,
      bad: Object.entries(this.bad).map(([symbol, b]) => ({ symbol, why: b.why })),
      until: this.until * 1000,
    };
  }
  private async post(m: Record<string, unknown>, timeout = 40e3, url = this.saved!.url): Promise<any> {
    let r: Response, text: string;
    try {
      r = await fetch(url, {
        method: m.op ? 'POST' : 'GET',
        ...(m.op ? { body: JSON.stringify(m), headers: { 'content-type': 'text/plain;charset=utf-8' } } : {}),
        signal: AbortSignal.timeout(timeout),
      });
      text = await r.text();
    } catch {
      throw new Error('구글에 연결할 수 없습니다');
    }
    try {
      return JSON.parse(text);
    } catch {
      if (/accounts\.google\.com/.test(r.url) || r.status === 401 || r.status === 403)
        throw new Error('스크립트에 들어갈 수 없습니다. 배포할 때 액세스 권한을 "모든 사용자"로 골라 주세요');
      if (r.status === 404)
        throw new Error('그 주소에 스크립트가 없습니다. 배포를 지웠다면 새 주소로 다시 연결해 주세요');
      throw new Error('Fibo 스크립트의 답이 아닙니다. 붙여넣은 글과 웹 앱 주소를 다시 확인해 주세요');
    }
  }
  /** 한 번에 하나씩 주고받는다 */
  private turn<T>(f: () => Promise<T>): Promise<T> {
    const p = this.busy.then(f);
    this.busy = p.then(
      () => {},
      () => {},
    );
    return p;
  }
  private async say(op: string, more: Record<string, unknown> = {}, timeout?: number) {
    const r = await this.wire({ op, key: this.saved!.key, ...more }, timeout);
    if (r.error) throw new Error(r.badKey ? '스크립트가 다른 Fibo와 연결돼 있습니다' : String(r.error));
    this.met = Date.now();
    this.error = '';
    if (r.last) this.lastRun = r.last;
    return r;
  }
  start() {
    if (!this.saved || this.timer) return;
    this.timer = setInterval(() => void this.beat(), BEAT);
    this.timer.unref();
    void this.beat();
  }
  /** 알림이나 그림이 바뀌었다. 잇따라 바뀌는 것은 모아서 한 번만 보낸다 */
  touch() {
    this.stale = true;
    if (!this.saved) return;
    if (this.soon) clearTimeout(this.soon);
    this.soon = setTimeout(() => {
      this.soon = null;
      void this.beat();
    }, 4000);
    this.soon.unref();
  }
  beat(): Promise<void> {
    return this.turn(async () => {
      if (!this.saved) return;
      try {
        // 켠 뒤 처음이면 그동안의 일부터 받는다. 먼저 상태를 보내면 스크립트가 본 것을 덮어쓴다
        if (!this.met || Date.now() - this.met > 4 * 60e3) await this.pull();
        if (this.stale || Date.now() - this.planned > 6 * 36e5) return await this.put();
        const r = await this.say('beat', { hash: this.hash, alerts: this.alerts.marks(), ack: this.ack });
        if (r.need === 'pull') {
          await this.pull();
          await this.put();
        } else if (r.need === 'put') await this.put();
      } catch (e) {
        this.fail(e as Error);
      }
    });
  }
  private fail(e: Error) {
    if (this.error !== e.message) log('구글 스크립트', e);
    this.error = e.message;
  }
  private async pull(timeout?: number) {
    const r = await this.say('pull', { ack: this.ack }, timeout);
    this.bad = r.bad ?? {};
    const E = ((r.events ?? []) as Away[]).filter((x) => x.id > this.ack);
    this.alerts.absorb(E, (r.alerts ?? {}) as Record<string, Mark>);
    if (E.length) this.ack = Math.max(...E.map((x) => x.id));
    if (r.hash !== this.hash) this.stale = true;
  }
  /** 잠에서 깨거나 막 켰을 때. 이미 받았으면 그냥 지나간다 */
  private back(since: number): Promise<void> {
    if (!this.saved) return Promise.resolve();
    return this.turn(async () => {
      if (this.met >= since) return;
      try {
        await this.pull(12e3);
      } catch (e) {
        this.fail(e as Error); // 받지 못하면 직접 되짚는다. 두 번 울리는 것이 놓치는 것보다 낫다
      }
    });
  }
  /** 스크립트가 할 일 */
  async plan() {
    const now = Math.floor(Date.now() / 1000),
      skipped: { symbol: string; why: string }[] = [],
      A = this.alerts.active().filter((a) => {
        const why =
          a.kind === 'condition'
            ? '지표와 조건식 알림은 컴퓨터가 켜져 있을 때만 확인합니다'
            : typeof feedsOf(a.symbol) === 'string'
              ? (feedsOf(a.symbol) as string)
              : '';
        if (why) skipped.push({ symbol: a.list ? '관심목록' : codeOf(a.symbol), why });
        return !why;
      });
    // 앞날을 길게 잡을수록 좋지만 자리가 모자라면 줄인다
    for (let days = 45; ; days = Math.floor(days / 2)) {
      const until = now + days * DAY,
        ses: Record<string, [number, number][]> = {},
        feeds: Record<string, Feed[]> = {},
        alerts = [];
      for (const a of A) {
        const cal = calOf(a.symbol),
          s = always(a.symbol) ? '' : cal + (a.ext ? '+' : '');
        let lines;
        try {
          lines = await this.alerts.future(a, now, until);
        } catch (e) {
          if (days === 45) skipped.push({ symbol: codeOf(a.symbol), why: (e as Error).message });
          continue;
        }
        if (!lines.length) continue;
        feeds[a.symbol] ??= feedsOf(a.symbol) as Feed[];
        if (s && !ses[s]) {
          const c = calendars[cal],
            L: [number, number][] = [];
          for (let d = c.dayOf(now) - 1; d <= c.dayOf(until); d++)
            if (c.isOpen(d)) {
              const g = c.segments(d, !!a.ext);
              // 붙어 있는 구간은 하나로 잇는다
              for (const x of g) {
                const e = L.at(-1);
                if (e && e[1] >= x.start) e[1] = Math.max(e[1], x.end);
                else L.push([x.start, x.end]);
              }
            }
          ses[s] = L;
        }
        const iv = parseInterval(a.interval),
          p = lines[0].g[0][3];
        alerts.push({
          id: a.id,
          sym: a.symbol,
          code: codeOf(a.symbol),
          name: a.name,
          note: a.note,
          op: a.op,
          once: a.repeat === 'once',
          per: iv.kind === 'min' ? iv.n * 60 : iv.kind === 'week' ? 7 * iv.n * DAY : DAY,
          ...(iv.kind === 'week' ? { offset: 3 * DAY } : {}),
          ses: s,
          exp: a.expires ?? 0,
          push: a.push !== false,
          dg: digitsOf(a.symbol, p),
          lines,
        });
      }
      const drawn = alerts.some((a) => a.lines[0].k !== 'p'),
        plan = {
          alerts,
          feeds,
          ses,
          ch: this.channels(),
          until: alerts.length && (drawn || Object.keys(ses).length) ? until : 0,
        };
      if (JSON.stringify(plan).length < ROOM || days < 3) return { plan, skipped, count: alerts.length };
    }
  }
  private channels() {
    const { ntfy, telegramToken, telegramChat } = config.secrets,
      tg = telegramToken && telegramChat ? { tg: telegramToken, chat: telegramChat } : {};
    return { ...(ntfy ? { ntfy } : {}), ...tg, mail: !!this.saved?.mail || (!ntfy && !telegramToken) };
  }
  private async put() {
    this.stale = false;
    try {
      const { plan, skipped, count } = await this.plan(),
        hash = randomBytes(6).toString('hex');
      await this.say('put', { plan, hash, alerts: this.alerts.marks(), ack: this.ack });
      this.hash = hash;
      this.planned = Date.now();
      this.covered = count;
      this.skipped = skipped;
      this.until = plan.until;
    } catch (e) {
      this.stale = true;
      throw e;
    }
  }
  /** 웹 앱 주소로 연결한다. 연결을 확인하고 시험 알림까지 보낸다 */
  async connect(raw: string) {
    const url = raw.trim().replace(/\?.*$/, '');
    if (!/^https:\/\/script\.google\.com\/(a\/macros\/[\w.-]+|macros)\/s\/[\w-]{20,}\/exec$/.test(url))
      throw new Error('https://script.google.com/macros/s/ 로 시작하고 /exec 로 끝나는 웹 앱 주소를 넣어 주세요');
    const hi = await this.post({}, 40e3, url);
    if (!hi.fibo) throw new Error('Fibo 스크립트의 답이 아닙니다. 붙여넣은 글을 다시 확인해 주세요');
    return this.turn(async () => {
      const was = this.saved;
      this.saved = { url, key: was?.url === url ? was.key : randomBytes(24).toString('hex'), mail: was?.mail ?? false };
      try {
        await this.say('pair');
        const t = await this.probe();
        this.write();
        this.ack = 0;
        await this.pull();
        await this.put();
        return t;
      } catch (e) {
        this.saved = was;
        throw e;
      }
    }).then((t) => {
      this.start();
      return t;
    });
  }
  /** 구글에서 시세가 받아지는지와 휴대폰까지 가는지를 실제로 해 본다 */
  private async probe(quiet = false) {
    const ids = [...new Set(this.alerts.active().map((a) => a.symbol))]
        .filter((s) => typeof feedsOf(s) !== 'string')
        .slice(0, 4),
      base = ids.length ? ids : ['US:AAPL', 'BINANCE:BTCUSDT'],
      feeds = base.flatMap((s) =>
        (feedsOf(s) as Feed[])
          .slice(0, 3)
          .map((f) => ({ ...f, n: `${codeOf(s)} ${f.n}`, back: always(s) ? 1800 : 5 * DAY })),
      );
    return this.say('test', { ch: this.channels(), feeds: feeds.slice(0, 10), quiet }, 90e3);
  }
  test() {
    if (!this.saved) throw new Error('아직 연결하지 않았습니다');
    return this.turn(() => this.probe());
  }
  setMail(on: boolean) {
    if (!this.saved) return;
    this.saved.mail = on;
    this.write();
    this.touch();
  }
  private write() {
    fs.writeFileSync(this.file, JSON.stringify(this.saved), { mode: 0o600 });
  }
  async off() {
    if (!this.saved) return;
    await this.turn(async () => {
      try {
        await this.say('off');
      } finally {
        this.saved = null;
        fs.rmSync(this.file, { force: true });
        if (this.timer) clearInterval(this.timer);
        this.timer = null;
        this.met = 0;
        this.hash = this.error = '';
        this.covered = 0;
      }
    });
  }
  /** 끌 때 바로 넘겨준다. 말없이 꺼지면 5분 뒤에 스스로 넘겨받는다 */
  async stop() {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    if (!this.saved || !this.hash) return;
    await Promise.race([
      this.turn(async () => {
        if (this.stale) await this.put();
        await this.say('bye', { hash: this.hash, alerts: this.alerts.marks(), ack: this.ack }, 4000);
      }).catch(() => {}),
      new Promise((r) => setTimeout(r, 4500)),
    ]);
  }
}
