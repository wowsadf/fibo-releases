import type { CalId } from './calendar.ts';

export type Kind =
  '주식' | 'ETF' | '지수' | '환율' | '원자재' | '선물' | '금리' | '경제지표' | '코인' | '코인 선물' | '비율';
export interface Special {
  name: string;
  kind: Kind;
  /** 공급원 코드. 앞에 naver:, ust:, jgb:가 없으면 Yahoo */
  code: string;
  cal: CalId;
  digits?: number;
  /** TradingView에서 쓰는 이름 */
  alias: string[];
  /** 검색에만 쓰는 다른 이름 */
  also: string;
}
/** 묶음: 종류 / 달력 / 줄마다 "ID|이름|공급원 코드|소수 자릿수|TradingView 이름들|다른 이름|(달력)" */
const T: [Kind, CalId, string][] = [
  [
    '지수',
    'us',
    `IDX:SPX|S&P 500|^GSPC|2|SP:SPX CBOE:SPX TVC:SPX|에스앤피 스탠더드앤드푸어스 미국 SP500 S&P500
IDX:NDX|나스닥 100|^NDX|2|NASDAQ:NDX TVC:NDX|미국 Nasdaq100
IDX:IXIC|나스닥 종합|^IXIC|2|NASDAQ:IXIC TVC:IXIC|미국 Nasdaq NasdaqComposite
IDX:DJI|다우존스 30|^DJI|2|DJ:DJI TVC:DJI|미국 다우 Dow DowJones
IDX:RUT|러셀 2000|^RUT|2|TVC:RUT CBOEFTSE:RUT|미국 소형주 Russell2000 Russell
IDX:VIX|VIX 변동성지수|^VIX|2|CBOE:VIX TVC:VIX|공포지수 빅스|vix
IDX:SOX|필라델피아 반도체|^SOX|2|NASDAQ:SOX|미국 반도체지수 Semiconductor
IDX:OEX|S&P 100|^OEX|2|SP:OEX CBOE:OEX|
IDX:MID|S&P 400 중형주|^MID|2|SP:MID|
IDX:SP600|S&P 600 소형주|^SP600|2|SP:SML|
IDX:NYA|뉴욕증권거래소 종합|^NYA|2|NYSE:NYA TVC:NYA|
IDX:DJT|다우 운송|^DJT|2|DJ:DJT|
IDX:DJU|다우 유틸리티|^DJU|2|DJ:DJU|
IDX:BKX|KBW 은행|^BKX|2|NASDAQ:BKX|미국 은행지수
IDX:XAU|필라델피아 금·은 광산|^XAU|2|NASDAQ:XAU|금광
IDX:HUI|금광 기업(HUI)|^HUI|2|AMEX:HUI|
IDX:VXN|나스닥 변동성지수|^VXN|2|CBOE:VXN|
IDX:VVIX|VIX의 변동성|^VVIX|2|CBOE:VVIX|
IDX:VIX3M|3개월 VIX|^VIX3M|2|CBOE:VIX3M|
IDX:SKEW|SKEW 꼬리위험|^SKEW|2|CBOE:SKEW|
IDX:MOVE|MOVE 채권 변동성|^MOVE|2|TVC:MOVE|
IDX:GVZ|금 변동성|^GVZ|2|CBOE:GVZ|
IDX:OVX|원유 변동성|^OVX|2|CBOE:OVX|
IDX:SPGSCI|S&P GSCI 원자재|^SPGSCI|2|SP:SPGSCI|원자재지수`,
  ],
  [
    '지수',
    'kr',
    `IDX:KOSPI|코스피|^KS11|2|KRX:KOSPI TVC:KOSPI|한국 종합주가지수 Kospi
IDX:KOSDAQ|코스닥|^KQ11|2|KRX:KOSDAQ|한국 Kosdaq
IDX:KOSPI200|코스피 200|naver:KPI200|2|KRX:KOSPI200 KRX:KS200|한국
FUT:K200|코스피 200 선물|naver:FUT|2|KRX:K2I1!|한국 지수선물`,
  ],
  [
    '지수',
    'eu',
    `IDX:NI225|니케이 225|^N225|2|TVC:NI225 INDEX:NKY OSE:NI225|일본 닛케이 Nikkei Nikkei225|jp
IDX:TOPIX|토픽스|naver:.TOPX|2|TSE:TOPIX|일본 도쿄 Topix|jp
IDX:HSI|항셍|^HSI|2|HSI:HSI TVC:HSI|홍콩 HangSeng|hk
IDX:HSCEI|항셍 중국기업(H지수)|^HSCE|2|HSI:HSCEI|홍콩 에이치지수|hk
IDX:SHCOMP|상하이 종합|000001.SS|2|SSE:000001 TVC:SHCOMP|중국 상해종합 Shanghai ShanghaiComposite|cn
IDX:SZCOMP|선전 성분|399001.SZ|2|SZSE:399001|중국 심천|cn
IDX:CSI300|CSI 300|naver:.CSI300|2|SSE:000300 SZSE:399300|중국|cn
IDX:TAIEX|대만 가권|^TWII|2|TWSE:TAIEX TVC:TWII|자취안 Taiwan|tw
IDX:SENSEX|인도 센섹스|^BSESN|2|BSE:SENSEX|뭄바이|in
IDX:NIFTY|인도 니프티 50|^NSEI|2|NSE:NIFTY|인도|in
IDX:BANKNIFTY|인도 니프티 은행|^NSEBANK|2|NSE:BANKNIFTY|인도|in
IDX:STI|싱가포르 STI|^STI|2|TVC:STI SGX:STI|스트레이츠타임스|sg
IDX:VNINDEX|베트남 VN|naver:.VNI|2|HOSE:VNINDEX|호치민|vn
IDX:JKSE|인도네시아 종합|^JKSE|2|IDX:COMPOSITE|자카르타|id
IDX:KLCI|말레이시아 KLCI|^KLSE|2|FTSEMYX:FBMKLCI|쿠알라룸푸르|my
IDX:XJO|호주 S&P/ASX 200|^AXJO|2|ASX:XJO|오스트레일리아|au
IDX:NZ50|뉴질랜드 NZ50|^NZ50|2|NZX:NZ50G|뉴질랜드|nz
IDX:UKX|영국 FTSE 100|^FTSE|2|TVC:UKX FTSE:UKX|런던 풋시|gb
IDX:DAX|독일 DAX|^GDAXI|2|XETR:DAX TVC:DEU40|닥스|de
IDX:CAC40|프랑스 CAC 40|^FCHI|2|EURONEXT:PX1 TVC:CAC40|파리|eu
IDX:SX5E|유로스톡스 50|^STOXX50E|2|TVC:SX5E STOXX:SX5E|유럽 EuroStoxx50 EuroStoxx|eu
IDX:SXXP|스톡스 유럽 600|^STOXX|2|STOXX:SXXP TVC:SXXP|유럽|eu
IDX:IBEX|스페인 IBEX 35|^IBEX|2|BME:IBC TVC:IBEX35|마드리드|eu
IDX:FTSEMIB|이탈리아 FTSE MIB|FTSEMIB.MI|2|INDEX:FTSEMIB MIL:FTSEMIB|밀라노|it
IDX:AEX|네덜란드 AEX|^AEX|2|EURONEXT:AEX|암스테르담|eu
IDX:SMI|스위스 SMI|^SSMI|2|SIX:SMI TVC:SMI|취리히|ch
IDX:OMXS30|스웨덴 OMX 30|^OMX|2|OMXSTO:OMXS30|스톡홀름|se
IDX:TSX|캐나다 S&P/TSX|^GSPTSE|2|TSX:TSX TVC:TSX|토론토|ca
IDX:IBOV|브라질 보베스파|^BVSP|2|BMFBOVESPA:IBOV|상파울루|br
IDX:MEXBOL|멕시코 IPC|^MXX|2|BMV:ME|멕시코|mx
IDX:TA125|이스라엘 TA-125|^TA125.TA|2|TASE:TA125|텔아비브|il`,
  ],
  [
    '금리',
    'yield',
    `IDX:US03M|미국 3개월물 금리|^IRX|3|TVC:US03M|국채
IDX:US05Y|미국 5년물 금리|^FVX|3|TVC:US05Y|국채
IDX:US10Y|미국 10년물 금리|^TNX|3|TVC:US10Y TVC:TNX CBOE:TNX|국채
IDX:US30Y|미국 30년물 금리|^TYX|3|TVC:US30Y|국채
IDX:US06M|미국 6개월물 금리|ust:DGS6MO|2|TVC:US06M|국채|data
IDX:US01Y|미국 1년물 금리|ust:DGS1|2|TVC:US01Y|국채|data
IDX:US02Y|미국 2년물 금리|ust:DGS2|2|TVC:US02Y|국채|data
IDX:US03Y|미국 3년물 금리|ust:DGS3|2|TVC:US03Y|국채|data
IDX:US07Y|미국 7년물 금리|ust:DGS7|2|TVC:US07Y|국채|data
IDX:US20Y|미국 20년물 금리|ust:DGS20|2|TVC:US20Y|국채|data
IDX:JP02Y|일본 2년물 금리|jgb:2Y|3|TVC:JP02Y|국채|data
IDX:JP05Y|일본 5년물 금리|jgb:5Y|3|TVC:JP05Y|국채|data
IDX:JP10Y|일본 10년물 금리|jgb:10Y|3|TVC:JP10Y|국채|data
IDX:JP20Y|일본 20년물 금리|jgb:20Y|3|TVC:JP20Y|국채|data
IDX:JP30Y|일본 30년물 금리|jgb:30Y|3|TVC:JP30Y|국채|data`,
  ],
  [
    '원자재',
    'fut',
    `FUT:GC|금 선물|GC=F|2|COMEX:GC1!|골드 XAUUSD 금값 Gold
FUT:SI|은 선물|SI=F|3|COMEX:SI1!|실버 XAGUSD 은값 Silver
FUT:HG|구리 선물|HG=F|4|COMEX:HG1!|동 전기동 Copper
FUT:PL|백금 선물|PL=F|2|NYMEX:PL1!|플래티넘 Platinum
FUT:PA|팔라듐 선물|PA=F|2|NYMEX:PA1!|Palladium
FUT:ALI|알루미늄 선물|ALI=F|2|COMEX:ALI1!|Aluminum Aluminium
FUT:TIO|철광석 선물|TIO=F|2|COMEX:TIO1!|아이언오어 IronOre
FUT:HRC|열연강판 선물|HRC=F|2|COMEX:HRC1!|철강 Steel HotRolledCoil
FUT:CL|WTI 원유 선물|CL=F|2|NYMEX:CL1!|유가 기름 서부텍사스 USOIL Oil Crude CrudeOil
FUT:BZ|브렌트유 선물|BZ=F|2|NYMEX:BZ1!|유가 기름 UKOIL Brent BrentOil BrentCrude
FUT:NG|천연가스 선물|NG=F|3|NYMEX:NG1!|헨리허브 NaturalGas NatGas HenryHub
FUT:RB|휘발유 선물|RB=F|4|NYMEX:RB1!|가솔린 Gasoline RBOB
FUT:HO|난방유 선물|HO=F|4|NYMEX:HO1!|경유 디젤 HeatingOil Diesel
FUT:ZC|옥수수 선물|ZC=F|2|CBOT:ZC1!|콘 곡물 Corn|grain
FUT:ZS|대두 선물|ZS=F|2|CBOT:ZS1!|콩 곡물 Soybean Soybeans|grain
FUT:ZW|밀 선물|ZW=F|2|CBOT:ZW1!|소맥 곡물 Wheat|grain
FUT:KE|경질밀 선물|KE=F|2|CBOT:KE1!|소맥 곡물 KansasWheat HardRedWheat|grain
FUT:ZL|대두유 선물|ZL=F|2|CBOT:ZL1!|콩기름 SoybeanOil|grain
FUT:ZM|대두박 선물|ZM=F|2|CBOT:ZM1!|사료 SoybeanMeal|grain
FUT:ZO|귀리 선물|ZO=F|2|CBOT:ZO1!|곡물 Oats|grain
FUT:ZR|쌀 선물|ZR=F|3|CBOT:ZR1!|곡물 Rice RoughRice|grain
FUT:KC|커피 선물|KC=F|2|ICEUS:KC1!|아라비카 Coffee|coffee
FUT:CC|코코아 선물|CC=F|2|ICEUS:CC1!|카카오 초콜릿 Cocoa|coffee
FUT:SB|설탕 선물|SB=F|2|ICEUS:SB1!|원당 Sugar|sugar
FUT:CT|면화 선물|CT=F|2|ICEUS:CT1!|목화 Cotton|cotton
FUT:OJ|오렌지주스 선물|OJ=F|2|ICEUS:OJ1!|농축 OrangeJuice|juice
FUT:LBR|목재 선물|LBR=F|2|CME:LBR1!|럼버 나무 Lumber|lumber
FUT:LE|생우 선물|LE=F|3|CME:LE1!|소 축산 LiveCattle Cattle|meat
FUT:GF|비육우 선물|GF=F|3|CME:GF1!|소 축산 FeederCattle|meat
FUT:HE|돈육 선물|HE=F|3|CME:HE1!|돼지 축산 LeanHogs Hogs|meat`,
  ],
  [
    '선물',
    'fut',
    `FUT:ES|S&P 500 선물|ES=F|2|CME_MINI:ES1!|미국 지수선물
FUT:NQ|나스닥 100 선물|NQ=F|2|CME_MINI:NQ1!|미국 지수선물
FUT:YM|다우 선물|YM=F|0|CBOT_MINI:YM1!|미국 지수선물
FUT:RTY|러셀 2000 선물|RTY=F|2|CME_MINI:RTY1!|미국 지수선물
FUT:NKD|니케이 225 선물(달러)|NKD=F|0|CME:NKD1!|일본 지수선물
FUT:MES|마이크로 S&P 500 선물|MES=F|2|CME_MINI:MES1!|
FUT:MNQ|마이크로 나스닥 100 선물|MNQ=F|2|CME_MINI:MNQ1!|
FUT:MGC|마이크로 금 선물|MGC=F|2|COMEX_MINI:MGC1!|MicroGold
FUT:SIL|마이크로 은 선물|SIL=F|3|COMEX_MINI:SIL1!|MicroSilver
FUT:BTC|비트코인 선물(CME)|BTC=F|0|CME:BTC1!|BitcoinFutures
FUT:ETH|이더리움 선물(CME)|ETH=F|2|CME:ETH1!|EthereumFutures
FUT:ZT|미국 2년 국채 선물|ZT=F|4|CBOT:ZT1!|채권
FUT:ZF|미국 5년 국채 선물|ZF=F|4|CBOT:ZF1!|채권
FUT:ZN|미국 10년 국채 선물|ZN=F|4|CBOT:ZN1!|채권
FUT:ZB|미국 30년 국채 선물|ZB=F|4|CBOT:ZB1!|채권
FUT:UB|미국 초장기 국채 선물|UB=F|4|CBOT:UB1!|채권
FUT:6E|유로 선물|6E=F|5|CME:6E1!|통화 EuroFutures
FUT:6J|엔 선물|6J=F|7|CME:6J1!|통화 YenFutures
FUT:6B|파운드 선물|6B=F|4|CME:6B1!|통화 PoundFutures
FUT:6A|호주 달러 선물|6A=F|4|CME:6A1!|통화
FUT:6C|캐나다 달러 선물|6C=F|4|CME:6C1!|통화
FUT:6S|스위스 프랑 선물|6S=F|4|CME:6S1!|통화`,
  ],
  ['환율', 'fut', `IDX:DXY|달러 지수|DX-Y.NYB|3|TVC:DXY ICEUS:DXY CAPITALCOM:DXY|달러인덱스 DollarIndex`],
];
export const CURRENCY: Record<string, string> = {
  USD: '달러',
  EUR: '유로',
  JPY: '엔',
  GBP: '파운드',
  CHF: '스위스 프랑',
  AUD: '호주 달러',
  NZD: '뉴질랜드 달러',
  CAD: '캐나다 달러',
  CNY: '위안',
  CNH: '역외 위안',
  HKD: '홍콩 달러',
  SGD: '싱가포르 달러',
  TWD: '대만 달러',
  KRW: '원',
  INR: '인도 루피',
  THB: '태국 밧',
  VND: '베트남 동',
  IDR: '인도네시아 루피아',
  PHP: '필리핀 페소',
  MYR: '말레이시아 링깃',
  MXN: '멕시코 페소',
  BRL: '브라질 헤알',
  ZAR: '남아공 랜드',
  TRY: '튀르키예 리라',
  RUB: '러시아 루블',
  SEK: '스웨덴 크로나',
  NOK: '노르웨이 크로네',
  DKK: '덴마크 크로네',
  PLN: '폴란드 즈워티',
  CZK: '체코 코루나',
  HUF: '헝가리 포린트',
  ILS: '이스라엘 셰켈',
  AED: 'UAE 디르함',
};
// 실제 일봉이 수천 개 있는 짝만 넣는다 (2026-12 실측). 위안/원·베트남 동/원처럼 과거가 하루뿐인 짝은 없다
const PAIRS =
  'USDKRW EURKRW JPYKRW GBPKRW AUDKRW CHFKRW HKDKRW CADKRW SGDKRW TWDKRW THBKRW NZDKRW INRKRW EURUSD USDJPY GBPUSD AUDUSD NZDUSD USDCAD USDCHF USDCNY USDHKD USDSGD USDTWD USDINR USDTHB USDVND USDIDR USDPHP USDMYR USDMXN USDBRL USDZAR USDTRY USDRUB USDSEK USDNOK USDDKK USDPLN USDCZK USDHUF USDILS USDAED EURJPY EURGBP EURCHF EURAUD EURCAD EURNZD EURCNY GBPJPY GBPAUD GBPCAD GBPCHF GBPNZD AUDJPY AUDCAD AUDCHF AUDNZD NZDJPY NZDCAD CADJPY CADCHF CHFJPY MXNJPY';
