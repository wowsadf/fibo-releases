<div align="center">

<img src="web/public/icon.svg" width="88" alt="Fibo logo">

# Fibo

**Charts that keep your lines exactly where you drew them.**

A free, local-first charting app for people who live in trend lines and Fibonacci channels.<br>
Paste your drawings straight from TradingView. No account, no cloud, no subscription.

[![CI](https://github.com/wowsadf/fibo-releases/actions/workflows/ci.yml/badge.svg)](https://github.com/wowsadf/fibo-releases/actions/workflows/ci.yml)
[![Release](https://img.shields.io/github/v/release/wowsadf/fibo-releases)](https://github.com/wowsadf/fibo-releases/releases/latest)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
[![Node.js 24+](https://img.shields.io/badge/node-24%2B-339933?logo=nodedotjs&logoColor=white)](https://nodejs.org/)

[**Download**](https://github.com/wowsadf/fibo-releases/releases/latest) · [Quick start](#quick-start) · [How it stays accurate](#how-it-stays-accurate) · [한국어](README.ko.md)

<br>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/chart-dark.png">
  <img src="docs/images/chart-light.png" alt="A weekly chart with a Fibonacci channel in Fibo">
</picture>

</div>

## Why Fibo

- **Points are counted in bars, not pixels.** Switch intervals, load more history, or go through a stock split, and every line is still on the same candle.
- **It would rather say "I don't know".** If there isn't enough history to place an imported point, Fibo keeps the drawing and tells you what is missing instead of putting it in the wrong place. Late quotes say how late they are.
- **It is yours.** Drawings, alerts and settings live in a SQLite file on your computer. Nothing to sign up for, nothing tracked, nothing to pay.

## Features

- **TradingView import.** `Ctrl+C` there, `Ctrl+V` here. Colors, levels and extensions come along, and pasting twice never duplicates.
- **48 drawing tools.** Trend lines, Fibonacci channels and retracements, parallel channels, patterns, positions, text. Undo everything.
- **65 indicators**, including higher-timeframe overlays.
- **Alerts** on prices, drawings and indicators. A free Google Apps Script can keep watch while your computer is off.
- **Markets.** US, Korea, Japan and other stock exchanges, 13 crypto exchanges, indices, FX, commodities, futures, rates and economic data.
- **Ratio charts.** Type `AAPL/QQQ` or `gold/silver` and draw on the result like any other symbol.
- **Research tools.** Bar replay, a screener, and a Pine-like script language with backtesting.
- **Your phone too.** Open the same charts over your own Wi-Fi or Tailscale, with a magnifier for precise touch drawing.

<p align="center"><img src="docs/images/phone.png" width="280" alt="Fibo on a phone"></p>

> [!NOTE]
> The app itself is in Korean for now. The lines in these screenshots are examples, not investment opinions.

## Quick start

You need [Node.js](https://nodejs.org/) 24 or later.

1. Download **Fibo.zip** from the [latest release](https://github.com/wowsadf/fibo-releases/releases/latest) and unzip it somewhere permanent.
2. Double-click `Fibo.cmd` on Windows or `Fibo.command` on macOS.

Fibo updates itself from then on. Every update is signature-checked, and if a new version fails to start, the previous one comes back.

<details>
<summary><b>Run from source</b> (Windows, macOS, Linux)</summary>

```sh
git clone https://github.com/wowsadf/fibo-releases.git fibo
cd fibo
npm ci
npm start
```

Then open <http://localhost:8790>.
</details>

## How it stays accurate

Calculations are tested against something other than Fibo's own code.

| What | Checked against | Result |
|---|---|---|
| 52 indicator series | TA-Lib and pandas-ta-classic | within 1e-6 |
| Backtest trades | backtesting.py | same trades |
| US market calendar | actual trading days since 1981 | no missing or extra days |
| US 1-hour bars (AAPL, MNST) | bars counted from real 1-minute data | 18,949 bars, none missing |
| Import geometry | positions recorded by TradingView at copy time | 22 points, off by 2e-16 of the screen |
| Rendering | 1,567 bars, 100 drawings, 5 indicators on a 2022 laptop | 144 fps |

The import rules, including what is *not* proven, are written up in [docs/tradingview-import.md](docs/tradingview-import.md) (Korean).

## Under the hood

```text
web/      Preact UI and a canvas chart engine written from scratch
shared/   time axis, market calendars, drawings, indicators, clipboard parser
server/   market data, storage, alerts and signed updates; Node.js runs the TypeScript directly
cloud/    Google Apps Script that watches alerts while your computer is off
```

Five runtime dependencies: `preact`, `@preact/signals`, `ws`, `hyparquet`, `uqr`.

```sh
npm run server      # API on http://localhost:8790
npm run dev         # UI with hot reload on http://localhost:5190
npm test
npm run typecheck
```

## Contributing

Bug reports, wrong quotes and pull requests are all welcome, in English or Korean. Start with [CONTRIBUTING.md](CONTRIBUTING.md). Please report security problems [privately](SECURITY.md).

More: [Changelog](CHANGELOG.md) · [Releases and updates](docs/release.md) · [User guide](docs/guide.md) (Korean) · [Markets and limits](docs/markets.md) (Korean)

## Good to know

- Fibo cannot place orders, and it never will. Nothing here is investment advice.
- Your computer fetches quotes directly from public sources such as Yahoo, Naver and the exchanges. They can be late or wrong, and you are responsible for each provider's terms. No market data files are stored in this repository.
- Fibo is not affiliated with TradingView, Inc. It never connects to or automates TradingView; it only reads what you copy yourself. TradingView is a trademark of its owner.

## License

[MIT](LICENSE). Bundled components are listed in [THIRD-PARTY.md](THIRD-PARTY.md).
