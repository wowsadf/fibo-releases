"""독립 구현(TA-Lib, 없는 것은 pandas-ta-classic)으로 지표 기준값을 만든다.
다시 만들 때만 실행: python tests/reference/make_ta.py  (pip install TA-Lib numpy pandas pandas-ta-classic)"""
import json, pathlib, numpy as np, pandas as pd, talib as T, pandas_ta_classic as P
F = pathlib.Path(__file__).parent.parent / 'fixtures'
r = json.loads((F / 'sample-1d.json').read_text())
q = r['indicators']['quote'][0]
q['close'][-1] = q['close'][-1] or r['meta']['regularMarketPrice']
o, h, l, c, v = (np.array(q[k], dtype=float) for k in ('open', 'high', 'low', 'close', 'volume'))
mid = (h + l) / 2
R = {}
def put(k, x): R[k] = [None if np.isnan(a) else float(a) for a in x[-600:]]
put('sma', T.SMA(c, 20)); put('ema', T.EMA(c, 20)); put('wma', T.WMA(c, 20)); put('dema', T.DEMA(c, 20)); put('tema', T.TEMA(c, 20)); put('kama', T.KAMA(c, 10)); put('lsma', T.LINEARREG(c, 25))
u, m, d = T.BBANDS(c, 20, 2, 2); put('bb.up', u); put('bb.mid', m); put('bb.lo', d)
put('dc.up', T.MAX(h, 20)); put('dc.lo', T.MIN(l, 20)); put('psar', T.SAR(h, l, 0.02, 0.2))
put('rsi', T.RSI(c, 14)); a, b, e = T.MACD(c, 12, 26, 9); put('macd.m', a); put('macd.s', b); put('macd.h', e)
k, d = T.STOCH(h, l, c, 14, 3, 0, 3, 0); put('stoch.k', k); put('stoch.d', d)
put('cci', T.CCI(h, l, c, 20)); put('willr', T.WILLR(h, l, c, 14)); put('roc', T.ROC(c, 9)); put('mom', T.MOM(c, 10)); put('trix', T.TRIX(c, 18))
put('dmi.p', T.PLUS_DI(h, l, c, 14)); put('dmi.m', T.MINUS_DI(h, l, c, 14)); put('dmi.a', T.ADX(h, l, c, 14)); put('atr', T.ATR(h, l, c, 14))
d, u = T.AROON(h, l, 14); put('aroon.u', u); put('aroon.d', d)
put('mfi', T.MFI(h, l, c, v, 14)); x = T.OBV(c, v); put('obvd', np.diff(x, prepend=np.nan)); x = T.AD(h, l, c, v); put('adld', np.diff(x, prepend=np.nan))
put('ao', T.SMA(mid, 5) - T.SMA(mid, 34)); put('stdev', T.STDDEV(c, 20))
put('uo.u', T.ULTOSC(h, l, c, 7, 14, 28)); put('cho.c', T.ADOSC(h, l, c, v, 3, 10)); put('ppo.m', T.PPO(c, 12, 26, 1))
t = r['timestamp']; H, L, C = (pd.Series(x) for x in (h, l, c)); n = lambda f, i: f.iloc[:, i].to_numpy(dtype=float)
def one(x): return x.to_numpy(dtype=float)
x = P.vortex(H, L, C, 14); put('vortex.p', n(x, 0)); put('vortex.m', n(x, 1))
put('chop.x', one(P.chop(H, L, C, 14)))
x = P.tsi(C, fast=13, slow=25, signal=13, talib=False); put('tsi.t', n(x, 0)); put('tsi.s', n(x, 1))
x = P.kst(C, talib=False); put('kst.k', n(x, 0)); put('kst.s', n(x, 1))
put('cop.c', one(P.coppock(C, 10, 11, 14)))
x = P.fisher(H, L, 9); put('fisher.f', n(x, 0)); put('fisher.s', n(x, 1))
x = P.eri(H, L, C, 13); put('eri.u', n(x, 0)); put('eri.d', n(x, 1))
put('mass.m', one(P.massi(H, L, 9, 25)))
put('dpo.d', one(P.dpo(C, 21, centered=False)))
(F / 'ta-reference.json').write_text(json.dumps({'by': f'TA-Lib {T.__version__}, pandas-ta-classic {P.version}', 'values': R}))
print(len(R), '개 지표')
