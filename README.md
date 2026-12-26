# CryptoTracker

## Run locally

The dashboard uses a small Node.js proxy so browser requests to CoinGecko are same-origin, and so repeated requests can use a short-lived cache. Use Node.js 18 or newer.

1. Open a terminal in the project folder.
2. Run `node server.js`.
3. Open `http://127.0.0.1:4173`.

Do not open `index.html` directly or use a static-only server such as Live Server; those modes cannot proxy CoinGecko requests. If port 4173 is busy, run `$env:PORT=4174; node server.js` in PowerShell, then open `http://127.0.0.1:4174`.

## Free hosting with live API proxy

Render Free Web Service can host both the dashboard and its Node.js CoinGecko proxy.

1. Push this project to a GitHub repository.
2. In Render, choose **New > Web Service** and connect that repository.
3. Use these settings:
   - Runtime: Node
   - Build command: `npm install`
   - Start command: `npm start`
   - Instance type: Free
4. Deploy, then use the `onrender.com` URL Render provides.

The server reads Render's `PORT` and binds publicly only when that variable is set. Free services can spin down after 15 minutes without visits, so the first visit after idle may take about a minute. CoinGecko can still rate-limit requests; cached live data or clearly labeled fallback data is used in that case.
