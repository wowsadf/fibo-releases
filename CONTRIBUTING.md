# Contributing to Fibo

Thanks for helping. Bug reports, wrong quotes and typo fixes count as much as code. English and Korean are both fine.

## Reporting a bug

- Include the symbol, interval, operating system and Fibo version.
- If a TradingView drawing landed in the wrong place, tell us the date and price where TradingView shows it. The copied source helps most, but **it contains the position and price of your drawing**, so only share what you are happy to make public. A fresh example line is enough.
- For a wrong quote, include the date, the value Fibo shows, the right value and where it comes from.

## Making a change

1. For anything large, open an issue first.
2. Run `npm ci`, make the change, then run:

   ```sh
   npm run format
   npm run typecheck
   npm test
   ```

3. If you touched the UI, also run the matching browser test on a machine with Chrome, for example `node tests/e2e/flows.mjs`. These use live quotes, so CI does not run them.

Code comments and test names are in Korean. New ones can be in English.

## Ground rules

- **Accuracy first.** When the answer is uncertain, don't draw it; say why. A change to a calculation needs a test against a value that did not come from Fibo's own code: real data, a hand calculation or another implementation.
- Only free features that work without a key. No order execution.
- Never connect to TradingView, use its private APIs, or copy its logo or design.
- Validate anything pasted or downloaded, and never insert it into the page as HTML.
- Check whether existing code is enough before adding a dependency.
- Don't commit real quote files or other people's drawings. Prices and drawings in `tests/fixtures` are made up.

Be kind. Harassment and demeaning comments are not accepted.

Contributions are released under the [MIT license](LICENSE).
