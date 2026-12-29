# Fibo

A free charting app that runs on your own computer. It draws trend lines and Fibonacci channels precisely, and imports drawings you copied from TradingView.

[한국어](README.md) · [Download](https://github.com/wowsadf/fibo-releases/releases/latest)

![Fibo chart](docs/images/chart-light.png)

> The user interface and most documentation are in Korean.

- **Drawings stay where you put them.** Points are counted in bars, not pixels, so they survive interval changes, stock splits and longer history.
- **It does not guess.** If there is not enough history to place an imported point, the drawing is kept and the reason is shown instead of drawing it in the wrong place. Delayed quotes say how late they are.
- **Your data stays local.** No account, no server, no ads, no tracking, no paid features. There is no order execution.

Covers stocks on US, Korean, Japanese and other exchanges, 13 crypto exchanges, indices, FX, commodities, futures and rates; about 50 indicators checked against independent implementations; alerts; ratio charts; bar replay; a Pine-like script language with backtesting; and phone access over your own network.

## Run

Requires [Node.js](https://nodejs.org/) 24 or later.

1. Download **Fibo.zip** from the [latest release](https://github.com/wowsadf/fibo-releases/releases/latest) and unzip it.
2. Double-click `Fibo.cmd` (Windows) or `Fibo.command` (macOS).

Or from source:

```sh
git clone https://github.com/wowsadf/fibo-releases.git fibo
cd fibo
npm ci
npm start
```

## Notes

- Not investment advice. Quotes come from public sources (Yahoo, Naver, exchanges) fetched directly by your computer; they can be late or wrong, and you are responsible for following each provider's terms.
- Not affiliated with TradingView, Inc. Fibo never connects to or automates TradingView; it only reads what you copy yourself. TradingView is a trademark of its owner.

[MIT license](LICENSE) · [Third-party licenses](THIRD-PARTY.md) · [Contributing](CONTRIBUTING.md) · [Security](SECURITY.md)
