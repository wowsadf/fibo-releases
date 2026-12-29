# Changelog

## 0.2.4

This release is about alerts you can rely on.

- **Security:** with phone access turned on, any device on the same network could shut Fibo down without a pairing code, and alerts stopped with it. Please update if you use Fibo on your phone.
- Crypto price and drawing alerts no longer miss a price that was crossed while the live connection was down. Fibo checks 1-minute bars until the connection returns, then goes back over the gap.
- Editing an alert or its drawing while Fibo was waiting for quotes could set it off at the old price and turn it off. The same could happen to an alert you had just deleted.
- "Once per bar" alerts now follow the bars you see. They could ring twice within a US hourly bar, and every day on a monthly chart.
- An alert that has had no quotes for more than 10 minutes because the connection is down now says so.
- An exchange that keeps closing the connection is retried less and less often instead of twice a second.

## 0.2.3

- Fibo is now open source under the MIT license.
- Korean and Japanese stocks: old points drawn on minute and hourly charts are now placed using TradingView's own bar boundaries, including Korea's closing auction, Japan's lunch break and past changes in trading hours. Points that can't be confirmed are still kept rather than guessed.
- Commodities, futures and major indices can now be found by their English names, such as `gold`, `natural gas` or `nikkei`.
- Fixed Korean daily bars that arrived with a tiny fraction of the real volume.
- Fixed the percentage of a compared symbol, which could keep an old value if new quotes arrived while the chart was moving.
- Fixed the Fisher Transform, which differed from the standard definition near its extremes.

## 0.2.2

- Fixed drawings that were shifted or divided twice after a stock split, and enabled minute-chart points older than two months.
- Price alerts now follow stock splits.
- Updates are downloaded while Fibo is running and applied once its window is closed.

## 0.2.1

- Fixed alerts that could be missed in the minute your computer went to sleep.

## 0.2.0

- Signed updates, double-click launchers for Windows and macOS, and US hourly history before February 2024.
