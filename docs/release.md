# Releases and updates

## What gets published

`npm run share` writes these files to `share/`.

| File | Purpose |
|---|---|
| `Fibo.zip`, `Fibo.zip.sha256` | First install: launchers for Windows and macOS, the built UI, the server and its pure JavaScript dependencies |
| `fibo.json`, `fibo.gz` | What a running copy checks: version, hash, signature and contents of the update |
| `Fibo-update.fibo` | Update file for moving by hand, without a network |

Official releases are tested and signed on the maintainer's computer. **The signing key is not on GitHub.** Someone who gains access to the repository or the account still can't push a different program to existing installs.

## Forks

Use your own key and your own repository.

```sh
export FIBO_SIGNING_KEY=../my-key.pem FIBO_PUBLIC_KEY=my-public.pem
node scripts/release.mjs init
```

Then change `repo` in `scripts/release.mjs`. Keep the key safe: without it you can't update copies you have already handed out.

## How an update is applied

1. Fibo checks `fibo.json` in the latest release at startup, 5 minutes later, and every 3 hours after that (`server/updater.ts`). `FIBO_UPDATES=0` turns this off.
2. If the version is higher, it downloads `fibo.gz`, verifies the signature and hash, and stores it as `data/pending.fibo`. Damaged or wrongly signed files are discarded.
3. Fibo restarts once no window has been open for 2 minutes. If a window is open, it offers a button instead.
4. The launcher backs up `user.db` and starts the new version. It becomes the active one only after it is confirmed running. Otherwise the previous version comes back, and that release is not tried again.

Your drawings and settings in `data` are left alone. Only the current and previous versions are kept.

`scripts/start.mjs` and `scripts/update.mjs` always stay as they were in the first ZIP. Updates replace everything from `scripts/run.mjs` on.

## If something goes wrong

Quit Fibo and copy the `data` folder and `.env` somewhere safe. Never lower the database version. `data/backups/user-before-*.db` is the copy taken right before an update.

## Tests

```sh
npm run share
node tests/release-smoke.mjs   # unpack, start, update, restart, keep user data
node tests/auto-update.mjs     # update while running
```

GitHub Actions runs the same tests on Windows and macOS with a throwaway key.
