// js/api.js — API requests and data fetching (ES module, named exports).
// Uses fetch() with async/await, response.ok checks and try-catch fallback handling.

const API_ROOT = '/api/v3';
const CACHE_MS = 5 * 60 * 1000;
const STALE_CACHE_MS = 30 * 1000;
const memoryCache = new Map();
// These approximate rates are used only when clearly labeled fallback data is displayed.
const fallbackRates = { usd: 1, pkr: 280, eur: 0.92, gbp: 0.79 };

function rateFor(currency) {
    return fallbackRates[currency] || 1;
}

function convertFallbackCoin(coin, currency) {
    const rate = rateFor(currency);
    return {
        ...coin,
        current_price: coin.current_price * rate,
        market_cap: coin.market_cap * rate,
        total_volume: coin.total_volume * rate
    };
}

// Small demo sample used only when live market requests fail.
const fallbackCoins = [
    { id:'bitcoin', symbol:'btc', name:'Bitcoin', image:'https://assets.coingecko.com/coins/images/1/large/bitcoin.png', current_price:64230.18, price_change_percentage_24h:2.18, market_cap:1266000000000, total_volume:28400000000, market_cap_rank:1 },
    { id:'ethereum', symbol:'eth', name:'Ethereum', image:'https://assets.coingecko.com/coins/images/279/large/ethereum.png', current_price:3481.42, price_change_percentage_24h:-1.27, market_cap:418200000000, total_volume:17800000000, market_cap_rank:2 },
    { id:'tether', symbol:'usdt', name:'Tether', image:'https://assets.coingecko.com/coins/images/325/large/Tether.png', current_price:1, price_change_percentage_24h:0.01, market_cap:112300000000, total_volume:52900000000, market_cap_rank:3 },
    { id:'ripple', symbol:'xrp', name:'XRP', image:'https://assets.coingecko.com/coins/images/44/large/xrp-symbol-white-128.png', current_price:0.5312, price_change_percentage_24h:1.85, market_cap:29400000000, total_volume:1220000000, market_cap_rank:5 },
    { id:'solana', symbol:'sol', name:'Solana', image:'https://assets.coingecko.com/coins/images/4128/large/solana.png', current_price:148.73, price_change_percentage_24h:4.42, market_cap:68200000000, total_volume:3100000000, market_cap_rank:4 },
    { id:'binancecoin', symbol:'bnb', name:'BNB', image:'https://assets.coingecko.com/coins/images/825/large/bnb-icon2_2x.png', current_price:592.61, price_change_percentage_24h:-0.64, market_cap:91500000000, total_volume:1800000000, market_cap_rank:6 }
];

const fallbackGlobal = {
    total_market_cap: { usd: 2450000000000 },
    total_volume: { usd: 85200000000 },
    market_cap_percentage: { btc: 52.8 },
    active_cryptocurrencies: 13842
};

async function request(path, force = false) {
    // Reuse recent browser data unless the user explicitly requests a refresh.
    if (!force) {
        if (memoryCache.has(path)) {
            const cached = memoryCache.get(path);
            const maxAge = cached.stale ? STALE_CACHE_MS : CACHE_MS;
            if (Date.now() - cached.time < maxAge) {
                return { data: cached.data, cached: true, stale: Boolean(cached.stale) };
            }
        }
        try {
            const stored = JSON.parse(localStorage.getItem(`crypto-cache:${path}`));
            const maxAge = stored?.stale ? STALE_CACHE_MS : CACHE_MS;
            if (stored && Date.now() - stored.time < maxAge) {
                memoryCache.set(path, stored);
                return { data: stored.data, cached: true, stale: Boolean(stored.stale) };
            }
        } catch (_) {}
    }

    const controller = new AbortController();
    const timeout = window.setTimeout(() => controller.abort(), 12000);
    try {
        let response;
        try {
            response = await fetch(API_ROOT + path, { signal: controller.signal });
        } catch (networkError) {
            if (networkError.name === 'AbortError') throw new Error('Request timed out. Please check your connection and try again.');
            throw new Error('Network error. Please check your internet connection.');
        }
        if (!response.ok) {
            const error = new Error(response.status === 429 ? 'CoinGecko rate limit reached' : `CoinGecko returned ${response.status}`);
            error.status = response.status;
            error.retryAfter = response.headers.get('retry-after');
            throw error;
        }
        let data;
        try {
            data = await response.json();
        } catch (_) {
            throw new Error('The server returned invalid data. Please try again.');
        }
        // The local proxy marks old live responses so the UI can distinguish them from fresh data.
        const stale = response.headers.get('x-data-source') === 'stale';
        const cacheEntry = { data, time: Date.now(), stale };
        memoryCache.set(path, cacheEntry);
        try {
            localStorage.setItem(`crypto-cache:${path}`, JSON.stringify(cacheEntry));
        } catch (_) {}
        return { data, cached: response.headers.get('x-data-source') === 'cache', stale };
    } finally {
        window.clearTimeout(timeout);
    }
}

