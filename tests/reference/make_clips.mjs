/**
 * 시험용 TradingView 복사 자료를 만든다: node tests/reference/make_clips.mjs
 *
 * 그림은 모두 지어낸 것이다. 모양은 TradingView에서 그림을 복사했을 때 클립보드에 담기는 text/html과 같고,
 * 화면 위치(geometry)는 앱의 코드를 쓰지 않고 여기서 따로 셈한다: 코인은 쉬는 날이 없으므로 한 주가 한 칸이다.
 */
import fs from 'node:fs';

const at = (s) => Date.parse(s + 'Z') / 1000,
  WEEK = 604800,
  MON = at('2017-08-14T00:00'),
  STEP = { 60: 3600, 120: 7200, 240: 14400, '1D': 86400, '1W': WEEK };
/** 레벨 24칸. 앞의 일곱만 켜 둔다 (TradingView 피보나치 채널의 칸 배열) */
const RATIO = [0, 0.5, 1, 1.5, 2, 2.5, 3, 1.618, 2.618, 3.618, 4.236, 1.272, 1.414, 2.272, 2.414, 2, 3, 3.272, 3.414, 4, 4.272, 4.414, 4.618, 4.764], // prettier-ignore
  WHITE = Array(7).fill('rgba(255, 255, 255, 1)'),
  MANY = ['#808080', '#F23645', '#FF9800', '#4caf50', '#089981', '#00bcd4', '#808080'];
const channel = (colors, width, fill) => ({
  ...Object.fromEntries(RATIO.map((v, i) => [`level${i + 1}`, [v, i < 7 ? colors[i] : 'rgba(242, 54, 69, 1)', i < 7]])),
  levelsStyle: { linewidth: width, linestyle: 0 },
  extendLeft: true,
  extendRight: true,
  showPrices: false,
  showCoeffs: false,
  coeffsAsPercents: false,
  horzLabelsAlign: 'left',
  vertLabelsAlign: 'middle',
  fillBackground: fill,
  transparency: 80,
  labelFontSize: 12,
});
const trend = (color) => ({
  linecolor: color,
  linewidth: 1,
  linestyle: 0,
  extendLeft: true,
  extendRight: true,
  leftEnd: 0,
  rightEnd: 0,
  text: '',
});
/** 점: [시각, 봉 수, 가격] */
const drawing = (symbol, [id, interval, state, points, more = {}], place) => ({
  type: 'drawing',
  geometry: points.map(place(interval)),
  source: {
    type: points.length === 3 ? 'LineToolFibChannel' : 'LineToolTrendLine',
    id,
    state: {
      ...state,
      symbolStateVersion: 2,
      zOrderVersion: 2,
      frozen: false,
      title: '',
      interval,
      symbol,
      currencyId: null,
      unitId: null,
      visible: true,
      adjustedToSplitTime: at('2026-12-01T00:00'),
      ...more,
    },
    points: points.map(([t, offset, price]) => ({ time_t: at(t), offset, price, interval })),
    zorder: 0,
    ownerSource: '_seriesId',
    linkKey: `link${id}`,
    sharingMode: 1,
    version: 2,
  },
});
const write = (file, sources, title) =>
  fs.writeFileSync(
    new URL(`../fixtures/${file}`, import.meta.url),
    `<html>\n<body>\n<!--StartFragment--><meta charset="utf-8"><span data-tradingview-clip="${JSON.stringify({ sources, title }).replaceAll('&', '&amp;').replaceAll('"', '&quot;')}">${title}</span><!--EndFragment-->\n</body>\n</html>\n`,
  );

// 코인 10개. 세 점짜리 둘, 두 점짜리 여덟. 1주봉 화면에서 복사했다고 친다
const COIN = [
  ['smpA01', '60', channel(WHITE, 1, false), [['2026-03-10T09:00', -60000, 3950.5], ['2026-03-10T09:00', -35000, 48210.25], ['2026-03-10T09:00', -12000, 21500.75]], { frozen: true }], // prettier-ignore
  [
    'smpB02',
    '60',
    trend('#2962FF'),
    [
      ['2024-08-05T06:00', 0, 49050],
      ['2025-04-07T07:00', 0, 74420.5],
    ],
  ],
  [
    'smpC03',
    '240',
    trend('#2962FF'),
    [
      ['2023-01-02T00:00', 0, 16500],
      ['2023-10-16T12:00', 0, 26800.4],
    ],
  ],
  ['smpD04', '1D', channel(MANY, 2, true), [['2021-04-14T00:00', 0, 64854], ['2024-03-14T00:00', 0, 73777.7], ['2022-11-21T00:00', 0, 15476]], { frozen: true }], // prettier-ignore
  [
    'smpE05',
    '1W',
    trend('#2962FF'),
    [
      ['2018-12-10T00:00', 0, 3156.26],
      ['2020-03-09T00:00', 0, 3782.13],
    ],
  ],
  [
    'smpF06',
    '1D',
    trend('#FF9800'),
    [
      ['2019-06-26T00:00', 0, 13970],
      ['2020-08-17T00:00', 0, 12468],
    ],
  ],
  [
    'smpG07',
    '60',
    trend('#2962FF'),
    [
      ['2025-01-20T07:00', 0, 109588],
      ['2025-05-22T08:00', 0, 111980],
    ],
  ],
  [
    'smpH08',
    '240',
    trend('#2962FF'),
    [
      ['2021-07-19T04:00', 0, 29278],
      ['2022-01-24T08:00', 0, 32917.2],
    ],
  ],
  [
    'smpI09',
    '1D',
    trend('#2962FF'),
    [
      ['2020-10-02T00:00', 0, 10374],
      ['2021-01-04T00:00', 0, 27734],
    ],
  ],
  [
    'smpJ10',
    '120',
    trend('#2962FF'),
    [
      ['2026-10-24T08:00', 0, 118000.5],
      ['2026-10-24T08:00', 31, 121250.25],
    ],
  ],
];
const week = (t) => Math.floor((t - MON) / WEEK),
  coinAt =
    (iv) =>
    ([t, n, p]) => ({ x: 0.03 + (week(at(t) + n * STEP[iv]) - 60) * 0.0021, y: 0.93 - p * 6.4e-6 });
write('tv-sample-10-drawings.html', COIN.map((x) => drawing('BINANCE:BTCUSDT', x, coinAt)), '그림'); // prettier-ignore

// 주식 채널 하나. 점은 4시간봉의 둘째 봉(13:30 뉴욕)에 있다
const STOCK = ['smpK11', '240', channel(WHITE, 1, false), [['2022-03-09T18:30', 0, 60.25], ['2025-04-16T17:30', 0, 148.5], ['2025-04-30T17:30', 0, 90.125]]]; // prettier-ignore
write('tv-sample-channel.html', [drawing('NASDAQ:PLTR', STOCK, () => ([t, , p]) => ({ x: (at(t) - at('2021-01-04T00:00')) / 2e8, y: 1 - p / 200 }))], '피보나치 채널'); // prettier-ignore
