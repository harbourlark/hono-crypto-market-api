# Contributing

Contributions, bug reports, and pull requests are welcome.

## Local development

```bash
npm install
npm run typecheck
npm run build
npm run smoke
```

## Guidelines

- Keep TypeScript strict (`npm run typecheck` must pass with zero errors).
- Use the official [Siebly](https://siebly.io) SDKs (`docs.siebly.com`) for all exchange REST and WebSocket traffic; do not hardcode exchange API URLs or raw `fetch` calls.
- Keep all 10 supported exchanges (`hyperliquid`, `binance`, `bybit`, `okx`, `bitget`, `kucoin`, `gateio`, `coinbase`, `kraken`, `htx`) working with zero API keys for public market data.
- Update `CHANGELOG.md` and `README.md` when adding routes, CLI flags, or exported helpers.
