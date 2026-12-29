import { BUNDLES, COMBOS } from '../shared/instruments.ts';
import {
  comboName,
  EXCHANGES,
  isCombo,
  MACRO,
  SPECIAL,
  VENUES,
  canonical,
  codeOf,
  hasQuotes,
  isCrypto,
  marketOf,
} from '../shared/symbols.ts';
import type { Kind } from '../shared/instruments.ts';
import { chosung, isChosung } from '../shared/hangul.ts';
import { log } from './config.ts';
import { splitPair, venues } from './crypto.ts';
import type { Market } from './market.ts';
import { src } from './net.ts';
import { setKosdaq, setYahoo } from './providers.ts';
import { US_ALIAS, US_KO } from './names-ko.ts';
import { WORLD } from './world.ts';

export interface Entry {
  id: string;
  code: string;
  name: string;
  ko?: string;
  ex: string;
  type: Kind;
  w: number;
}
/** 찾기 화면의 묶음 → 종류 */
export const GROUPS: Record<string, Kind[]> = {
  주식: ['주식'],
  ETF: ['ETF'],
  코인: ['코인', '코인 선물'],
  지수: ['지수'],
  환율: ['환율'],
  원자재: ['원자재'],
  선물: ['선물', '코인 선물'],
  금리: ['금리', '경제지표'],
  비율: ['비율'],
};
const text = (s: string) =>
  s
    .replace(/&amp;/g, '&')
    .replace(/&#39;/g, "'")
    .replace(/&nbsp;/g, ' ')
    .trim();
const US_EX: Record<string, string> = {
  Q: 'NASDAQ',
  N: 'NYSE',
  A: 'NYSE American',
  P: 'NYSE Arca',
  Z: 'Cboe BZX',
  V: 'IEX',
};
const WORLD_ALSO = new Map(WORLD.map((x) => [x.id, x.also]));
/** 우리말로 찾을 때 쓰는 이름. 다른 이름(구글, 큐큐큐 …)도 함께 찾는다 */
const search = (e: Entry) =>
  `${e.ko ?? ''} ${(e.id.startsWith('US:') ? US_ALIAS[e.code] : (SPECIAL[e.id]?.also ?? COMBOS[e.id]?.also ?? WORLD_ALSO.get(e.id))) ?? ''}`.trim();
/** 거래소마다 얼마나 앞에 보일지. 같은 코인이 여러 거래소에 있으면 거래가 많은 곳부터 */
const VENUE_W: Record<string, number> = {
  BINANCE: 16,
  UPBIT: 15,
  BITHUMB: 9,
  COINBASE: 8,
  BYBIT: 7,
  OKX: 7,
  BITSTAMP: 5,
  KRAKEN: 5,
  BITGET: 4,
  BITFINEX: 3,
  KUCOIN: 3,
  GATE: 2,
  MEXC: 2,
};
/** 바이낸스 무기한 선물 가운데 코인이 아닌 것 */
const GOODS: Record<string, string> = {
  XAU: '금',
  XAG: '은',
  XPT: '백금',
  XPD: '팔라듐',
  CL: 'WTI 원유',
  BZ: '브렌트유',
  COPPER: '구리',
  NATGAS: '천연가스',
};
/** Yahoo 접미사 → 거래소 */
const BY_SFX = Object.entries(EXCHANGES).flatMap(([m, e]) => e.sfx.map((s) => [s, m] as const));
const BY_YAHOO = new Map(Object.entries(SPECIAL).map(([id, s]) => [s.code, id]));
/** 종목 사전. 거래소의 공식 목록(나스닥 트레이더, 한국거래소 KIND, 코인 거래소들)을 받아 일주일 동안 쓴다. */
/** 점수가 비슷하면 먼저 보일 종목. "삼성"에 삼성전자, "금"에 금 선물이 앞에 온다 */
const POPULAR = new Set(BUNDLES.flatMap((b) => b.items));
export class Directory {
  private all: Entry[] = [];
  private keys: { e: Entry; code: string; name: string; ko: string; cho: string; words: Set<string> | null }[] = [];
  private byId = new Map<string, Entry>();
  private m: Market;
  ready: Promise<void>;
  private kosdaq = new Set<string>();
  constructor(m: Market) {
    this.m = m;
    setKosdaq((c) => (this.kosdaq.has(c) ? 'KQ' : this.byId.has(`KR:${c}`) ? 'KS' : undefined));
    this.index(this.known());
    this.ready = this.load();
  }
  private index(list: Entry[]) {
    const sp: Entry[] = [
      ...Object.entries(SPECIAL).map(([id, s], i): Entry => ({
        id,
        code: codeOf(id),
        name: s.name,
        ko: s.name,
        ex: '',
        type: s.kind,
        // 표에 적은 순서가 곧 많이 찾는 순서다
        w: 60 - Math.min(20, i / 10),
      })),
      ...Object.keys(COMBOS).map((id, i): Entry => ({ ...this.formed(id), w: 20 - i })),
      ...Object.entries(MACRO).map(([c, m], i): Entry => ({
        id: `FRED:${c}`,
        code: c,
        name: m.name,
        ko: m.name,
        ex: 'FRED',
        type: '경제지표',
        w: 30 - i / 10,
      })),
      ...WORLD.map((x, i): Entry => ({
        id: x.id,
        code: codeOf(x.id),
        name: x.also,
        ko: x.ko,
        ex: EXCHANGES[marketOf(x.id)].name,
        type: / ETF|2배/.test(x.ko) ? 'ETF' : '주식',
        w: 26 - i / 40,
      })),
    ];
    this.all = [...sp, ...list];
    this.byId = new Map(this.all.map((e) => [e.id, e]));
    this.keys = this.all.map((e) => ({
      e,
      code: e.code.toLowerCase(),
      name: e.name.toLowerCase(),
      ko: search(e).toLowerCase().replace(/\s/g, ''),
      cho: chosung(search(e)).replace(/\s/g, ''),
      words: SPECIAL[e.id] ? new Set(search(e).toLowerCase().split(/\s+/)) : null,
    }));
  }
  private async part(k: string, f: () => Promise<Entry[]>): Promise<Entry[]> {
    const hit = this.m.blob<Entry[]>('dir4:' + k, 7 * 864e5);
    if (hit) return hit;
    try {
      const r = await f();
      if (r.length) {
        this.m.setBlob('dir4:' + k, r);
        return r;
      }
      throw new Error('빈 목록');
    } catch (e) {
      log('종목 목록을 받지 못함', k, e as Error);
      return this.m.blob<Entry[]>('dir4:' + k, Infinity) ?? [];
    }
  }
  /** 목록을 받기 전에도 많이 찾는 종목은 바로 찾아지게 한다 */
  private known(): Entry[] {
    return Object.entries(US_KO).map(([code, ko]) => ({
      id: `US:${code}`,
      code,
      name: ko,
      ko,
      ex: '미국',
      type: /ETF|\d배|커버드콜|섹터|국채|채권|회사채|장기채/.test(ko) ? 'ETF' : '주식',
      w: 50,
    }));
  }
  /** 거래소마다 따로 받아, 하나가 느리거나 실패해도 나머지는 도착하는 대로 쓴다 */
  private async load() {
    const got: Record<string, Entry[]> = { us: this.known() },
      jobs: [string, () => Promise<Entry[]>][] = [
        ['us', () => this.us()],
        ['kr', () => this.kr()],
        ['kretf', () => this.krFunds()],
        ...Object.keys(VENUES).map((v): [string, () => Promise<Entry[]>] => ['coin:' + v, () => this.coins(v)]),
      ];
    await Promise.all(
      jobs.map(async ([k, f]) => {
        const l = await this.part(k, f);
        if (!l.length) return;
        got[k] = l;
        if (k === 'kr') for (const e of l) if (e.ex === '코스닥') this.kosdaq.add(e.code);
        this.index(Object.values(got).flat());
      }),
    );
  }
  private async us(): Promise<Entry[]> {
    const t = await (await src.files.get('https://www.nasdaqtrader.com/dynamic/SymDir/nasdaqtraded.txt')).text(),
      out: Entry[] = [];
    for (const l of t.split('\n').slice(1)) {
      const c = l.split('|');
      if (c.length < 11 || c[0] !== 'Y' || c[7] === 'Y' || /[$^]/.test(c[1])) continue;
      const etf = c[5] === 'Y',
        name = text(c[2])
          .replace(
            /\s*-?\s*(Common Stock|Class [A-Z] Common Stock|Ordinary Shares?|American Depositary Shares?.*|Common Shares)\s*$/i,
            '',
          )
          .trim();
      out.push({
        id: `US:${c[1]}`,
        code: c[1],
        name,
        ko: US_KO[c[1]],
        ex: US_EX[c[3]] ?? c[3],
        type: etf ? 'ETF' : '주식',
        w: US_KO[c[1]] ? 50 : /warrant|\bunits?\b|\brights?\b|preferred|notes due/i.test(c[2]) ? 0 : etf ? 6 : 10,
      });
    }
    return out;
  }
  private async kr(): Promise<Entry[]> {
    const t = new TextDecoder('euc-kr').decode(
        await (
          await src.files.get('https://kind.krx.co.kr/corpgeneral/corpList.do?method=download&searchType=13', {
            timeout: 20000,
          })
        ).arrayBuffer(),
      ),
      out: Entry[] = [];
    for (const r of t.matchAll(/<tr>([\s\S]*?)<\/tr>/g)) {
      const c = [...r[1].matchAll(/<td[^>]*>([\s\S]*?)<\/td>/g)].map((m) => text(m[1]));
      if (c.length < 4 || !/^[0-9A-Z]{6}$/.test(c[2])) continue;
      const ex = /유가/.test(c[1]) ? '코스피' : /코스닥/.test(c[1]) ? '코스닥' : '코넥스';
      out.push({
        id: `KR:${c[2]}`,
        code: c[2],
        name: c[0],
        ko: c[0],
        ex,
        type: '주식',
        w: ex === '코스피' ? 20 : ex === '코스닥' ? 12 : 2,
      });
    }
    return out;
  }
  /** 한국의 ETF와 ETN. 한국거래소 KIND 목록에는 회사만 있다 */
  private async krFunds(): Promise<Entry[]> {
    const get = async (k: 'etf' | 'etn') => {
      const b = await (
          await src.naver.get(`https://finance.naver.com/api/sise/${k}ItemList.nhn`, { timeout: 15000 })
        ).arrayBuffer(),
        j = JSON.parse(new TextDecoder('euc-kr').decode(b));
      return ((j?.result?.[k + 'ItemList'] ?? []) as any[])
        .filter((x) => /^[0-9A-Z]{6}$/.test(x.itemcode))
        .map((x): Entry => ({
          id: `KR:${x.itemcode}`,
          code: x.itemcode,
          name: x.itemname,
          ko: x.itemname,
          ex: k === 'etf' ? '코스피' : '코스피 ETN',
          type: 'ETF',
          w: k === 'etf' ? 6 + Math.min(10, Math.log10((x.marketSum ?? 0) + 1) * 1.8) : 1,
        }));
    };
    const [f, n] = await Promise.all([get('etf'), get('etn').catch(() => [])]);
    return [...f, ...n];
  }
  private koCoins: Promise<Map<string, { ko: string; en: string }>> | null = null;
  /** 코인의 우리말 이름은 한국 거래소의 목록에서 가져온다 */
  private coinNames() {
    this.koCoins ??= (async () => {
      const L = await Promise.all([
        src.bithumb.json<any[]>('https://api.bithumb.com/v1/market/all').catch(() => []),
        src.upbit.json<any[]>('https://api.upbit.com/v1/market/all').catch(() => []),
      ]);
      return new Map(L.flat().map((m) => [m.market.split('-')[1], { ko: m.korean_name, en: m.english_name }]));
    })();
    return this.koCoins;
  }
  private async coins(v: string): Promise<Entry[]> {
    const [L, names] = await Promise.all([venues[v].list(), this.coinNames()]),
      w = VENUE_W[v] ?? 1;
    return L.flatMap((x): Entry[] => {
      const id = `${v}:${x.code}`,
        p = splitPair(x.code);
      // 이름을 되돌려 읽을 수 없는 짝은 시세도 받을 수 없다
      if (canonical(id) !== id || p?.base !== x.base || p.quote !== x.quote || (p.perp && !VENUES[v].perp)) return [];
      const n = names.get(x.base),
        ko = n?.ko ?? GOODS[x.base] ?? (p.perp ? US_KO[x.base]?.split('=')[0] : undefined),
        main = v === 'UPBIT' || v === 'BITHUMB' ? x.quote === 'KRW' : /^(USDT|USD)$/.test(x.quote);
      return [
        {
          id,
          code: x.code,
          name: n?.en ?? x.base,
          ko: ko && p.perp ? `${ko} 무기한` : ko,
          ex: VENUES[v].name,
          type: p.perp ? '코인 선물' : '코인',
          w:
            (main ? w : Math.min(1, w / 10)) * (p.perp ? 0.6 : 1) + (main ? Math.log10(x.value + 1) * (w / 16) * 2 : 0),
        },
      ];
    });
  }
  get(id: string) {
    return this.byId.get(id);
  }
  get size() {
    return this.all.length;
  }
  /** 계산한 차트: 이름은 "팔란티어 ÷ 나스닥 100 ETF"처럼 안에 든 종목으로 짓는다 */
  private formed(id: string): Entry {
    const nm = (x: string) => {
        const e = this.byId.get(x);
        return SPECIAL[x]?.name ?? (isCrypto(x) ? codeOf(x) : e?.ko || e?.name || codeOf(x));
      },
      name = comboName(id, nm);
    return {
      id,
      code: codeOf(id),
      name,
      ko: name,
      ex: /[-+][A-Z0-9_]+:/.test(id) ? '차이' : '비율',
      type: '비율',
      w: 0,
    };
  }
  combo(id: string): Entry {
    return this.formed(id);
  }
  /** "PLTR/QQQ", "금 / 은", "브렌트 - WTI"처럼 적으면 각각 찾아 비율·차이 차트를 만들어 준다 */
  private formula(q: string): Entry[] {
    const p = q.split(/\s*([/÷*×])\s*|\s+([-−+])\s+/).filter((x) => x !== undefined);
    if (p.length < 3 || p.length > 7 || p.length % 2 === 0) return [];
    const L = p
      .filter((_, i) => i % 2 === 0)
      .map((x) => (x.trim() ? this.search(x, '', 6).filter((e) => !isCombo(e.id)) : []));
    if (L.some((x) => !x.length)) return [];
    const op = (s: string) => ({ '÷': '/', '×': '*', '−': '-' })[s] ?? s,
      make = (last: Entry) =>
        L.map((x, i) => (i ? op(p[i * 2 - 1]) : '') + (i === L.length - 1 ? last : x[0]).id).join('');
    return [...new Set(L.at(-1)!.slice(0, 4).map(make))].map((id) => this.combo(id));
  }
  /** 낱말 없이 묶음만 골랐을 때: 그 묶음에서 많이 찾는 것부터 */
  browse(type: string, limit = 120): Entry[] {
    const T = new Set(GROUPS[type] ?? []);
    return this.all
      .filter((e) => T.has(e.type))
      .sort((a, b) => b.w - a.w)
      .slice(0, limit);
  }
  search(q0: string, type = '', limit = 40): Entry[] {
    if (/[/÷*×]|\s[-−+]\s|:.*[-+][A-Z0-9_]+:/i.test(q0)) {
      // USD/KRW, BTC/USDT, BRK/B처럼 원래 한 종목을 그렇게 적은 것이 먼저다
      const p = /^\s*([a-z0-9]+)\s*\/\s*([a-z0-9]+)\s*$/i.exec(q0),
        re = p && new RegExp(`^${p[1]}[.]?${p[2]}$`, 'i'),
        G = type && GROUPS[type],
        rank = (e: Entry) => e.w + (POPULAR.has(e.id) ? 8 : 0),
        same = re
          ? this.all
              .filter((e) => re.test(e.code) && (!G || G.includes(e.type)))
              .sort((a, b) => rank(b) - rank(a))
              .slice(0, limit)
          : [],
        exact = canonical(q0),
        f = [
          ...(exact && isCombo(exact) && hasQuotes(exact) ? [this.combo(exact)] : []),
          ...same,
          ...(same.length ? [] : this.formula(q0)),
        ].filter((e, i, L) => L.findIndex((x) => x.id === e.id) === i);
      if (f.length) return f;
    }
    const m = /^([a-z_]{2,15}):(.*)$/i.exec(q0.trim()),
      // "OKX:BTC"처럼 거래소를 적으면 그 거래소에서만 찾는다
      only = m ? marketOf(canonical(`${m[1]}:X`) ?? 'X:') : '',
      q = (m ? m[2] : q0).trim().toLowerCase(),
      k = q.replace(/\s/g, ''),
      T = type ? new Set(GROUPS[type] ?? []) : null;
    if (!k) return only ? this.all.filter((e) => marketOf(e.id) === only).slice(0, limit) : [];
    const cho = isChosung(k),
      out: [number, Entry][] = [];
    for (const x of this.keys) {
      if ((T && !T.has(x.e.type)) || (only && marketOf(x.e.id) !== only)) continue;
      let s = 0;
      if (cho) s = x.cho.startsWith(k) ? 60 : x.cho.includes(k) ? 30 : 0;
      else if (x.code === k) s = 200;
      else if (x.ko && x.ko === k) s = 190;
      // "WTI"는 같은 코드의 작은 회사보다 원유를 먼저 보여 준다
      else if (x.words?.has(k)) s = 180;
      else if (x.code.startsWith(k)) s = 100 - (x.code.length - k.length) * 4;
      else if (x.ko.startsWith(k)) s = 95;
      else if (x.name.startsWith(q)) s = 80;
      else if (x.ko.includes(k)) s = 50;
      else if (x.name.includes(' ' + q)) s = 45;
      else if (q.length > 2 && x.name.includes(q)) s = 25;
      if (s) out.push([s + x.e.w + (POPULAR.has(x.e.id) ? 8 : 0), x.e]);
    }
    const r = out
      .sort((a, b) => b[0] - a[0] || a[1].code.length - b[1].code.length || (a[1].code < b[1].code ? -1 : 1))
      .slice(0, limit)
      .map((x) => x[1]);
    return r;
  }
  /** 목록에 없는 종목(해외 주식, 새로 상장한 종목)은 네이버와 Yahoo의 검색으로 보충한다 */
  async more(q: string, type = ''): Promise<Entry[]> {
    if (q.length < 2 || (type && !['주식', 'ETF'].includes(type)) || isChosung(q)) return [];
    const L = await Promise.all([this.naver(q), /[가-힣]/.test(q) ? [] : this.yahoo(q)]);
    return L.flat().map((e) => {
      const have = this.byId.get(e.id);
      if (!have) this.byId.set(e.id, e);
      return have ?? e;
    });
  }
  private async naver(q: string): Promise<Entry[]> {
    if (!/[가-힣]|^\d{4,6}$|^[0-9A-Z]{6}$/i.test(q)) return [];
    const EX: Record<string, string> = {
      TOKYO: 'TSE',
      HONG_KONG: 'HKEX',
      SHANGHAI: 'SSE',
      SHENZHEN: 'SZSE',
      HOCHIMINH: 'HOSE',
      HO_CHI_MINH: 'HOSE',
      HANOI: 'HOSE',
    };
    try {
      const j = await src.naver.json(
        `https://ac.stock.naver.com/ac?q=${encodeURIComponent(q.slice(0, 40))}&target=stock,worldstock`,
        { hot: true, timeout: 4000 },
      );
      return (j.items ?? []).flatMap((i: any): Entry[] => {
        const code = String(i.code);
        if (i.nationCode === 'KOR') {
          if (!/^[0-9A-Z]{6}$/.test(code)) return [];
          if (i.typeCode === 'KOSDAQ') this.kosdaq.add(code);
          const etf = /^(KODEX|TIGER|ACE|RISE|SOL|PLUS|HANARO|KBSTAR|KOSEF|ARIRANG|KIWOOM|1Q|TIME)\b/i.test(i.name);
          return [
            {
              id: `KR:${code}`,
              code,
              name: i.name,
              ko: i.name,
              ex: i.typeName ?? '코스피',
              type: etf ? 'ETF' : '주식',
              w: 5,
            },
          ];
        }
        const m = i.nationCode === 'USA' ? 'US' : EX[i.typeCode],
          id = m && canonical(`${m}:${code}`);
        return id
          ? [
              {
                id,
                code: codeOf(id),
                name: i.name,
                ko: i.name,
                ex: m === 'US' ? i.typeCode : EXCHANGES[m].name,
                type: '주식',
                w: 4,
              },
            ]
          : [];
      });
    } catch {
      return [];
    }
  }
  private async yahoo(q: string): Promise<Entry[]> {
    try {
      const j = await src.yahoo.json(
        `https://query1.finance.yahoo.com/v1/finance/search?q=${encodeURIComponent(q.slice(0, 40))}&quotesCount=20&newsCount=0&listsCount=0`,
        { hot: true, timeout: 4000 },
      );
      return (j.quotes ?? []).flatMap((x: any): Entry[] => {
        const s = String(x.symbol ?? ''),
          name = String(x.longname ?? x.shortname ?? s).trim(),
          type: Kind = x.quoteType === 'ETF' ? 'ETF' : '주식',
          sp = BY_YAHOO.get(s);
        if (sp) return [this.byId.get(sp)!];
        if (!['EQUITY', 'ETF', 'MUTUALFUND'].includes(x.quoteType)) return [];
        const kr = /^([0-9A-Z]{6})\.(KS|KQ)$/.exec(s);
        if (kr) {
          if (kr[2] === 'KQ') this.kosdaq.add(kr[1]);
          return [{ id: `KR:${kr[1]}`, code: kr[1], name, ex: kr[2] === 'KQ' ? '코스닥' : '코스피', type, w: 5 }];
        }
        const f = BY_SFX.find(([e]) => s.endsWith(e)),
          raw = f ? s.slice(0, -f[0].length) : s;
        if (!f && s.includes('.')) return []; // 우리가 지원하지 않는 거래소
        const id = canonical(f ? `${f[1]}:${f[1].startsWith('OMX') ? raw.replace(/-/g, '_') : raw}` : `US:${raw}`);
        if (!id) return [];
        if (f && EXCHANGES[f[1]].sfx.length > 1) setYahoo(id, s);
        return [{ id, code: codeOf(id), name, ex: f ? EXCHANGES[f[1]].name : (x.exchDisp ?? '미국'), type, w: 3 }];
      });
    } catch {
      return [];
    }
  }
}