const FX_FROM = ['FX', 'FX_IDC', 'OANDA', 'FOREXCOM', 'SAXO', 'CAPITALCOM', 'PEPPERSTONE', 'ICMARKETS', 'EIGHTCAP'];

export const SPECIAL: Record<string, Special> = {};
for (const [kind, cal, lines] of T)
  for (const l of lines.split('\n')) {
    const [id, name, code, digits, alias, also, c] = l.split('|');
    SPECIAL[id] = {
      name,
      kind,
      code,
      cal: (c || cal) as CalId,
      digits: +digits,
      alias: alias.split(' ').filter(Boolean),
      also: also ?? '',
    };
  }
for (const p of PAIRS.split(' ')) {
  const a = p.slice(0, 3),
    b = p.slice(3);
  SPECIAL[`FX:${p}`] = {
    // 우리말에서는 원화 환율만 "원/달러"처럼 거꾸로 부른다
    name: b === 'KRW' ? `원/${CURRENCY[a]} 환율` : `${CURRENCY[a]}/${CURRENCY[b]}`,
    kind: '환율',
    code: (a === 'USD' ? b : p) + '=X',
    cal: 'fx',
    digits: /JPY$/.test(p) ? 3 : /(KRW|VND|IDR)$/.test(p) ? (a === 'JPY' || a === 'INR' ? 4 : 2) : 5,
    alias: FX_FROM.slice(1).map((x) => `${x}:${p}`),
    also: `환율 ${CURRENCY[a]} ${CURRENCY[b]}`,
  };
}

