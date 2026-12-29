# Security policy

Please don't open a public issue for a security problem. Use **Security → Report a vulnerability** in this repository instead. Only the latest release receives fixes.

Especially useful: bypassing the update signature, another website reaching Fibo on localhost, connecting a phone without a pairing code, or running code through pasted data or quotes.

## How Fibo protects you

- The server accepts connections only from your own computer by default. Phone access is opt-in and needs a pairing code that expires after 10 minutes. Traffic on your home network is not encrypted, so enable it only on Wi-Fi you trust.
- Updates are applied only after their Ed25519 signature and SHA-256 hash check out. The signing key is not stored on GitHub.
- The first ZIP you download is not signed with an operating system certificate. Compare it with `Fibo.zip.sha256` from the same release.
