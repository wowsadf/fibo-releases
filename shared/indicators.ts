import { intervalSeconds, parseInterval, type Bars } from './bars.ts';
import type { Calendar } from './calendar.ts';
import * as T from './ta.ts';

/** 색은 테마가 정한다: c1~c8, up, down, mute */
export type Tone = 'c1' | 'c2' | 'c3' | 'c4' | 'c5' | 'c6' | 'c7' | 'c8' | 'up' | 'down' | 'mute';
export interface PlotDef {
  id: string;
  name: string;
  kind: 'line' | 'hist' | 'dots' | 'columns';
  color: Tone;
  dash?: boolean;
  width?: number;
  shift?: string;
  sign?: boolean;
  /** 기간마다 가로로 긋고, 끝에 이 이름을 적는다 */
  step?: string;
}
export interface InputDef {
  id: string;
  name: string;
  def: number | string;
  type: 'int' | 'num' | 'source' | 'pick';
  min?: number;
  max?: number;
  step?: number;
  pick?: [string, string][];
}
export interface Indicator {
  name: string;
  short: string;
  group: '추세' | '가격대' | '모멘텀' | '변동성' | '거래량' | '패턴';
  pane: 'main' | 'own';
  inputs: InputDef[];
  plots: PlotDef[];
  bands?: [string, string][];
  hlines?: number[];
  range?: [number, number];
  desc: string;
  /** 지난 기간(하루, 한 주…)의 봉에서 셈한다. 설정의 per가 기간이다 */
  per?: boolean;
  calc(b: Bars, v: Record<string, never>, cal: Calendar): Record<string, T.Arr>;
}
const N = (def: number, name = '기간', id = 'n'): InputDef => ({ id, name, def, type: 'int', min: 1, max: 1000 });
const F = (id: string, name: string, def: number, step = 0.1, min = 0, max = 100): InputDef => ({
  id,
  name,
  def,
  type: 'num',
  step,
  min,
  max,
});
const PER: InputDef[] = [
  {
    id: 'per',
    name: '기간',
    def: 'auto',
    type: 'pick',
    pick: [
      ['auto', '알맞게'],
      ['1D', '하루'],
      ['1W', '한 주'],
      ['1M', '한 달'],
      ['12M', '한 해'],
    ],
  },
  { id: 'back', name: '보일 기간의 수', def: 2, type: 'int', min: 1, max: 50 },
];
const S: InputDef = { id: 'src', name: '기준 값', def: 'close', type: 'source' };
const line = (id: string, name: string, color: Tone, o: Partial<PlotDef> = {}): PlotDef => ({
  id,
  name,
  kind: 'line',
  color,
  ...o,
});
type V = Record<string, never>;
const each = (n: number, f: (i: number) => number) => {
  const o = new Float64Array(n);
  for (let i = 0; i < n; i++) o[i] = f(i);
  return o;
};
const ma = (
  name: string,
  short: string,
  color: Tone,
  def: number,
  desc: string,
  f: (s: T.Arr, n: number, b: Bars) => T.Arr,
): Indicator => ({
  name,
  short,
  desc,
  group: '추세',
  pane: 'main',
  inputs: [N(def), S],
  plots: [line('ma', short, color)],
  calc: (b, v: V) => ({ ma: f(T.src(b, v.src), v.n, b) }),
});

