import { econKo } from './econ-ko.ts';
import { marketOf, codeOf, canonical, isCombo, legsOf } from '../shared/symbols.ts';
import { config } from './config.ts';
import type { Directory } from './directory.ts';
import type { Market } from './market.ts';
import { src } from './net.ts';

const plain = (s = '') =>
  s
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#0?39;|&apos;/g, "'")
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/<[^>]*>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
const link = (u: string) => {
  try {
    const x = new URL(u);
    return x.protocol === 'https:' || x.protocol === 'http:' ? x.href : '';
  } catch {
    return '';
  }
};
export interface News {
  title: string;
  url: string;
  at: number;
  from: string;
}
export interface Event {
  at: number;
  allDay: boolean;
  title: string;
  kind: '경제' | '실적' | '배당' | '분할' | '휴장';
  country?: string;
  impact?: '높음' | '보통' | '낮음';
  symbol?: string;
  forecast?: string;
  previous?: string;
}

export class Info {
  private m: Market;
  private d: Directory;
  private jobs = new Map<string, Promise<any>>();
  constructor(m: Market, d: Directory) {
    this.m = m;
    this.d = d;
  }
  /** 새 자료를 받되, 실패하면 옛 자료와 함께 그 사실을 알려 준다 */
  private async cached<T>(k: string, age: number, f: () => Promise<T>): Promise<{ data: T; error?: string }> {
    const hit = this.m.blob<T>(k, age);
    if (hit) return { data: hit };
    let p = this.jobs.get(k);
    if (!p) {
      p = f().finally(() => this.jobs.delete(k));
      this.jobs.set(k, p);
    }
    try {
      const data = await p;
      this.m.setBlob(k, data);
      return { data };
    } catch (e) {
      const old = this.m.blob<T>(k, Infinity);
      if (old) return { data: old, error: (e as Error).message };
      throw e;
    }
  }
  private async rss(url: string, from = ''): Promise<News[]> {
    const t = await (await src.news.get(url)).text();
    return [...t.matchAll(/<item>([\s\S]*?)<\/item>/g)]
      .map((m) => {
        const g = (k: string) => plain(new RegExp(`<${k}[^>]*>([\\s\\S]*?)</${k}>`).exec(m[1])?.[1]),
          s = g('source') || from;
        let title = g('title');
        if (s && title.endsWith(` - ${s}`)) title = title.slice(0, -s.length - 3);
        return { title, url: link(g('link')), at: Date.parse(g('pubDate')) || 0, from: s };
      })
      .filter((n) => n.title && n.url);
  }
  async news(id: string): Promise<{ data: News[]; error?: string }> {
    const c = legsOf(id);
    if (c) {
      // 계산한 차트는 안에 든 종목들의 소식을 합친다. 일부만 받았으면 그 사실도 함께 알린다
      const r = await Promise.allSettled([...new Set(c.ids)].map((x) => this.news(x))),
        ok = r.filter((x) => x.status === 'fulfilled').map((x) => x.value),
        bad = r.find((x) => x.status === 'rejected')?.reason as Error | undefined,
        seen = new Set<string>();
      if (!ok.length) throw bad;
      return {
        data: ok
          .flatMap((x) => x.data)
          .filter((n) => !seen.has(n.title) && seen.add(n.title))
          .sort((a, b) => b.at - a.at)
          .slice(0, 80),
        error: bad?.message ?? ok.find((x) => x.error)?.error,
      };
    }
    return this.cached<News[]>('news:' + id, 5 * 60e3, async () => {
      const e = this.d.get(id),
        c = codeOf(id),
        ko = e?.ko?.split(' ')[0],
        q =
          marketOf(id) === 'US'
            ? [
                this.rss(
                  `https://feeds.finance.yahoo.com/rss/2.0/headline?s=${encodeURIComponent(c.replace('.', '-'))}&region=US&lang=en-US`,
                  'Yahoo Finance',
                ),
                this.rss(
                  `https://news.google.com/rss/search?q=${encodeURIComponent((ko && /[가-힣]/.test(ko) ? ko : c) + ' 주가 when:7d')}&hl=ko&gl=KR&ceid=KR:ko`,
                ),
              ]
            : [
                this.rss(
                  `https://news.google.com/rss/search?q=${encodeURIComponent(`${ko ?? e?.name ?? c} when:7d`)}&hl=ko&gl=KR&ceid=KR:ko`,
                ),
              ];
      const r = await Promise.allSettled(q),
        ok = r.filter((x) => x.status === 'fulfilled').flatMap((x) => x.value);
      if (!ok.length && r.some((x) => x.status === 'rejected'))
        throw (r.find((x) => x.status === 'rejected') as PromiseRejectedResult).reason;
      const seen = new Set<string>();
      return ok
        .filter((n) => !seen.has(n.title) && seen.add(n.title))
        .sort((a, b) => b.at - a.at)
        .slice(0, 80);
    });
  }
  async events(symbols: string[]) {
    const out: Event[] = [],
      notes: string[] = [];
    const eco = this.cached<Event[]>('econ2', 4 * 36e5, async () => {
      const j = await src.econ.json<any[]>('https://nfs.faireconomy.media/ff_calendar_thisweek.json');
      return j
        .filter((x) => ['USD', 'KRW', 'EUR', 'CNY', 'JPY'].includes(x.country))
        .map((x) => ({
          at: Date.parse(x.date),
          allDay: x.impact === 'Holiday',
          title: econKo(String(x.title), String(x.country)),
          kind: x.impact === 'Holiday' ? ('휴장' as const) : ('경제' as const),
          country: x.country,
          impact:
            x.impact === 'High' ? ('높음' as const) : x.impact === 'Medium' ? ('보통' as const) : ('낮음' as const),
          forecast: x.forecast || undefined,
          previous: x.previous || undefined,
        }));
    }).then(
      (r) => {
        out.push(...r.data);
        if (r.error) notes.push(`경제 일정이 최신이 아닙니다: ${r.error}`);
      },
      (e) => {
        notes.push(`경제 일정을 받지 못했습니다: ${e.message}`);
      },
    );
    const fed = this.cached<Event[]>('fomc', 7 * 864e5, async () => {
      const t = await (await src.econ.get('https://www.federalreserve.gov/monetarypolicy/fomccalendars.htm')).text(),
        ev = parseFomc(t);
      if (!ev.length) throw new Error('FOMC 일정 형식이 바뀌었습니다');
      return ev;
    }).then(
      (r) => {
        out.push(...r.data);
      },
      (e) => {
        notes.push(`FOMC 일정을 받지 못했습니다: ${e.message}`);
      },
    );
    const ern = config.secrets.alphaVantage
      ? this.cached<Record<string, [string, string, string]>>('earnings', 20 * 36e5, async () => {
          const t = await (
            await src.alpha.get(
              `https://www.alphavantage.co/query?function=EARNINGS_CALENDAR&horizon=3month&apikey=${config.secrets.alphaVantage}`,
              { timeout: 20000, retry: 0 },
            )
          ).text();
          return parseEarnings(t);
        }).then(
          (r) => {
            for (const s of symbols) {
              const e = r.data[codeOf(s)];
              if (marketOf(s) === 'US' && e)
                out.push({
                  at: Date.parse(e[0]),
                  allDay: true,
                  title: `${codeOf(s)} 실적 발표${e[2] === 'pre-market' ? ' (장 전)' : e[2] === 'post-market' ? ' (장 마감 후)' : ''}`,
                  kind: '실적',
                  symbol: s,
                  forecast: e[1] ? `주당 ${e[1]}` : undefined,
                });
            }
            if (r.error) notes.push(`실적 일정이 최신이 아닙니다: ${r.error}`);
          },
          (e) => {
            notes.push(`실적 일정을 받지 못했습니다: ${e.message}`);
          },
        )
      : notes.push(
          '실적 발표일은 무료 Alpha Vantage 키가 있어야 받을 수 있습니다. 카드 등록 없이 만들 수 있고, 설명서에 넣는 방법이 있습니다.',
        );
    let late = false;
    await Promise.race([
      Promise.all([eco, fed, ern]),
      new Promise((r) =>
        setTimeout(() => {
          late = true;
          r(0);
        }, 2500),
      ),
    ]);
    const all = [...out];
    for (const s of new Set(symbols.flatMap((x) => legsOf(x)?.ids ?? [x]))) {
      const i = this.m.peek(s, '1d')?.info;
      if (!i) continue;
      for (const d of i.dividends.slice(-6))
        all.push({ at: d.t * 1000, allDay: true, title: `${codeOf(s)} 배당락 ${d.amount}`, kind: '배당', symbol: s });
      for (const d of i.splits)
        all.push({
          at: d.t * 1000,
          allDay: true,
          title: `${codeOf(s)} 주식분할 ${d.ratio}:1`,
          kind: '분할',
          symbol: s,
        });
    }
    return { late, events: all.filter((e) => Number.isFinite(e.at)).sort((a, b) => a.at - b.at), notes };
  }
  // ── 스크리너 대상 ──
  async universe(u: string, watch: string[]): Promise<{ id: string; name: string; sector?: string }[]> {
    if (u === 'watch')
      return watch.map((id) => ({
        id,
        name: isCombo(id) ? this.d.combo(id).name : (this.d.get(id)?.ko ?? this.d.get(id)?.name ?? codeOf(id)),
      }));
    if (u === 'crypto')
      return (
        await this.cached<{ id: string; name: string }[]>('uni:crypto', 864e5, async () => {
          const j = await src.binance.json<any[]>('https://api.binance.com/api/v3/ticker/24hr?type=MINI', {
            timeout: 20000,
          });
          return j
            .filter(
              (x) =>
                /USDT$/.test(x.symbol) && !/^(USDC|FDUSD|TUSD|EUR|DAI|USD1|USDE|XUSD|BFUSD|RLUSD)USDT$/.test(x.symbol),
            )
            .sort((a, b) => +b.quoteVolume - +a.quoteVolume)
            .slice(0, 100)
            .map((x) => ({
              id: `BINANCE:${x.symbol}`,
              name: this.d.get(`BINANCE:${x.symbol}`)?.ko ?? x.symbol.replace('USDT', ''),
            }));
        })
      ).data;
    if (u === 'kospi' || u === 'kosdaq')
      return (
        await this.cached<{ id: string; name: string }[]>('uni:' + u, 864e5, async () => {
          const n = u === 'kospi' ? 200 : 100,
            r = await Promise.all(
              Array.from({ length: n / 100 }, (_, i) =>
                src.naver.json(
                  `https://m.stock.naver.com/api/stocks/marketValue/${u.toUpperCase()}?page=${i + 1}&pageSize=100`,
                ),
              ),
            );
          return r
            .flatMap((j) => j.stocks)
            .filter((s: any) => s.stockEndType === 'stock')
            .map((s: any) => ({ id: `KR:${s.itemCode}`, name: s.stockName }));
        })
      ).data;
    const page = u === 'ndx' ? 'List_of_NASDAQ-100_companies' : 'List_of_S%26P_500_companies';
    return (
      await this.cached<{ id: string; name: string; sector?: string }[]>('uni:' + u, 7 * 864e5, async () => {
        const j = await src.files.json(
            `https://en.wikipedia.org/w/api.php?action=parse&page=${page}&prop=text&format=json`,
            { headers: { 'user-agent': 'personal-chart/1.0' }, timeout: 20000 },
          ),
          html: string = j.parse.text['*'],
          table = html.match(/<table[^>]*id="constituents"[\s\S]*?<\/table>/)?.[0] ?? '';
        const heads = [...table.matchAll(/<th[^>]*>([\s\S]*?)<\/th>/g)].map((h) => plain(h[1])),
          sec = Math.max(
            2,
            heads.findIndex((h) => /Sector|Industry\b(?!.*Sub)/.test(h) && !/Sub/.test(h)),
          );
        const rows = [...table.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/g)]
            .map((r) => [...r[1].matchAll(/<td[^>]*>([\s\S]*?)<\/td>/g)].map((c) => plain(c[1])))
            .filter((c) => c.length > 2),
          out = rows
            .map((c) => ({
              id: canonical(`US:${c[0]}`)!,
              name: this.d.get(`US:${c[0]}`)?.ko ?? c[1],
              sector: SECTOR[c[sec]] ?? c[sec],
            }))
            .filter((x) => x.id && /^US:[A-Z.]{1,7}$/.test(x.id));
        if (out.length < 80) throw new Error('구성 종목 목록을 읽지 못했습니다');
        return out;
      })
    ).data;
  }
}
const SECTOR: Record<string, string> = {
  'Information Technology': '정보기술',
  'Health Care': '헬스케어',
  Financials: '금융',
  'Consumer Discretionary': '임의소비재',
  'Communication Services': '통신',
  Industrials: '산업재',
  'Consumer Staples': '필수소비재',
  Energy: '에너지',
  Utilities: '유틸리티',
  'Real Estate': '부동산',
  Materials: '소재',
  Technology: '기술',
  Telecommunications: '통신',
  'Basic Materials': '소재',
};
const MON = [
  'january',
  'february',
  'march',
  'april',
  'may',
  'june',
  'july',
  'august',
  'september',
  'october',
  'november',
  'december',
];
export function parseFomc(html: string): Event[] {
  const out: Event[] = [],
    parts = html.split(/(\d{4}) FOMC Meetings/);
  for (let i = 1; i < parts.length; i += 2)
    for (const m of parts[i + 1].matchAll(
      /fomc-meeting__month[^>]*>\s*(?:<strong>)?([A-Za-z/]+)[\s\S]*?fomc-meeting__date[^>]*>\s*(\d+)(?:-(\d+))?/g,
    )) {
      const names = m[1].toLowerCase().split('/'),
        mo = MON.findIndex((x) => x.startsWith(names.at(-1)!.slice(0, 3))),
        d = +(m[3] ?? m[2]);
      if (mo < 0) continue;
      const day = Date.UTC(+parts[i], mo, d);
      out.push({
        at: day + 19 * 36e5,
        allDay: false,
        title: 'FOMC 금리 결정',
        kind: '경제',
        country: 'USD',
        impact: '높음',
      });
    }
  return out.filter((e) => e.at > Date.now() - 90 * 864e5);
}
export function parseEarnings(csv: string): Record<string, [string, string, string]> {
  const [head, ...rows] = csv.trim().split(/\r?\n/),
    h = head.split(','),
    at = (k: string) => h.indexOf(k);
  if (at('symbol') < 0 || at('reportDate') < 0)
    throw new Error(
      /limit|premium/i.test(csv) ? '하루 요청 한도를 넘었습니다' : '키가 올바르지 않거나 응답 형식이 바뀌었습니다',
    );
  const out: Record<string, [string, string, string]> = {};
  for (const r of rows) {
    const c = r.match(/("([^"]|"")*"|[^,]*)(,|$)/g)!.map((x) => x.replace(/,$/, '').replace(/^"|"$/g, ''));
    const s = c[at('symbol')];
    if (s && !Object.hasOwn(out, s))
      out[s] = [c[at('reportDate')], c[at('estimate')] ?? '', c[at('timeOfTheDay')] ?? ''];
  }
  return out;
}
