"""backtesting.py(독립 구현)로 백테스트 기준값을 만든다. 다시 만들 때만 실행 (pip install backtesting TA-Lib)"""
import json, pathlib, warnings, pandas as pd, talib
from backtesting import Backtest, Strategy
warnings.filterwarnings('ignore')
F = pathlib.Path(__file__).parent.parent / 'fixtures'
r = json.loads((F / 'sample-1d.json').read_text()); q = r['indicators']['quote'][0]
q['close'][-1] = q['close'][-1] or r['meta']['regularMarketPrice']
df = pd.DataFrame({k.capitalize(): q[k] for k in ('open', 'high', 'low', 'close', 'volume')}, index=pd.to_datetime(r['timestamp'], unit='s')).astype(float)
class Cross(Strategy):
    def init(self):
        self.f = self.I(talib.SMA, self.data.Close, 10); self.s = self.I(talib.SMA, self.data.Close, 30)
    def next(self):
        if self.f[-1] > self.s[-1] and self.f[-2] <= self.s[-2]: self.position.close(); self.buy(size=100)
        elif self.f[-1] < self.s[-1] and self.f[-2] >= self.s[-2]: self.position.close(); self.sell(size=100)
class Bracket(Strategy):
    def init(self): self.r = self.I(talib.RSI, self.data.Close, 14)
    def next(self):
        c = self.data.Close[-1]
        if not self.position and self.r[-1] > 50 and self.r[-2] <= 50: self.buy(size=100, sl=c * 0.93, tp=c * 1.12)
out = {}
for name, S, fee in (('cross', Cross, 0.001), ('bracket', Bracket, 0.0)):
    st = Backtest(df, S, cash=1_000_000, commission=fee, trade_on_close=False, finalize_trades=False).run()
    t = st._trades
    out[name] = {'trades': [[int(a), int(b), float(c), float(d), int(s), float(p)] for a, b, c, d, s, p in zip(t.EntryBar, t.ExitBar, t.EntryPrice, t.ExitPrice, t.Size, t.PnL)]}
    print(name, len(t), round(t.PnL.sum(), 4))
(F / 'backtest-reference.json').write_text(json.dumps(out))
