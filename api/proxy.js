// Same-origin live crypto price proxy.
// Primary: CoinGecko. If CoinGecko rate-limits (429/403 on shared IPs),
// falls back to CoinLore/Kraken (free, no key) transformed to CoinGecko shape,
// with live USD->PKR/EUR/GBP conversion, so prices stay live either way.
const ALLOWED = [
  /^coins\/markets$/,
  /^global$/,
  /^search\/trending$/,
  /^coins\/[a-z0-9-]+$/,
  /^coins\/[a-z0-9-]+\/market_chart$/,
];
const UA = 'CryptoTracker/1.0 (https://github.com/ameerqasim615/crypto-tracker)';

async function fxRate(currency) {
  if (!currency || currency === 'usd') return 1;
  try {
    const r = await fetch('https://open.er-api.com/v6/latest/USD', { headers: { 'User-Agent': UA } });
    const d = await r.json();
    return d.rates[currency.toUpperCase()] || 1;
  } catch (_) { return { pkr: 280, eur: 0.92, gbp: 0.79 }[currency] || 1; }
}
const icon = (sym) => `https://assets.coincap.io/assets/icons/${sym.toLowerCase()}@2x.png`;
function loreCoin(c, rate) {
  return {
    id: c.nameid, symbol: c.symbol.toLowerCase(), name: c.name,
    image: icon(c.symbol), current_price: Number(c.price_usd) * rate,
    price_change_percentage_24h: Number(c.percent_change_24h),
    market_cap: Number(c.market_cap_usd) * rate, total_volume: Number(c.volume24) * rate,
    market_cap_rank: c.rank,
  };
}
async function paprika(path, params) {
  const currency = (params.get('vs_currency') || 'usd').toLowerCase();
  const rate = await fxRate(currency);
  const get = async (u) => { const r = await fetch(u, { headers: { 'User-Agent': UA } }); if (!r.ok) throw new Error(String(r.status)); return r.json(); };
  const tickers = async () => (await get('https://api.coinlore.net/api/tickers/?start=0&limit=250')).data;
  if (path === 'coins/markets') {
    const ids = params.get('ids');
    let rows = await tickers();
    if (ids) {
      const want = ids.split(',');
      rows = rows.filter((c) => want.includes(c.nameid) || want.includes(c.symbol.toLowerCase()));
    }
    return rows.slice(0, Number(params.get('per_page')) || 100).map((c) => loreCoin(c, rate));
  }
  if (path === 'global') {
    const g = (await get('https://api.coinlore.net/api/global/'))[0];
    return { data: {
      total_market_cap: { [currency]: g.total_mcap * rate },
      total_volume: { [currency]: g.total_volume * rate },
      market_cap_percentage: { btc: Number(g.btc_d) },
      active_cryptocurrencies: g.coins_count,
    } };
  }
  if (path === 'search/trending') {
    const all = (await tickers()).slice(0, 50);
    const top = [...all].sort((a, b) => Number(b.percent_change_24h) - Number(a.percent_change_24h)).slice(0, 7);
    return { coins: top.map((c) => ({ item: {
      id: c.nameid, name: c.name, symbol: c.symbol, thumb: icon(c.symbol),
      market_cap_rank: c.rank,
      data: { price: Number(c.price_usd), price_change_percentage_24h: { usd: Number(c.percent_change_24h) } },
    } })) };
  }
  const chart = path.match(/^coins\/([a-z0-9-]+)\/market_chart$/);
  const coin = path.match(/^coins\/([a-z0-9-]+)$/);
  const slug = (chart || coin)[1];
  const found = (await tickers()).find((c) => c.nameid === slug);
  if (!found) throw new Error('coin not found');
  if (chart) {
    const days = Number(params.get('days')) || 7;
    const pair = found.symbol === 'BTC' ? 'XBTUSD' : found.symbol + 'USD';
    const interval = days <= 1 ? 60 : 1440;
    const since = Math.floor(Date.now() / 1000) - days * 86400;
    const d = await get(`https://api.kraken.com/0/public/OHLC?pair=${pair}&interval=${interval}&since=${since}`);
    const rows = Object.values(d.result || {})[0];
    if (!rows || !rows.length) throw new Error('no chart data');
    return { prices: rows.map((r) => [r[0] * 1000, Number(r[4]) * rate]) };
  }
  const price = Number(found.price_usd);
  return {
    id: slug, name: found.name, symbol: found.symbol.toLowerCase(),
    image: { large: icon(found.symbol), small: icon(found.symbol) },
    market_cap_rank: found.rank,
    market_data: {
      current_price: { [currency]: price * rate },
      price_change_percentage_24h: Number(found.percent_change_24h),
      price_change_percentage_7d: Number(found.percent_change_7d),
      market_cap: { [currency]: Number(found.market_cap_usd) * rate },
      total_volume: { [currency]: Number(found.volume24) * rate },
      high_24h: { [currency]: price * rate }, low_24h: { [currency]: price * rate },
      circulating_supply: Number(found.csupply), total_supply: Number(found.tsupply),
      max_supply: Number(found.msupply) || null, ath: { [currency]: price * rate },
    },
  };
}

async function onRequestGet(context) {
  const url = new URL(context.request.url);
  const path = (context.params.path || []).join('/');
  if (!ALLOWED.some((re) => re.test(path))) return Response.json({ error: 'Not allowed' }, { status: 404 });
  const ttl = path === 'coins/markets' || path.endsWith('/market_chart') ? 60 : 300;
  const cache = typeof caches !== 'undefined' ? caches.default : null;
  const cacheKey = new Request(url.toString());
  const hit = cache ? await cache.match(cacheKey) : null;
  if (hit) {
    const res = new Response(hit.body, hit);
    res.headers.set('X-Data-Source', 'cache');
    res.headers.set('Cache-Control', 'no-store');
    return res;
  }
  let body, status = 200, source = 'live';
  try {
    const upstream = `https://api.coingecko.com/api/v3/${path}${url.search}`;
    const res = await fetch(upstream, { headers: { Accept: 'application/json', 'User-Agent': UA } });
    if (!res.ok) throw new Error('coingecko ' + res.status);
    body = await res.text();
  } catch (_) {
    try {
      body = JSON.stringify(await paprika(path, url.searchParams));
      source = 'live-fallback';
    } catch (e) {
      return Response.json({ error: 'Live price sources unavailable', detail: String(e && e.message || e) }, { status: 502 });
    }
  }
  if (cache) context.waitUntil(cache.put(cacheKey, new Response(body, {
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': `public, max-age=${ttl}` },
  })));
  return new Response(body, { status, headers: {
    'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Data-Source': source,
  } });
}

// Vercel serverless adapter for the same live-price proxy.
module.exports = async (req, res) => {
  const url = new URL(req.url, 'https://crypto-tracker.local');
  const path = url.searchParams.get('path') || '';
  url.searchParams.delete('path');
  const request = new Request(`https://crypto-tracker.local/api/v3/${path}?${url.searchParams}`);
  const response = await onRequestGet({ request, params: { path: path.split('/') }, waitUntil: () => {} });
  res.status(response.status);
  response.headers.forEach((v, k) => res.setHeader(k, v));
  res.send(await response.text());
};