// Fetch ranked market rows and use clearly labeled fallback values on errors.
export async function getMarkets(force = false, currency = 'usd') {
    try {
        const result = await request(`/coins/markets?vs_currency=${encodeURIComponent(currency)}&order=market_cap_desc&per_page=100&page=1&sparkline=false&price_change_percentage=24h`, force);
        return { data: result.data, isFallback: false, isStale: result.stale, cached: result.cached };
    } catch (error) {
        return { data: fallbackCoins.map(coin => convertFallbackCoin(coin, currency)), isFallback: true, error };
    }
}

// Fetch quotes for trending coins missing from the ranked market response.
export async function getTrendingMarkets(ids, currency = 'usd', force = false) {
    const coinIds = [...new Set(ids.filter(Boolean))];
    if (!coinIds.length) return { data: [], isFallback: false };

    try {
        // Trending search prices are USD-only; fetch missing coins in the selected currency.
        const result = await request(
            `/coins/markets?vs_currency=${encodeURIComponent(currency)}&ids=${encodeURIComponent(coinIds.join(','))}&order=market_cap_desc&per_page=${coinIds.length}&sparkline=false&price_change_percentage=24h`,
            force
        );
        return { data: result.data, isFallback: false, isStale: result.stale, cached: result.cached };
    } catch (error) {
        const requestedIds = new Set(coinIds);
        return {
            data: fallbackCoins
                .filter(coin => requestedIds.has(coin.id))
                .map(coin => convertFallbackCoin(coin, currency)),
            isFallback: true,
            error
        };
    }
}

// Load global totals; the endpoint includes values for multiple currencies.
export async function getGlobal(force = false, currency = 'usd') {
    try {
        const result = await request('/global', force);
        const data = result.data.data;
        // Fill the selected currency from USD if the feed omitted it.
        for (const field of ['total_market_cap', 'total_volume']) {
            if (data[field] && data[field][currency] == null && data[field].usd != null) {
                data[field][currency] = data[field].usd * rateFor(currency);
            }
        }
        return { data, isFallback: false, isStale: result.stale, cached: result.cached };
    } catch (error) {
        const rate = rateFor(currency);
        return {
            data: {
                ...fallbackGlobal,
                total_market_cap: { [currency]: fallbackGlobal.total_market_cap.usd * rate },
                total_volume: { [currency]: fallbackGlobal.total_volume.usd * rate }
            },
            isFallback: true,
            error
        };
    }
}

// Read CoinGecko's trending list; prices are normalized separately by currency.
export async function getTrending(force = false) {
    try {
        const result = await request('/search/trending', force);
        return { data: result.data.coins.map(item => item.item), isFallback: false, isStale: result.stale, cached: result.cached };
    } catch (error) {
        return { data: fallbackCoins.slice(0, 4).map(coin => ({
            id: coin.id, name: coin.name, symbol: coin.symbol,
            thumb: coin.image, data: { price: coin.current_price, price_change_percentage_24h: { usd: coin.price_change_percentage_24h } }
        })), isFallback: true, error };
    }
}

