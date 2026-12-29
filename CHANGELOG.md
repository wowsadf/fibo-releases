# Changelog

## 0.2.3

- Fibo is now open source under the MIT license.
- Korean and Japanese stocks: old points drawn on minute and hourly charts are now placed using TradingView's own bar boundaries, including Korea's closing auction, Japan's lunch break and past changes in trading hours. Points that can't be confirmed are still kept rather than guessed.
- Fixed Korean daily bars that arrived with a tiny fraction of the real volume.
- Fixed the Fisher Transform, which differed from the standard definition near its extremes.

## 0.2.2

- Fixed drawings that were shifted or divided twice after a stock split, and enabled minute-chart points older than two months.
- Price alerts now follow stock splits.
- Updates are downloaded while Fibo is running and applied once its window is closed.

## 0.2.1

- Fixed alerts that could be missed in the minute your computer went to sleep.

## 0.2.0

- Signed updates, double-click launchers for Windows and macOS, and US hourly history before February 2024.
