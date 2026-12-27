# CryptoTracker

Live cryptocurrency dashboard: prices, market cap, 24h change, trending coins,
charts and coin detail pages, in USD / PKR / EUR / GBP.

**Live site:** https://crypto-tracker-gray-mu.vercel.app

## Modular JavaScript structure

The frontend uses proper ES modules with named imports/exports:

- `js/api.js` — API requests with `fetch()`, `async/await`, `response.ok`,
  `response.json()` and try-catch error handling with fallback data.
- `js/ui.js` — UI rendering, DOM updates, loading state and error state.
- `js/utils.js` — reusable formatting/escaping/debounce utilities.
- `js/main.js` — main application logic (loaded with `type="module"`),
  including dynamic search, Clear button and Retry handling.
- `js/coin.js` — coin detail page logic (also an ES module).

## Live prices

The site calls a same-origin `/api/v3/*` proxy (Cloudflare Worker in production,
`functions/api/v3/[[path]].js` on Cloudflare Pages, `server.js` locally).
The proxy tries CoinGecko first; if CoinGecko rate-limits, it falls back to
CoinLore + Kraken (free, no API key) with live currency conversion, and caches
responses briefly at the edge, so prices stay live either way.

## Run locally

Use Node.js 18 or newer:

1. Open a terminal in the project folder.
2. Run `node server.js`.
3. Open `http://127.0.0.1:4173`.

Do not open `index.html` directly or use a static-only server such as Live
Server; those modes cannot proxy the price API. If port 4173 is busy, run
`$env:PORT=4174; node server.js` in PowerShell, then open
`http://127.0.0.1:4174`.
