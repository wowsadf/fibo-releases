export const SAMPLES: { name: string; source: string }[] = [
  {
    name: '이동평균 교차',
    source: `//@version=5
strategy("이동평균 교차", overlay=true, initial_capital=10000, default_qty_type=strategy.percent_of_equity, default_qty_value=100, commission_type=strategy.commission.percent, commission_value=0.05)
빠름 = input.int(20, "빠른 선", minval=1)
느림 = input.int(60, "느린 선", minval=2)
f = ta.sma(close, 빠름)
s = ta.sma(close, 느림)
if ta.crossover(f, s)
    strategy.entry("매수", strategy.long)
if ta.crossunder(f, s)
    strategy.close("매수")
plot(f, "빠른 선", color=color.orange)
plot(s, "느린 선", color=color.blue)
`,
  },
  {
    name: 'RSI 되돌림과 손절',
    source: `//@version=5
strategy("RSI 되돌림", overlay=false, initial_capital=10000, default_qty_type=strategy.percent_of_equity, default_qty_value=100, commission_type=strategy.commission.percent, commission_value=0.05)
기간 = input.int(14, "RSI 기간", minval=2)
사는값 = input.float(30, "이 아래에서 올라올 때 산다")
파는값 = input.float(65, "이 위로 가면 판다")
손절 = input.float(8, "손절 %", minval=0.5, step=0.5)
r = ta.rsi(close, 기간)
if ta.crossover(r, 사는값)
    strategy.entry("매수", strategy.long)
if strategy.position_size > 0
    strategy.exit("손절", "매수", stop=strategy.position_avg_price * (1 - 손절 / 100))
if ta.crossover(r, 파는값)
    strategy.close("매수")
plot(r, "RSI", color=color.purple)
hline(사는값)
hline(파는값)
`,
  },
  {
    name: '신고가 돌파와 추적 손절',
    source: `//@version=5
strategy("신고가 돌파", overlay=true, initial_capital=10000, default_qty_type=strategy.percent_of_equity, default_qty_value=100, commission_type=strategy.commission.percent, commission_value=0.05)
돌파 = input.int(55, "며칠 신고가")
이탈 = input.int(20, "며칠 신저가에 판다")
위 = ta.highest(high, 돌파)[1]
아래 = ta.lowest(low, 이탈)[1]
if close > 위
    strategy.entry("매수", strategy.long)
if close < 아래
    strategy.close("매수")
plot(위, "신고가", color=color.teal)
plot(아래, "신저가", color=color.red)
`,
  },
  {
    name: '지표: 거래량 급증 표시',
    source: `//@version=5
indicator("거래량 급증", overlay=true)
배수 = input.float(3, "평균의 몇 배", step=0.5)
급증 = volume > 배수 * ta.sma(volume, 20)
plotshape(급증 and close > open, title="상승 급증", location=location.belowbar, color=color.green, text="급증")
plotshape(급증 and close <= open, title="하락 급증", location=location.abovebar, color=color.red, text="급증")
`,
  },
];
export const HELP: [string, [string, string][]][] = [
  [
    '뼈대',
    [
      ['strategy("이름", initial_capital=10000)', '매매를 시험하는 전략'],
      ['indicator("이름", overlay=true)', '차트에 그리는 지표. overlay=false면 아래 칸'],
      ['x = 값  /  x := 새 값', '만들기, 바꾸기'],
      ['var x = 0', '봉이 넘어가도 값을 이어 간다'],
      ['close[1]', '한 봉 전 종가'],
    ],
  ],
  [
    '값',
    [
      ['open high low close volume', '시고저종과 거래량'],
      ['hl2 hlc3 ohlc4', '평균 가격'],
      ['bar_index', '봉 번호'],
      ['input.int(20, "이름")', '화면에서 바꿀 수 있는 값'],
    ],
  ],
  [
    '계산',
    [
      ['ta.sma ta.ema ta.rma ta.wma ta.hma ta.vwma', '이동평균'],
      ['ta.rsi ta.macd ta.stoch ta.cci ta.mfi ta.dmi', '모멘텀'],
      ['ta.atr ta.bb ta.stdev ta.supertrend ta.sar', '변동성과 추세'],
      ['ta.highest ta.lowest ta.pivothigh ta.pivotlow', '고점과 저점'],
      ['ta.crossover ta.crossunder ta.barssince ta.valuewhen', '교차와 사건'],
      ['math.abs math.max math.min math.round', '수학'],
    ],
  ],
  [
    '매매',
    [
      ['strategy.entry("이름", strategy.long)', '들어가기. 다음 봉 시가에 체결'],
      ['strategy.exit("이름", "들어간 이름", stop=, limit=, trail_points=, trail_offset=)', '손절, 익절, 추적 손절'],
      ['strategy.close("이름")', '정리하기'],
      ['strategy.position_size', '지금 가진 수량'],
    ],
  ],
  [
    '그리기',
    [
      ['plot(값, "이름", color=color.blue)', '선'],
      ['plotshape(조건, location=location.belowbar)', '표시'],
      ['hline(30)', '수평선'],
      ['bgcolor(조건 ? color.new(color.red, 85) : na)', '배경'],
    ],
  ],
  [
    '아직 안 되는 것',
    [
      ['request.security', '다른 종목이나 간격 불러오기'],
      ['array, matrix, map, table, line, label, box', '묶음 자료와 그리기 객체'],
      ['library, import, method', '라이브러리'],
    ],
  ],
];
