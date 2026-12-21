# Security Policy

## Scope

`hono-crypto-market-api` reads public market data only and does not require API keys or wallet private keys.

## Hardening guidance for authenticated extensions

If you fork or extend this project with private exchange endpoints:

1. **Strict IP whitelists**: bind every exchange API key to the exact egress IP addresses of your server.
2. **Minimum permissions**: enable only the permissions strictly required for your workflow (for example read-only or spot/perp trading, never withdrawals).
3. **Hyperliquid API wallets**: use a dedicated Hyperliquid API/agent wallet rather than your main wallet private key.
4. **Network exposure**: bind to `127.0.0.1` behind an authenticated reverse proxy if exposing private routes, and add authentication and rate limiting middleware before any write endpoints.

## Reporting a vulnerability

Please open a private security advisory on GitHub or report issues via https://github.com/harbourlark/hono-crypto-market-api/security/advisories rather than posting exploit details in public issues.