/** 무료로 받을 수 없는 종목과, 대신 볼 만한 것. 값이 다르므로 몰래 바꾸지 않고 고르게 한다. */
export const INSTEAD: [RegExp, string, string[]][] = [
  [/:(XAUUSD|GOLD)$/, '금 현물은 무료로 받을 수 있는 과거 시세가 없습니다.', ['FUT:GC', 'BINANCE:XAUUSDT.P']],
  [/:(XAGUSD|SILVER)$/, '은 현물은 무료로 받을 수 있는 과거 시세가 없습니다.', ['FUT:SI', 'BINANCE:XAGUSDT.P']],
  [/:(USOIL|WTICOUSD|WTI)$/, '원유 CFD의 시세는 무료로 받을 수 없습니다.', ['FUT:CL']],
  [/:(UKOIL|BCOUSD|BRENT)$/, '브렌트유 CFD의 시세는 무료로 받을 수 없습니다.', ['FUT:BZ']],
  [
    /:(BTC|ETH|TOTAL\d?|OTHERS|USDT)(\.D|ES)?$/,
    '코인 전체 시가총액과 점유율은 무료 과거 시세가 없습니다.',
    ['BINANCE:BTCUSDT', 'BINANCE:ETHBTC'],
  ],
];

/** 나라별 증권거래소: 이름, Yahoo 접미사(여러 개면 차례로 찾는다), 달력, TradingView 이름들 */
export const EXCHANGES: Record<string, { name: string; sfx: string[]; cal: CalId; tv: string[]; digits?: number }> = {
  BCBA: { name: '부에노스아이레스', sfx: ['.BA'], cal: 'ar', tv: ['BYMA'] },
  NEO: { name: '캐나다 Cboe', sfx: ['.NE'], cal: 'ca', tv: ['NEOCA'] },
  PRA: { name: '프라하', sfx: ['.PR'], cal: 'cz', tv: ['PSECZ'] },
  BET: { name: '부다페스트', sfx: ['.BD'], cal: 'hu', tv: ['BUX'] },
  TSE: { name: '도쿄', sfx: ['.T'], cal: 'jp', tv: ['TYO'], digits: 1 },
  HKEX: { name: '홍콩', sfx: ['.HK'], cal: 'hk', tv: [] },
  SSE: { name: '상하이', sfx: ['.SS'], cal: 'cn', tv: [] },
  SZSE: { name: '선전', sfx: ['.SZ'], cal: 'cn', tv: [] },
  TWSE: { name: '대만', sfx: ['.TW'], cal: 'tw', tv: [] },
  TPEX: { name: '대만 장외', sfx: ['.TWO'], cal: 'tw', tv: [] },
  NSE: { name: '인도 NSE', sfx: ['.NS'], cal: 'in', tv: [] },
  BSE: { name: '인도 BSE', sfx: ['.BO'], cal: 'in', tv: [] },
  SGX: { name: '싱가포르', sfx: ['.SI'], cal: 'sg', tv: [] },
  ASX: { name: '호주', sfx: ['.AX'], cal: 'au', tv: [] },
  NZX: { name: '뉴질랜드', sfx: ['.NZ'], cal: 'nz', tv: [] },
  JKT: { name: '인도네시아', sfx: ['.JK'], cal: 'id', tv: [], digits: 0 },
  MYX: { name: '말레이시아', sfx: ['.KL'], cal: 'my', tv: [] },
  SET: { name: '태국', sfx: ['.BK'], cal: 'th', tv: [] },
  HOSE: { name: '베트남', sfx: ['.VN'], cal: 'vn', tv: ['HNX', 'UPCOM'], digits: 0 },
  LSE: { name: '런던', sfx: ['.L'], cal: 'gb', tv: ['LSIN'] },
  XETR: { name: '독일', sfx: ['.DE'], cal: 'de', tv: ['XETRA'] },
  EURONEXT: { name: '유로넥스트', sfx: ['.PA', '.AS', '.BR', '.LS'], cal: 'eu', tv: [] },
  EURONEXTDUB: { name: '더블린', sfx: ['.IR'], cal: 'ie', tv: [] },
  MIL: { name: '밀라노', sfx: ['.MI'], cal: 'it', tv: [] },
  BME: { name: '마드리드', sfx: ['.MC'], cal: 'eu', tv: [] },
  SIX: { name: '스위스', sfx: ['.SW'], cal: 'ch', tv: [] },
  OMXSTO: { name: '스톡홀름', sfx: ['.ST'], cal: 'se', tv: [] },
  OMXCOP: { name: '코펜하겐', sfx: ['.CO'], cal: 'dk', tv: [] },
  OMXHEX: { name: '헬싱키', sfx: ['.HE'], cal: 'fi', tv: [] },
  OSL: { name: '오슬로', sfx: ['.OL'], cal: 'no', tv: [] },
  VIE: { name: '빈', sfx: ['.VI'], cal: 'at', tv: [] },
  GPW: { name: '바르샤바', sfx: ['.WA'], cal: 'pl', tv: [] },
  ATHEX: { name: '아테네', sfx: ['.AT'], cal: 'gr', tv: [] },
  BIST: { name: '이스탄불', sfx: ['.IS'], cal: 'tr', tv: [] },
  TASE: { name: '텔아비브', sfx: ['.TA'], cal: 'il', tv: [] },
  JSE: { name: '요하네스버그', sfx: ['.JO'], cal: 'za', tv: [] },
  TSX: { name: '토론토', sfx: ['.TO'], cal: 'ca', tv: [] },
  TSXV: { name: '토론토 벤처', sfx: ['.V'], cal: 'ca', tv: [] },
  BMFBOVESPA: { name: '브라질', sfx: ['.SA'], cal: 'br', tv: [] },
  BMV: { name: '멕시코', sfx: ['.MX'], cal: 'mx', tv: [] },
};
/** 코인 거래소. 이름 뒤의 perp는 무기한 선물(TradingView 표기 .P)을 주는지 */
export const VENUES: Record<string, { name: string; perp: boolean }> = {
  BINANCE: { name: 'Binance', perp: true },
  UPBIT: { name: 'Upbit', perp: false },
  BITHUMB: { name: 'Bithumb', perp: false },
  BYBIT: { name: 'Bybit', perp: true },
  OKX: { name: 'OKX', perp: true },
  COINBASE: { name: 'Coinbase', perp: false },
  BITSTAMP: { name: 'Bitstamp', perp: false },
  KRAKEN: { name: 'Kraken', perp: false },
  BITFINEX: { name: 'Bitfinex', perp: false },
  BITGET: { name: 'Bitget', perp: true },
  GATE: { name: 'Gate', perp: false },
  KUCOIN: { name: 'KuCoin', perp: false },
  MEXC: { name: 'MEXC', perp: false },
};