// Load Bitcoin history for the selected chart range and currency.
export async function getMarketChart(days = 1, currency = 'usd') {
    const path = `/coins/bitcoin/market_chart?vs_currency=${encodeURIComponent(currency)}&days=${days}`;
    try {
        const result = await request(path);
        return { data: result.data.prices, isFallback: false, isStale: result.stale };
    } catch (error) {
        const count = days === 1 ? 24 : days === 7 ? 28 : days === 30 ? 30 : 52;
        const now = Date.now();
        const step = days === 1 ? 3600000 : days === 7 ? 21600000 : days === 30 ? 86400000 : 604800000;
        let price = 64230 * rateFor(currency);
        const prices = Array.from({ length: count }, (_, index) => {
            price += (Math.random() - 0.48) * price * 0.012;
            return [now - (count - index) * step, price];
        });
        return { data: prices, isFallback: true, error };
    }
}

// Fetch one coin's details, or build a clearly labeled sample for supported coins.
export async function getCoin(id, currency = 'usd') {
    try {
        const result = await request(`/coins/${encodeURIComponent(id)}?localization=false&tickers=false&market_data=true&community_data=false&developer_data=false&sparkline=false`);
        const market = result.data.market_data || {};
        // Fallback coin data is USD-only; convert so PKR/EUR/GBP detail pages work.
        for (const field of ['current_price', 'market_cap', 'total_volume', 'high_24h', 'low_24h', 'ath']) {
            if (market[field] && market[field][currency] == null && market[field].usd != null) {
                market[field][currency] = market[field].usd * rateFor(currency);
            }
        }
        return { data: result.data, isFallback: false, isStale: result.stale };
    } catch (error) {
        const fallback = fallbackCoins.find(coin => coin.id === id);
        if (fallback) {
            return {
                data: {
                    id: fallback.id,
                    name: fallback.name,
                    symbol: fallback.symbol,
                    image: { large: fallback.image },
                    market_data: {
                        current_price: { [currency]: fallback.current_price * rateFor(currency) },
                        price_change_percentage_24h: fallback.price_change_percentage_24h,
                        market_cap: { [currency]: fallback.market_cap * rateFor(currency) },
                        total_volume: { [currency]: fallback.total_volume * rateFor(currency) },
                        high_24h: { [currency]: fallback.current_price * rateFor(currency) },
                        low_24h: { [currency]: fallback.current_price * rateFor(currency) },
                        circulating_supply: null,
                        ath: { [currency]: fallback.current_price * rateFor(currency) }
                    },
                    market_cap_rank: fallback.market_cap_rank
                },
                isFallback: true,
                error
            };
        }
        return { data: null, isFallback: true, error };
    }
}

// Load history for the selected coin and use a sample only if the request fails.
export async function getCoinChart(id, days = 7, currency = 'usd') {
    const path = `/coins/${encodeURIComponent(id)}/market_chart?vs_currency=${encodeURIComponent(currency)}&days=${days}`;
    try {
        const result = await request(path);
        return { data: result.data.prices, isFallback: false, isStale: result.stale };
    } catch (error) {
        const count = days === 1 ? 24 : days === 7 ? 28 : days === 30 ? 30 : 52;
        const now = Date.now();
        const step = days === 1 ? 3600000 : days === 7 ? 21600000 : days === 30 ? 86400000 : 604800000;
        let price = (fallbackCoins.find(coin => coin.id === id)?.current_price || 100) * rateFor(currency);
        const prices = Array.from({ length: count }, (_, index) => {
            price += (Math.random() - 0.48) * price * 0.012;
            return [now - (count - index) * step, price];
        });
        return { data: prices, isFallback: true, error };
    }
}

// Live crypto news via the same-origin /api/news endpoint (RSS proxy).
export async function getNews() {
    try {
        const response = await fetch('/api/news');
        if (!response.ok) throw new Error('News request failed');
        const data = await response.json();
        return { data: data.news || [], isFallback: false };
    } catch (error) {
        return { data: [], isFallback: true, error };
    }
}