const defs = {
  sma: ma('단순 이동평균', 'SMA', 'c1', 20, '최근 n봉 종가의 평균', (s, n) => T.sma(s, n)),
  ema: ma('지수 이동평균', 'EMA', 'c2', 20, '최근 값에 더 무게를 둔 평균', (s, n) => T.ema(s, n)),
  wma: ma('가중 이동평균', 'WMA', 'c3', 20, '최근일수록 가중치가 1씩 커지는 평균', (s, n) => T.wma(s, n)),
  hma: ma('헐 이동평균', 'HMA', 'c4', 20, '지연을 줄인 매끈한 평균', (s, n) => T.hma(s, n)),
  rma: ma('와일더 이동평균', 'RMA', 'c5', 14, 'RSI와 ATR이 쓰는 느린 평균', (s, n) => T.rma(s, n)),
  dema: ma('이중 지수 이동평균', 'DEMA', 'c6', 20, 'EMA의 지연을 한 번 보정', (s, n) => T.dema(s, n)),
  tema: ma('삼중 지수 이동평균', 'TEMA', 'c7', 20, 'EMA의 지연을 두 번 보정', (s, n) => T.tema(s, n)),
  vwma: ma('거래량 가중 이동평균', 'VWMA', 'c8', 20, '거래가 많은 봉에 더 무게를 둔 평균', (s, n, b) =>
    T.vwma(s, b.v, n),
  ),
  kama: ma('적응형 이동평균 (KAMA)', 'KAMA', 'c3', 10, '추세가 뚜렷할 때만 빨라지는 평균', (s, n) => T.kama(s, n)),
  alma: ma('ALMA 이동평균', 'ALMA', 'c5', 9, '정규분포 가중 평균', (s, n) => T.alma(s, n)),
  lsma: ma('선형회귀 이동평균', 'LSMA', 'c6', 25, '최근 n봉 회귀선의 끝값', (s, n) => T.linreg(s, n)),
  mas: {
    name: '이동평균선 묶음',
    short: '이평선',
    group: '추세',
    pane: 'main',
    desc: '5, 20, 60, 120, 240선처럼 여러 이동평균을 한 번에. 0으로 두면 그 선은 그리지 않습니다',
    inputs: [
      {
        id: 'kind',
        name: '종류',
        def: 'sma',
        type: 'pick',
        pick: [
          ['sma', '단순'],
          ['ema', '지수'],
        ],
      },
      ...[5, 20, 60, 120, 240, 0].map((d, i): InputDef => ({ ...N(d, `${i + 1}번째 선`, 'n' + (i + 1)), min: 0 })),
    ],
    plots: (['c3', 'c1', 'c2', 'c4', 'c6', 'c7'] as const).map((c, i) => line('m' + (i + 1), `${i + 1}번째 선`, c)),
    calc: (b, v: V) =>
      Object.fromEntries(
        [1, 2, 3, 4, 5, 6].map((i) => {
          const n = +v['n' + i];
          return ['m' + i, n > 0 ? (String(v.kind) === 'ema' ? T.ema : T.sma)(b.c, n) : each(b.c.length, () => NaN)];
        }),
      ),
  },
  bb: {
    name: '볼린저 밴드',
    short: 'BB',
    group: '변동성',
    pane: 'main',
    desc: '이동평균 ± 표준편차',
    inputs: [N(20), F('k', '표준편차 배수', 2), S],
    plots: [line('mid', '중심', 'c2'), line('up', '상단', 'c1'), line('lo', '하단', 'c1')],
    bands: [['up', 'lo']],
    calc: (b, v: V) => {
      const s = T.src(b, v.src),
        m = T.sma(s, v.n),
        d = T.stdev(s, v.n),
        k = +v.k;
      return { mid: m, up: each(s.length, (i) => m[i] + k * d[i]), lo: each(s.length, (i) => m[i] - k * d[i]) };
    },
  },
  kc: {
    name: '켈트너 채널',
    short: 'KC',
    group: '변동성',
    pane: 'main',
    desc: 'EMA ± ATR 배수',
    inputs: [N(20), F('k', 'ATR 배수', 2), N(10, 'ATR 기간', 'a')],
    plots: [line('mid', '중심', 'c2'), line('up', '상단', 'c4'), line('lo', '하단', 'c4')],
    bands: [['up', 'lo']],
    calc: (b, v: V) => {
      const m = T.ema(b.c, v.n),
        a = T.atr(b, v.a),
        k = +v.k;
      return { mid: m, up: each(m.length, (i) => m[i] + k * a[i]), lo: each(m.length, (i) => m[i] - k * a[i]) };
    },
  },
  dc: {
    name: '돈치안 채널',
    short: 'DC',
    group: '변동성',
    pane: 'main',
    desc: '최근 n봉의 최고가와 최저가',
    inputs: [N(20)],
    plots: [line('up', '상단', 'c1'), line('mid', '중심', 'c2', { dash: true }), line('lo', '하단', 'c1')],
    bands: [['up', 'lo']],
    calc: (b, v: V) => {
      const h = T.highest(b.h, v.n),
        l = T.lowest(b.l, v.n);
      return { up: h, lo: l, mid: each(h.length, (i) => (h[i] + l[i]) / 2) };
    },
  },
  env: {
    name: '이동평균 엔벨로프',
    short: 'ENV',
    group: '변동성',
    pane: 'main',
    desc: '이동평균에서 일정 비율 떨어진 선',
    inputs: [N(20), F('k', '간격 %', 10, 0.5), S],
    plots: [line('mid', '중심', 'c2'), line('up', '상단', 'c3'), line('lo', '하단', 'c3')],
    bands: [['up', 'lo']],
    calc: (b, v: V) => {
      const m = T.sma(T.src(b, v.src), v.n),
        k = +v.k / 100;
      return { mid: m, up: each(m.length, (i) => m[i] * (1 + k)), lo: each(m.length, (i) => m[i] * (1 - k)) };
    },
  },
  ichi: {
    name: '일목균형표',
    short: '일목',
    group: '추세',
    pane: 'main',
    desc: '전환선, 기준선, 선행스팬(구름), 후행스팬',
    inputs: [N(9, '전환선', 'a'), N(26, '기준선', 'b'), N(52, '선행스팬 2', 'c'), N(26, '이동', 'd')],
    plots: [
      line('ten', '전환선', 'c1'),
      line('kij', '기준선', 'c3'),
      line('sa', '선행스팬 1', 'up', { shift: 'd' }),
      line('sb', '선행스팬 2', 'down', { shift: 'd' }),
      line('chi', '후행스팬', 'mute', { shift: '-d' }),
    ],
    bands: [['sa', 'sb']],
    calc: (b, v: V) => {
      const m = (n: number) => {
        const h = T.highest(b.h, n),
          l = T.lowest(b.l, n);
        return each(h.length, (i) => (h[i] + l[i]) / 2);
      };
      const t = m(v.a),
        k = m(v.b);
      return { ten: t, kij: k, sa: each(t.length, (i) => (t[i] + k[i]) / 2), sb: m(v.c), chi: Float64Array.from(b.c) };
    },
  },
  psar: {
    name: '파라볼릭 SAR',
    short: 'SAR',
    group: '추세',
    pane: 'main',
    desc: '추세를 따라가는 정지·반전 점',
    inputs: [F('s', '시작', 0.02, 0.01), F('i', '증가', 0.02, 0.01), F('m', '최대', 0.2, 0.01)],
    plots: [{ id: 'sar', name: 'SAR', kind: 'dots', color: 'c1' }],
    calc: (b, v: V) => ({ sar: T.sar(b, +v.s, +v.i, +v.m) }),
  },
  st: {
    name: '슈퍼트렌드',
    short: 'ST',
    group: '추세',
    pane: 'main',
    desc: 'ATR로 정한 추세 지지·저항선',
    inputs: [N(10, 'ATR 기간'), F('k', '배수', 3)],
    plots: [line('up', '상승', 'up', { width: 2 }), line('dn', '하락', 'down', { width: 2 })],
    calc: (b, v: V) => {
      const s = T.supertrend(b, v.n, +v.k);
      return { up: s.up, dn: s.down };
    },
  },
  vwap: {
    name: 'VWAP',
    short: 'VWAP',
    group: '거래량',
    pane: 'main',
    desc: '거래량 가중 평균 가격',
    inputs: [
      {
        id: 'a',
        name: '기준점',
        def: 'day',
        type: 'pick',
        pick: [
          ['day', '하루'],
          ['week', '한 주'],
          ['month', '한 달'],
          ['year', '한 해'],
        ],
      },
      F('k', '밴드 배수', 1),
    ],
    plots: [line('v', 'VWAP', 'c2', { width: 2 }), line('up', '상단', 'c4'), line('lo', '하단', 'c4')],
    bands: [['up', 'lo']],
    calc: (b, v: V, cal) => {
      const r = T.vwap(b, v.a, cal, +v.k);
      return { v: r.vwap, up: r.upper, lo: r.lower };
    },
  },
  zz: {
    name: '지그재그',
    short: 'ZZ',
    group: '추세',
    pane: 'main',
    desc: '일정 비율 이상 움직인 고점과 저점을 이은 선. 마지막 구간은 바뀔 수 있다',
    inputs: [F('p', '반전 %', 10, 0.5, 0.1)],
    plots: [line('z', '지그재그', 'c5')],
    calc: (b, v: V) => ({ z: T.zigzag(b, +v.p) }),
  },

  prev: {
    name: '지난 기간의 고가·저가·종가',
    short: '지난 고저',
    group: '가격대',
    pane: 'main',
    per: true,
    desc: '어제(또는 지난주, 지난달)의 고가, 저가, 종가를 오늘 차트에 가로선으로 긋습니다. 끝난 기간의 공식 값을 씁니다',
    inputs: PER,
    plots: [
      line('h', '고가', 'c3', { step: '고가', width: 1 }),
      line('l', '저가', 'c5', { step: '저가', width: 1 }),
      line('c', '종가', 'mute', { step: '종가', width: 1, dash: true }),
    ],
    calc: (b) => ({ h: Float64Array.from(b.h), l: Float64Array.from(b.l), c: Float64Array.from(b.c) }),
  },
  pivot: {
    name: '피벗 포인트',
    short: '피벗',
    group: '가격대',
    pane: 'main',
    per: true,
    desc: '지난 기간의 고가, 저가, 종가로 셈한 오늘의 기준선(P)과 저항(R), 지지(S)',
    inputs: [
      {
        id: 'kind',
        name: '셈하는 법',
        def: 'classic',
        type: 'pick',
        pick: [
          ['classic', '전통'],
          ['fib', '피보나치'],
          ['cam', '카마리야'],
        ],
      },
      ...PER,
    ],
    plots: [
      line('p', '기준선 P', 'c1', { step: 'P', width: 1 }),
      ...[1, 2, 3].flatMap((n) => [
        line('r' + n, '저항 R' + n, 'c3', { step: 'R' + n, width: 1 }),
        line('s' + n, '지지 S' + n, 'c5', { step: 'S' + n, width: 1 }),
      ]),
    ],
    calc: (b, v: V) => T.pivots(b, String(v.kind)),
  },
  frac: {
    name: '윌리엄스 프랙탈',
    short: '프랙탈',
    group: '가격대',
    pane: 'main',
    desc: '양쪽 봉보다 높은 고점과 낮은 저점에 점을 찍습니다. 그만큼의 봉이 지나야 정해집니다',
    inputs: [{ ...N(2, '양쪽 봉 수'), max: 50 }],
    plots: [
      { id: 'up', name: '고점', kind: 'dots', color: 'c3' },
      { id: 'dn', name: '저점', kind: 'dots', color: 'c5' },
    ],
    calc: (b, v: V) => T.fractals(b, v.n),
  },

  vpvr: {
    name: '화면 구간 매물대',
    short: '매물대',
    group: '거래량',
    pane: 'main',
    desc: '지금 보이는 기간에 어느 가격에서 많이 거래됐는지. 진한 부분이 70% 구간, 가로선이 가장 많이 거래된 가격',
    inputs: [
      { id: 'rows', name: '칸 수', def: 48, type: 'int', min: 10, max: 200 },
      { id: 'width', name: '너비 %', def: 22, type: 'int', min: 5, max: 60 },
    ],
    plots: [],
    calc: () => ({}),
  },
  svp: {
    name: '기간별 매물대',
    short: '기간별 매물대',
    group: '거래량',
    pane: 'main',
    desc: '하루(또는 한 주, 한 달)마다 어느 가격에서 많이 거래됐는지. 진한 부분이 70% 구간, 가로선이 가장 많이 거래된 가격',
    inputs: [
      {
        id: 'per',
        name: '나누는 기간',
        def: 'auto',
        type: 'pick',
        pick: [
          ['auto', '알맞게'],
          ['day', '하루'],
          ['week', '한 주'],
          ['month', '한 달'],
          ['year', '한 해'],
        ],
      },
      { id: 'rows', name: '칸 수', def: 40, type: 'int', min: 10, max: 120 },
      { id: 'width', name: '너비 %', def: 70, type: 'int', min: 10, max: 100 },
      {
        id: 'naked',
        name: '가장 많이 거래된 가격',
        def: 'on',
        type: 'pick',
        pick: [
          ['on', '다시 닿을 때까지 이어 그리기'],
          ['off', '그 기간에만'],
        ],
      },
    ],
    plots: [],
    calc: () => ({}),
  },
  shape: {
    name: '자동 차트 패턴',
    short: '차트 패턴',
    group: '패턴',
    pane: 'main',
    desc: '삼각형, 쐐기, 채널, 박스권, 이중 천장과 바닥, 머리어깨를 찾아 그립니다. 벗어난 뒤 목표에 닿았는지 되돌아왔는지도 함께 적습니다. 모양을 찾아 줄 뿐 예측이 아닙니다',
    inputs: [
      {
        id: 'size',
        name: '모양의 크기',
        def: '8',
        type: 'pick',
        pick: [
          ['4', '작게'],
          ['8', '보통'],
          ['16', '크게'],
        ],
      },
      {
        id: 'old',
        name: '보여 줄 것',
        def: 'all',
        type: 'pick',
        pick: [
          ['all', '지난 것도 모두'],
          ['now', '진행 중인 것만'],
        ],
      },
    ],
    plots: [],
    calc: () => ({}),
  },
  candle: {
    name: '캔들 패턴',
    short: '캔들 패턴',
    group: '패턴',
    pane: 'main',
    desc: '망치형, 장악형, 샛별형, 적삼병 같은 봉 모양을 앞의 흐름과 함께 보고 표시합니다. 봉에 십자선을 대면 뜻이 나옵니다',
    inputs: [
      {
        id: 'doji',
        name: '도지',
        def: 'off',
        type: 'pick',
        pick: [
          ['off', '빼기'],
          ['on', '함께 보기'],
        ],
      },
    ],
    plots: [],
    calc: () => ({}),
  },
  vol: {
    name: '거래량',
    short: '거래량',
    group: '거래량',
    pane: 'main',
    desc: '봉마다 거래된 수량과 평균',
    inputs: [N(20, '평균 기간')],
    plots: [{ id: 'v', name: '거래량', kind: 'columns', color: 'mute' }, line('m', '평균', 'c1')],
    calc: (b, v: V) => ({ v: Float64Array.from(b.v), m: T.sma(b.v, v.n) }),
  },
  rsi: {
    name: 'RSI 상대강도지수',
    short: 'RSI',
    group: '모멘텀',
    pane: 'own',
    desc: '상승폭과 하락폭의 힘 비교. 70 이상 과열, 30 이하 침체',
    inputs: [N(14), S, N(14, '신호선 기간', 'g')],
    plots: [line('r', 'RSI', 'c4'), line('s', '신호선', 'c1')],
    hlines: [30, 50, 70],
    range: [0, 100],
    calc: (b, v: V) => {
      const r = T.rsi(T.src(b, v.src), v.n);
      return { r, s: T.sma(r, v.g) };
    },
  },
  macd: {
    name: 'MACD',
    short: 'MACD',
    group: '모멘텀',
    pane: 'own',
    desc: '빠른 EMA와 느린 EMA의 차이',
    inputs: [N(12, '빠른 기간', 'f'), N(26, '느린 기간', 's'), N(9, '신호 기간', 'g'), S],
    plots: [
      { id: 'h', name: '차이', kind: 'hist', color: 'mute', sign: true },
      line('m', 'MACD', 'c2'),
      line('s', '신호', 'c1'),
    ],
    hlines: [0],
    calc: (b, v: V) => {
      const r = T.macd(T.src(b, v.src), v.f, v.s, v.g);
      return { m: r.macd, s: r.signal, h: r.hist };
    },
  },
  stoch: {
    name: '스토캐스틱',
    short: 'Stoch',
    group: '모멘텀',
    pane: 'own',
    desc: '최근 범위 안에서 종가의 위치',
    inputs: [N(14, '%K 기간'), N(3, '%K 평활', 'k'), N(3, '%D 평활', 'd')],
    plots: [line('k', '%K', 'c2'), line('d', '%D', 'c1')],
    hlines: [20, 80],
    range: [0, 100],
    calc: (b, v: V) => {
      const k = T.sma(T.stochK(b.c, b.h, b.l, v.n), v.k);
      return { k, d: T.sma(k, v.d) };
    },
  },
  srsi: {
    name: '스토캐스틱 RSI',
    short: 'StochRSI',
    group: '모멘텀',
    pane: 'own',
    desc: 'RSI에 스토캐스틱을 적용',
    inputs: [N(14, 'RSI 기간'), N(14, '스토캐스틱 기간', 'm'), N(3, '%K', 'k'), N(3, '%D', 'd')],
    plots: [line('k', '%K', 'c2'), line('d', '%D', 'c1')],
    hlines: [20, 80],
    range: [0, 100],
    calc: (b, v: V) => {
      const r = T.rsi(b.c, v.n),
        k = T.sma(T.stochK(r, r, r, v.m), v.k);
      return { k, d: T.sma(k, v.d) };
    },
  },
  cci: {
    name: 'CCI',
    short: 'CCI',
    group: '모멘텀',
    pane: 'own',
    desc: '평균에서 얼마나 벗어났는지',
    inputs: [N(20)],
    plots: [line('c', 'CCI', 'c2')],
    hlines: [-100, 0, 100],
    calc: (b, v: V) => ({ c: T.cci(b, v.n) }),
  },
  willr: {
    name: '윌리엄스 %R',
    short: '%R',
    group: '모멘텀',
    pane: 'own',
    desc: '최근 고점 대비 위치',
    inputs: [N(14)],
    plots: [line('w', '%R', 'c4')],
    hlines: [-80, -20],
    range: [-100, 0],
    calc: (b, v: V) => ({ w: T.willr(b, v.n) }),
  },
  roc: {
    name: '변화율 (ROC)',
    short: 'ROC',
    group: '모멘텀',
    pane: 'own',
    desc: 'n봉 전 대비 변화율 %',
    inputs: [N(9), S],
    plots: [line('r', 'ROC', 'c2')],
    hlines: [0],
    calc: (b, v: V) => ({ r: T.roc(T.src(b, v.src), v.n) }),
  },
  mom: {
    name: '모멘텀',
    short: 'MOM',
    group: '모멘텀',
    pane: 'own',
    desc: 'n봉 전과의 가격 차이',
    inputs: [N(10), S],
    plots: [line('m', '모멘텀', 'c2')],
    hlines: [0],
    calc: (b, v: V) => ({ m: T.change(T.src(b, v.src), v.n) }),
  },
  ao: {
    name: '오썸 오실레이터',
    short: 'AO',
    group: '모멘텀',
    pane: 'own',
    desc: '중간값 SMA 5와 34의 차이',
    inputs: [N(5, '빠른 기간', 'f'), N(34, '느린 기간', 's')],
    plots: [{ id: 'a', name: 'AO', kind: 'hist', color: 'mute', sign: true }],
    hlines: [0],
    calc: (b, v: V) => {
      const s = T.src(b, 'hl2'),
        f = T.sma(s, v.f),
        w = T.sma(s, v.s);
      return { a: each(s.length, (i) => f[i] - w[i]) };
    },
  },
  trix: {
    name: 'TRIX',
    short: 'TRIX',
    group: '모멘텀',
    pane: 'own',
    desc: '세 번 평활한 EMA의 변화율',
    inputs: [N(18), N(9, '신호 기간', 'g')],
    plots: [line('t', 'TRIX', 'c2'), line('s', '신호', 'c1')],
    hlines: [0],
    calc: (b, v: V) => {
      const t = T.roc(T.ema(T.ema(T.ema(b.c, v.n), v.n), v.n), 1);
      return { t, s: T.ema(t, v.g) };
    },
  },
  dmi: {
    name: 'DMI / ADX',
    short: 'DMI',
    group: '추세',
    pane: 'own',
    desc: '추세의 방향(+DI, −DI)과 세기(ADX)',
    inputs: [N(14), N(14, 'ADX 평활', 'g')],
    plots: [line('p', '+DI', 'up'), line('m', '−DI', 'down'), line('a', 'ADX', 'c1', { width: 2 })],
    hlines: [20],
    calc: (b, v: V) => {
      const r = T.dmi(b, v.n, v.g);
      return { p: r.plus, m: r.minus, a: r.adx };
    },
  },
  aroon: {
    name: '아룬',
    short: 'Aroon',
    group: '추세',
    pane: 'own',
    desc: '최근 고점·저점이 얼마나 가까운지',
    inputs: [N(14)],
    plots: [line('u', '상승', 'up'), line('d', '하락', 'down')],
    hlines: [50],
    range: [0, 100],
    calc: (b, v: V) => {
      const r = T.aroon(b, v.n);
      return { u: r.up, d: r.down };
    },
  },
  atr: {
    name: 'ATR 평균 변동폭',
    short: 'ATR',
    group: '변동성',
    pane: 'own',
    desc: '하루 움직임의 평균 크기',
    inputs: [N(14)],
    plots: [line('a', 'ATR', 'c3')],
    calc: (b, v: V) => ({ a: T.atr(b, v.n) }),
  },
  bbw: {
    name: '볼린저 밴드 폭',
    short: 'BBW',
    group: '변동성',
    pane: 'own',
    desc: '밴드 폭을 중심선으로 나눈 값',
    inputs: [N(20), F('k', '표준편차 배수', 2)],
    plots: [line('w', '폭', 'c1')],
    calc: (b, v: V) => {
      const m = T.sma(b.c, v.n),
        d = T.stdev(b.c, v.n);
      return { w: each(m.length, (i) => (2 * +v.k * d[i]) / m[i]) };
    },
  },
  pctb: {
    name: '볼린저 %B',
    short: '%B',
    group: '변동성',
    pane: 'own',
    desc: '밴드 안에서의 위치. 1이면 상단',
    inputs: [N(20), F('k', '표준편차 배수', 2)],
    plots: [line('p', '%B', 'c1')],
    hlines: [0, 0.5, 1],
    calc: (b, v: V) => {
      const m = T.sma(b.c, v.n),
        d = T.stdev(b.c, v.n),
        k = +v.k;
      return { p: each(m.length, (i) => (b.c[i] - m[i] + k * d[i]) / (2 * k * d[i])) };
    },
  },
  dd: {
    name: '고점 대비 하락률',
    short: 'DD %',
    group: '변동성',
    pane: 'own',
    desc: '최근 n개 봉의 최고 종가에서 현재 종가까지의 등락률(%)',
    inputs: [N(252)],
    plots: [line('d', '하락률', 'down')],
    hlines: [0, -10, -20],
    calc: (b, v: V) => {
      const hi = T.highest(b.c, v.n);
      return { d: each(b.c.length, (i) => (hi[i] > 0 ? 100 * (b.c[i] / hi[i] - 1) : NaN)) };
    },
  },
  zscore: {
    name: '종가 표준점수',
    short: 'Z-score',
    group: '변동성',
    pane: 'own',
    desc: '종가가 이동평균에서 표준편차 몇 배만큼 벗어났는지 표시합니다',
    inputs: [N(20)],
    plots: [line('z', '표준점수', 'c2')],
    hlines: [-2, 0, 2],
    calc: (b, v: V) => {
      const avg = T.sma(b.c, v.n),
        dev = T.stdev(b.c, v.n);
      return { z: each(b.c.length, (i) => (dev[i] === 0 ? 0 : (b.c[i] - avg[i]) / dev[i])) };
    },
  },
  er: {
    name: '카우프만 효율 비율',
    short: 'ER',
    group: '추세',
    pane: 'own',
    desc: '순이동 거리를 각 봉의 절대 변동 합으로 나눈 값. 1에 가까울수록 한 방향입니다',
    inputs: [N(10)],
    plots: [line('e', '효율', 'c1')],
    range: [0, 1],
    calc: (b, v: V) => {
      const n = +v.n;
      let total = 0;
      const delta = (i: number) => Math.abs(b.c[i] - b.c[i - 1]);
      return {
        e: each(b.c.length, (i) => {
          if (i) total += delta(i);
          if (i > n) total -= delta(i - n);
          return i < n ? NaN : total > 0 ? Math.min(1, Math.abs(b.c[i] - b.c[i - n]) / total) : 0;
        }),
      };
    },
  },
  hv: {
    name: '역사적 변동성',
    short: 'HV',
    group: '변동성',
    pane: 'own',
    desc: '로그 수익률 표준편차를 1년 기준으로 환산한 %',
    inputs: [{ ...N(20), min: 2 }, N(252, '연간 봉 수', 'y')],
    plots: [line('h', 'HV', 'c3')],
    calc: (b, v: V) => {
      const r = each(b.c.length, (i) => (i ? Math.log(b.c[i] / b.c[i - 1]) : NaN)),
        d = T.stdev(r, v.n),
        n = +v.n;
      return { h: each(r.length, (i) => d[i] * Math.sqrt((n / (n - 1)) * +v.y) * 100) };
    },
  },
  mfi: {
    name: '자금 흐름 지수',
    short: 'MFI',
    group: '거래량',
    pane: 'own',
    desc: '거래량을 반영한 RSI',
    inputs: [N(14)],
    plots: [line('m', 'MFI', 'c4')],
    hlines: [20, 80],
    range: [0, 100],
    calc: (b, v: V) => ({ m: T.mfi(b, v.n) }),
  },
  obv: {
    name: 'OBV 누적 거래량',
    short: 'OBV',
    group: '거래량',
    pane: 'own',
    desc: '오르면 더하고 내리면 뺀 거래량',
    inputs: [],
    plots: [line('o', 'OBV', 'c2')],
    calc: (b) => ({ o: T.obv(b) }),
  },
  adl: {
    name: '누적/분산',
    short: 'A/D',
    group: '거래량',
    pane: 'own',
    desc: '종가 위치로 가중한 누적 거래량',
    inputs: [],
    plots: [line('a', 'A/D', 'c2')],
    calc: (b) => ({ a: T.adl(b) }),
  },
  cmf: {
    name: '차이킨 자금 흐름',
    short: 'CMF',
    group: '거래량',
    pane: 'own',
    desc: '일정 기간의 자금 유입·유출',
    inputs: [N(20)],
    plots: [line('c', 'CMF', 'up')],
    hlines: [0],
    calc: (b, v: V) => ({ c: T.cmf(b, v.n) }),
  },
  vortex: {
    name: '보텍스',
    short: 'VI',
    group: '추세',
    pane: 'own',
    desc: '오르는 힘(VI+)과 내리는 힘(VI−). 서로 엇갈릴 때 추세가 바뀐다고 봅니다',
    inputs: [N(14)],
    plots: [line('p', 'VI+', 'up'), line('m', 'VI−', 'down')],
    hlines: [1],
    calc: (b, v: V) => T.vortex(b, v.n),
  },
  chop: {
    name: '횡보 지수',
    short: '횡보',
    group: '변동성',
    pane: 'own',
    desc: '61.8보다 높으면 횡보, 38.2보다 낮으면 한 방향으로 움직이는 중',
    inputs: [{ ...N(14), min: 2 }],
    plots: [line('x', '횡보 지수', 'c4')],
    hlines: [38.2, 61.8],
    range: [0, 100],
    calc: (b, v: V) => ({ x: T.chop(b, v.n) }),
  },
  uo: {
    name: '얼티밋 오실레이터',
    short: 'UO',
    group: '모멘텀',
    pane: 'own',
    desc: '짧은·중간·긴 기간의 매수 힘을 섞은 값. 70 이상 과열, 30 이하 침체',
    inputs: [N(7, '짧은 기간', 'x'), N(14, '중간 기간', 'y'), N(28, '긴 기간', 'z')],
    plots: [line('u', 'UO', 'c4')],
    hlines: [30, 50, 70],
    range: [0, 100],
    calc: (b, v: V) => ({ u: T.ultimate(b, v.x, v.y, v.z) }),
  },
  ppo: {
    name: 'PPO',
    short: 'PPO',
    group: '모멘텀',
    pane: 'own',
    desc: 'MACD를 %로 바꾼 것. 값이 다른 종목끼리 견줄 수 있습니다',
    inputs: [N(12, '빠른 기간', 'f'), N(26, '느린 기간', 's'), N(9, '신호 기간', 'g'), S],
    plots: [
      { id: 'h', name: '차이', kind: 'hist', color: 'mute', sign: true },
      line('m', 'PPO', 'c2'),
      line('s', '신호', 'c1'),
    ],
    hlines: [0],
    calc: (b, v: V) => T.ppo(T.src(b, v.src), v.f, v.s, v.g),
  },
  tsi: {
    name: 'TSI 진짜 힘 지수',
    short: 'TSI',
    group: '모멘텀',
    pane: 'own',
    desc: '두 번 매끈하게 한 모멘텀. 0선과 신호선을 넘는지 봅니다',
    inputs: [N(25, '긴 기간', 'w'), N(13, '짧은 기간', 'f'), N(13, '신호 기간', 'g'), S],
    plots: [line('t', 'TSI', 'c2'), line('s', '신호', 'c1')],
    hlines: [0],
    calc: (b, v: V) => T.tsi(T.src(b, v.src), v.w, v.f, v.g),
  },
  kst: {
    name: 'KST',
    short: 'KST',
    group: '모멘텀',
    pane: 'own',
    desc: '기간이 다른 변화율 네 개를 더한 큰 흐름',
    inputs: [N(9, '신호 기간', 'g'), S],
    plots: [line('k', 'KST', 'c2'), line('s', '신호', 'c1')],
    hlines: [0],
    calc: (b, v: V) => T.kst(T.src(b, v.src), v.g),
  },
  cop: {
    name: '코포크 곡선',
    short: '코포크',
    group: '모멘텀',
    pane: 'own',
    desc: '월봉에서 0 아래에 있다가 위로 돌아서면 큰 바닥으로 봅니다',
    inputs: [N(10, '평균 기간', 'n'), N(14, '긴 변화율', 'x'), N(11, '짧은 변화율', 'y'), S],
    plots: [line('c', '코포크', 'c2')],
    hlines: [0],
    calc: (b, v: V) => ({ c: T.coppock(T.src(b, v.src), v.n, v.x, v.y) }),
  },
  fisher: {
    name: '피셔 변환',
    short: '피셔',
    group: '모멘텀',
    pane: 'own',
    desc: '꺾이는 곳이 뾰족하게 드러나도록 바꾼 가격',
    inputs: [N(9)],
    plots: [line('f', '피셔', 'c2'), line('s', '신호', 'c1')],
    hlines: [-1.5, 0, 1.5],
    calc: (b, v: V) => T.fisher(b, v.n),
  },
  eri: {
    name: '엘더 레이',
    short: '엘더',
    group: '모멘텀',
    pane: 'own',
    desc: '고가와 저가가 EMA에서 얼마나 떨어졌는지. 매수 힘과 매도 힘',
    inputs: [N(13)],
    plots: [line('u', '매수 힘', 'up'), line('d', '매도 힘', 'down')],
    hlines: [0],
    calc: (b, v: V) => {
      const m = T.ema(b.c, v.n);
      return { u: each(m.length, (i) => b.h[i] - m[i]), d: each(m.length, (i) => b.l[i] - m[i]) };
    },
  },
  mass: {
    name: '매스 인덱스',
    short: '매스',
    group: '변동성',
    pane: 'own',
    desc: '봉의 폭이 벌어졌다 좁아지는 모양. 27을 넘었다 26.5 아래로 오면 방향이 바뀌기 쉽다고 봅니다',
    inputs: [N(25), N(9, 'EMA 기간', 'e')],
    plots: [line('m', '매스', 'c4')],
    hlines: [26.5, 27],
    calc: (b, v: V) => ({ m: T.mass(b, v.n, v.e) }),
  },
  dpo: {
    name: 'DPO',
    short: 'DPO',
    group: '모멘텀',
    pane: 'own',
    desc: '추세를 뺀 가격. 오르내리는 주기를 봅니다',
    inputs: [N(21), S],
    plots: [line('d', 'DPO', 'c2')],
    hlines: [0],
    calc: (b, v: V) => ({ d: T.dpo(T.src(b, v.src), v.n) }),
  },
  cho: {
    name: '차이킨 오실레이터',
    short: '차이킨',
    group: '거래량',
    pane: 'own',
    desc: '누적/분산의 빠른 평균과 느린 평균의 차이',
    inputs: [N(3, '빠른 기간', 'f'), N(10, '느린 기간', 's')],
    plots: [line('c', '차이킨', 'c2')],
    hlines: [0],
    calc: (b, v: V) => ({ c: T.adosc(b, v.f, v.s) }),
  },
  rvol: {
    name: '상대 거래량',
    short: '상대 거래량',
    group: '거래량',
    pane: 'own',
    desc: '지난 n번의 같은 시각에 견주어 몇 배나 거래됐는지. 분봉에서도 개장 직후처럼 원래 많은 때를 가려냅니다',
    inputs: [{ ...N(10, '견줄 횟수'), max: 200 }],
    plots: [line('r', '배', 'c2')],
    hlines: [1, 2],
    calc: (b, v: V, cal) => ({ r: T.relVolume(b, v.n, cal) }),
  },
} satisfies Record<string, Indicator>;
export type IndicatorId = keyof typeof defs;
export const INDICATORS: Record<string, Indicator> = defs;
/** 차트에 올린 지표 하나 */
export interface IndicatorUse {
  uid: string;
  id: string;
  inputs: Record<string, number | string>;
  colors?: Record<string, string>;
  hidden?: boolean;
  height?: number;
  /** 이 봉 간격에서 계산한다. 없으면 차트와 같다 */
  tf?: string;
}
/** 상위 봉에서 계산할 수 있는 지표인가. 지난 값이 바뀌거나 봉을 옮겨 그리는 것, 그날의 봉으로 셈하는 것은 뺀다 */
export const canTf = (id: string) => {
  const d = INDICATORS[id];
  return !!d?.plots.length && !d.per && !d.plots.some((p) => p.shift) && !['vol', 'zz', 'vwap', 'frac'].includes(id);
};
/** 이 지표를 계산할 봉. 없으면 차트의 봉 그대로 */
export const tfOf = (u: IndicatorUse, interval: string): string | undefined => {
  if (!INDICATORS[u.id]?.per) return u.tf;
  const p = String(u.inputs.per ?? 'auto');
  if (p !== 'auto') return p;
  const s = intervalSeconds(parseInterval(interval));
  return s <= 900 ? '1D' : s < 86400 ? '1W' : s < 7 * 86400 ? '1M' : '12M';
};
export const PERIOD: Record<string, string> = { '1D': '전일', '1W': '전주', '1M': '전월', '12M': '전년' };
export const inputsOf = (u: IndicatorUse): Record<string, number | string> => {
  const out: Record<string, number | string> = {};
  for (const i of INDICATORS[u.id]?.inputs ?? []) {
    let v = u.inputs[i.id] ?? i.def;
    if (i.type === 'int' || i.type === 'num') {
      v = Number(v);
      if (!Number.isFinite(v)) v = i.def;
      v = Math.min(i.max ?? 1e9, Math.max(i.min ?? -1e9, v as number));
      if (i.type === 'int') v = Math.round(v);
    }
    out[i.id] = v;
  }
  return out;
};
export const compute = (u: IndicatorUse, b: Bars, cal: Calendar) => INDICATORS[u.id].calc(b, inputsOf(u) as V, cal);
/** 지표의 이름과 설정: "EMA 20", "피벗 전통 · 전일" */
export function labelOf(u: IndicatorUse, interval: string): string {
  const v = inputsOf(u),
    d = INDICATORS[u.id];
  if (d.per) {
    const p = d.inputs.find((i) => i.id === 'kind')?.pick?.find((x) => x[0] === v.kind)?.[1];
    return `${d.short}${p ? ` ${p}` : ''} · ${PERIOD[tfOf(u, interval) ?? ''] ?? ''}`;
  }
  const L = d.plots.length ? d.inputs.filter((i) => i.type === 'int' || i.type === 'num').map((i) => v[i.id]) : [];
  return [d.short, ...L.filter((x) => u.id !== 'mas' || x)].join(' ');
}