/** FRED(미국 연방준비은행의 공개 경제 자료) 가운데 많이 보는 것. 다른 것도 FRED:코드로 바로 열 수 있다 */
export const MACRO: Record<string, { name: string; digits: number }> = Object.fromEntries(
  `CPIAUCSL|미국 소비자물가지수(CPI)|1
CPILFESL|미국 근원 소비자물가지수|1
PCEPI|미국 PCE 물가지수|2
PCEPILFE|미국 근원 PCE 물가지수|2
PPIACO|미국 생산자물가지수(PPI)|1
UNRATE|미국 실업률|1
PAYEMS|미국 비농업 고용(천 명)|0
ICSA|미국 신규 실업수당 청구|0
JTSJOL|미국 구인 건수(JOLTS, 천 건)|0
CES0500000003|미국 시간당 평균 임금|2
FEDFUNDS|미국 기준금리(월평균)|2
DFF|미국 기준금리(하루)|2
DFEDTARU|미국 기준금리 목표 상단|2
SOFR|SOFR 금리|2
T10Y2Y|미국 장단기 금리차(10년−2년)|2
T10Y3M|미국 장단기 금리차(10년−3개월)|2
DFII10|미국 10년 실질금리|2
T10YIE|미국 10년 기대인플레이션|2
T5YIFR|미국 5년 뒤 5년 기대인플레이션|2
BAMLH0A0HYM2|미국 하이일드 스프레드|2
BAMLC0A0CM|미국 투자등급 스프레드|2
MORTGAGE30US|미국 30년 주택담보대출 금리|2
M2SL|미국 통화량 M2(십억 달러)|1
WALCL|연준 총자산(백만 달러)|0
RRPONTSYD|연준 역레포 잔액(십억 달러)|1
WTREGEN|미국 재무부 현금 잔고(백만 달러)|0
TOTRESNS|미국 은행 지급준비금(십억 달러)|1
GDP|미국 명목 GDP(십억 달러)|1
GDPC1|미국 실질 GDP(십억 달러)|1
INDPRO|미국 산업생산지수|2
RSAFS|미국 소매판매(백만 달러)|0
HOUST|미국 주택착공(천 호)|0
CSUSHPISA|미국 케이스실러 주택가격지수|2
UMCSENT|미시간대 소비자심리지수|1
STLFSI4|세인트루이스 금융스트레스지수|3
NFCI|시카고 연준 금융여건지수|3
USREC|미국 경기침체 기간(1=침체)|0
DTWEXBGS|달러 지수(교역 가중)|3
IRLTLT01KRM156N|한국 10년 국채 금리(월)|2
IR3TIB01KRM156N|한국 3개월 금리(월)|2
KORCPIALLMINMEI|한국 소비자물가지수|2
IRLTLT01DEM156N|독일 10년 국채 금리(월)|2
IRLTLT01GBM156N|영국 10년 국채 금리(월)|2
IRLTLT01JPM156N|일본 10년 국채 금리(월)|2
ECBDFR|유럽중앙은행 예금금리|2
ECBASSETSW|유럽중앙은행 총자산(백만 유로)|0`
    .split('\n')
    .map((l) => {
      const [code, name, d] = l.split('|');
      return [code, { name, digits: +d }];
    }),
);

/** 관심종목에 한 번에 넣을 수 있는 묶음. "#"은 구역 이름 */
export const BUNDLES: { name: string; about: string; items: string[] }[] = [
  {
    name: '오늘의 시장',
    about: '지수·금리·환율·원자재·코인을 한눈에',
    items:
      '#주가지수|IDX:SPX|IDX:NDX|IDX:SOX|IDX:VIX|IDX:KOSPI|IDX:KOSDAQ|IDX:NI225|IDX:HSI|#선물|FUT:ES|FUT:NQ|#금리와 달러|IDX:US02Y|IDX:US10Y|IDX:US30Y|IDX:DXY|FX:USDKRW|#원자재|FUT:GC|FUT:SI|FUT:CL|FUT:HG|#코인|BINANCE:BTCUSDT|BINANCE:ETHUSDT'.split(
        '|',
      ),
  },
  {
    name: '세계 지수',
    about: '미국, 아시아, 유럽, 그 밖의 나라',
    items:
      '#미국|IDX:SPX|IDX:NDX|IDX:IXIC|IDX:DJI|IDX:RUT|IDX:SOX|IDX:VIX|#한국|IDX:KOSPI|IDX:KOSPI200|IDX:KOSDAQ|#아시아|IDX:NI225|IDX:TOPIX|IDX:HSI|IDX:HSCEI|IDX:SHCOMP|IDX:CSI300|IDX:TAIEX|IDX:NIFTY|IDX:VNINDEX|IDX:STI|IDX:XJO|#유럽|IDX:SX5E|IDX:DAX|IDX:CAC40|IDX:UKX|IDX:FTSEMIB|IDX:IBEX|IDX:SMI|#아메리카|IDX:TSX|IDX:IBOV|IDX:MEXBOL'.split(
        '|',
      ),
  },
  {
    name: '원자재',
    about: '귀금속, 에너지, 금속, 농산물',
    items:
      '#귀금속|FUT:GC|FUT:SI|FUT:PL|FUT:PA|#에너지|FUT:CL|FUT:BZ|FUT:NG|FUT:RB|FUT:HO|#금속|FUT:HG|FUT:ALI|FUT:TIO|#곡물|FUT:ZC|FUT:ZS|FUT:ZW|FUT:ZL|#기호품과 축산|FUT:KC|FUT:CC|FUT:SB|FUT:CT|FUT:OJ|FUT:LE|FUT:HE'.split(
        '|',
      ),
  },
  {
    name: '환율',
    about: '원화 환율과 주요 통화',
    items:
      '#원화|FX:USDKRW|FX:JPYKRW|FX:EURKRW|FX:GBPKRW|FX:HKDKRW|FX:TWDKRW|FX:AUDKRW|#달러|IDX:DXY|FX:EURUSD|FX:USDJPY|FX:GBPUSD|FX:USDCNY|FX:AUDUSD|FX:USDCAD|FX:USDCHF|FX:NZDUSD|#교차|FX:EURJPY|FX:GBPJPY|FX:EURGBP|FX:AUDJPY'.split(
        '|',
      ),
  },
  {
    name: '금리와 경제지표',
    about: '미국·일본 국채, 물가, 고용, 통화량',
    items:
      '#미국 국채|IDX:US03M|IDX:US02Y|IDX:US05Y|IDX:US10Y|IDX:US30Y|FRED:T10Y2Y|#일본 국채|IDX:JP02Y|IDX:JP10Y|IDX:JP30Y|#연준|FRED:DFEDTARU|FRED:WALCL|FRED:M2SL|FRED:RRPONTSYD|#물가와 고용|FRED:CPIAUCSL|FRED:PCEPILFE|FRED:UNRATE|FRED:PAYEMS|FRED:ICSA|#위험 신호|FRED:BAMLH0A0HYM2|FRED:NFCI|IDX:MOVE'.split(
        '|',
      ),
  },
  {
    name: '코인',
    about: '바이낸스 대표 코인과 원화 시장',
    items:
      '#달러 시장|BINANCE:BTCUSDT|BINANCE:ETHUSDT|BINANCE:SOLUSDT|BINANCE:XRPUSDT|BINANCE:BNBUSDT|BINANCE:DOGEUSDT|BINANCE:ADAUSDT|BINANCE:LINKUSDT|BINANCE:SUIUSDT|BINANCE:AVAXUSDT|#원화 시장|UPBIT:BTCKRW|UPBIT:ETHKRW|UPBIT:XRPKRW|UPBIT:SOLKRW|#무기한 선물|BINANCE:BTCUSDT.P|BINANCE:ETHUSDT.P|BINANCE:XAUUSDT.P|#비율|BINANCE:ETHBTC|BINANCE:SOLBTC'.split(
        '|',
      ),
  },
  {
    name: '한국 대표 종목',
    about: '시가총액이 큰 종목과 ETF',
    items:
      '#반도체와 전자|KR:005930|KR:000660|KR:009150|KR:402340|#2차전지와 화학|KR:373220|KR:006400|KR:051910|KR:247540|KR:086520|#자동차와 중공업|KR:005380|KR:000270|KR:012450|KR:329180|KR:034020|#바이오|KR:207940|KR:068270|KR:196170|#인터넷과 금융|KR:035420|KR:035720|KR:105560|KR:055550|#ETF|KR:069500|KR:122630|KR:252670|KR:229200|KR:360750|KR:133690'.split(
        '|',
      ),
  },
  {
    name: '해외 대표 종목',
    about: '일본, 홍콩·중국, 대만, 유럽',
    items:
      '#일본|TSE:7203|TSE:6758|TSE:8035|TSE:6857|TSE:9984|TSE:7974|TSE:8306|#홍콩과 중국|HKEX:700|HKEX:9988|HKEX:1810|HKEX:1211|HKEX:981|SSE:600519|SZSE:300750|#대만|TWSE:2330|TWSE:2317|TWSE:2454|#아메리카|BCBA:YPFD|BCBA:GGAL|BCBA:PAMP|NEO:AAPL|NEO:MSFT|NEO:SHOP|#유럽|PRA:CEZ|PRA:KOMB|PRA:MONET|BET:OTP|BET:MOL|EURONEXT:ASML|EURONEXT:MC|EURONEXT:RMS|XETR:SAP|XETR:RHM|OMXCOP:NOVO_B|SIX:NESN|LSE:AZN|LSE:RR'.split(
        '|',
      ),
  },
];

/** 자주 보는 비율과 차이. 긴 식 대신 이 이름을 코드 자리에 보여 준다 */
export const COMBOS: Record<string, { name: string; also: string; note?: string }> = {
  'UPBIT:BTCKRW/BINANCE:BTCUSDT/FX:USDKRW': {
    name: '김치 프리미엄',
    also: '김프 kimchi premium 비트코인',
    note: '1이면 국내외 가격이 같고, 1.02면 국내가 2% 비쌉니다. 테더(USDT)와 달러의 차이도 섞여 있습니다.',
  },
  'FUT:GC/FUT:SI': { name: '금/은', also: 'gold silver ratio 금은비' },
  'FUT:HG/FUT:GC': { name: '구리/금', also: 'copper gold ratio' },
  'BINANCE:BTCUSDT/FUT:GC': { name: '비트코인/금', also: 'bitcoin gold' },
  'FX:USDKRW/FX:USDCNY': { name: '원/위안', also: 'CNYKRW 위안화' },
  'IDX:KOSPI/FX:USDKRW': { name: '달러로 본 코스피', also: 'kospi usd 달러환산' },
  'US:QQQ/US:SPY': { name: '나스닥/S&P 500', also: 'qqq spy 성장주 강도' },
  'IDX:SOX/IDX:SPX': { name: '반도체/S&P 500', also: 'sox 반도체 강도' },
  'IDX:RUT/IDX:SPX': { name: '소형주/S&P 500', also: 'russell 러셀' },
  'US:HYG/US:IEF': { name: '하이일드/국채', also: '위험 선호 risk' },
  'IDX:US10Y-IDX:JP10Y': { name: '미국·일본 금리차', also: '10년 국채 엔캐리' },
  'FUT:BZ-FUT:CL': { name: '브렌트·WTI 가격차', also: '유가 스프레드' },
};
BUNDLES.push({
  name: '비율과 차이',
  about: '김치 프리미엄, 금/은, 원/위안, 달러로 본 코스피',
  items: [
    '#한국에서 볼 것',
    'UPBIT:BTCKRW/BINANCE:BTCUSDT/FX:USDKRW',
    'IDX:KOSPI/FX:USDKRW',
    'FX:USDKRW/FX:USDCNY',
    '#시장의 분위기',
    'US:QQQ/US:SPY',
    'IDX:SOX/IDX:SPX',
    'IDX:RUT/IDX:SPX',
    'US:HYG/US:IEF',
    'FUT:HG/FUT:GC',
    '#원자재와 금리',
    'FUT:GC/FUT:SI',
    'BINANCE:BTCUSDT/FUT:GC',
    'FUT:BZ-FUT:CL',
    'IDX:US10Y-IDX:JP10Y',
  ],
});
