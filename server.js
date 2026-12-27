const http = require('node:http');
const fs = require('node:fs/promises');
const path = require('node:path');

const ROOT = __dirname;
const PORT = Number(process.env.PORT) || 4173;
const HOST = process.env.HOST || (process.env.PORT ? '0.0.0.0' : '127.0.0.1');
const API_ROOT = 'https://api.coingecko.com/api/v3';
const CACHE = new Map();
const IN_FLIGHT = new Map();
const MAX_STALE_MS = 15 * 60 * 1000;
let rateLimitUntil = 0;

const MIME_TYPES = {
    '.css': 'text/css; charset=utf-8',
    '.html': 'text/html; charset=utf-8',
    '.ico': 'image/x-icon',
    '.js': 'text/javascript; charset=utf-8',
    '.json': 'application/json; charset=utf-8',
    '.png': 'image/png',
    '.svg': 'image/svg+xml',
    '.webp': 'image/webp'
};

// Keep fast-changing feeds shorter-lived than global and coin-detail responses.
function cacheDuration(pathname) {
    if (pathname.endsWith('/market_chart')) return 60_000;
    if (pathname === '/api/v3/coins/markets') return 60_000;
    return 5 * 60 * 1000;
}

function writeJson(response, status, data, headers = {}) {
    response.writeHead(status, {
        'Cache-Control': 'no-store',
        'Content-Type': 'application/json; charset=utf-8',
        ...headers
    });
    response.end(JSON.stringify(data));
}

function sendCached(response, entry, source, retryAfter) {
    response.writeHead(200, {
        'Cache-Control': 'no-store',
        'Content-Type': 'application/json; charset=utf-8',
        'X-Data-Source': source,
        'X-Data-Age': String(Math.floor((Date.now() - entry.savedAt) / 1000)),
        ...(retryAfter ? { 'Retry-After': retryAfter } : {})
    });
    response.end(entry.body);
}

function retryDelay(retryAfter) {
    const seconds = Number(retryAfter);
    if (Number.isFinite(seconds) && seconds > 0) return seconds * 1000;
    const retryDate = Date.parse(retryAfter || '');
    return Number.isFinite(retryDate) ? Math.max(1000, retryDate - Date.now()) : 30_000;
}

async function loadApiData(key, upstreamUrl, pathname) {
    const now = Date.now();
    const cached = CACHE.get(key);
    if (cached && now < cached.expiresAt) {
        return { status: 200, entry: cached, source: 'cache' };
    }

    if (now < rateLimitUntil) {
        const retryAfter = String(Math.ceil((rateLimitUntil - now) / 1000));
        if (cached && now - cached.savedAt < MAX_STALE_MS) {
            return { status: 200, entry: cached, source: 'stale', retryAfter };
        }
        return {
            status: 429,
            body: JSON.stringify({ error: 'CoinGecko rate limit reached.' }),
            contentType: 'application/json; charset=utf-8',
            retryAfter
        };
    }

    // Share an in-progress request so multiple tabs do not spend quota on the same endpoint.
    if (IN_FLIGHT.has(key)) return IN_FLIGHT.get(key);

    const request = (async () => {
        try {
            const controller = new AbortController();
            const timeout = setTimeout(() => controller.abort(), 12_000);
            let upstream;
            try {
                upstream = await fetch(upstreamUrl, {
                    headers: { Accept: 'application/json' },
                    signal: controller.signal
                });
            } finally {
                clearTimeout(timeout);
            }

            if (!upstream.ok) {
                const body = await upstream.text();
                const retryAfter = upstream.headers.get('retry-after');
                if (upstream.status === 429) {
                    // Respect CoinGecko's cooldown instead of retrying every dashboard timer tick.
                    rateLimitUntil = Math.max(rateLimitUntil, Date.now() + retryDelay(retryAfter));
                }
                if (cached && now - cached.savedAt < MAX_STALE_MS &&
                    (upstream.status === 429 || upstream.status >= 500)) {
                    return {
                        status: 200,
                        entry: cached,
                        source: 'stale',
                        retryAfter
                    };
                }
                return {
                    status: upstream.status,
                    body,
                    contentType: upstream.headers.get('content-type') || 'application/json',
                    retryAfter
                };
            }

            const body = await upstream.text();
            JSON.parse(body);
            const entry = {
                body,
                savedAt: Date.now(),
                expiresAt: Date.now() + cacheDuration(pathname)
            };
            CACHE.set(key, entry);
            return { status: 200, entry, source: 'live' };
        } catch (error) {
            if (cached && Date.now() - cached.savedAt < MAX_STALE_MS) {
                return { status: 200, entry: cached, source: 'stale' };
            }
            return { status: 502, body: JSON.stringify({ error: 'CoinGecko is temporarily unreachable.' }) };
        }
    })();

    IN_FLIGHT.set(key, request);
    try {
        return await request;
    } finally {
        IN_FLIGHT.delete(key);
    }
}

async function proxyApi(request, response, requestUrl) {
    if (request.method !== 'GET' && request.method !== 'HEAD') {
        writeJson(response, 405, { error: 'Method not allowed.' }, { Allow: 'GET, HEAD' });
        return;
    }

    let pathname;
    try {
        pathname = decodeURIComponent(requestUrl.pathname);
    } catch (_) {
        writeJson(response, 400, { error: 'Invalid API path.' });
        return;
    }

    // Restrict the local proxy to the CoinGecko endpoints this dashboard actually uses.
    const allowedPath = /^\/api\/v3\/(?:global|search\/trending|coins\/markets|coins\/[a-z0-9-]+(?:\/market_chart)?)$/;
    if (!allowedPath.test(pathname) || requestUrl.search.length > 2048) {
        writeJson(response, 404, { error: 'Unsupported API endpoint.' });
        return;
    }

    const upstreamUrl = `${API_ROOT}${pathname.slice('/api/v3'.length)}${requestUrl.search}`;
    const key = `${pathname}${requestUrl.search}`;
    const result = await loadApiData(key, upstreamUrl, pathname);
    if (result.entry) {
        const headers = result.retryAfter ? { 'Retry-After': result.retryAfter } : {};
        if (request.method === 'HEAD') {
            response.writeHead(200, {
                'Cache-Control': 'no-store',
                'Content-Type': 'application/json; charset=utf-8',
                'X-Data-Source': result.source,
                'X-Data-Age': String(Math.floor((Date.now() - result.entry.savedAt) / 1000)),
                ...headers
            });
            response.end();
            return;
        }
        sendCached(response, result.entry, result.source, result.retryAfter);
        return;
    }

    response.writeHead(result.status, {
        'Cache-Control': 'no-store',
        'Content-Type': result.contentType || 'application/json; charset=utf-8',
        ...(result.retryAfter ? { 'Retry-After': result.retryAfter } : {})
    });
    response.end(request.method === 'HEAD' ? undefined : result.body);
}

// Serve the project's own files so the UI and API proxy share one origin.
async function serveStatic(request, response, requestUrl) {
    if (request.method !== 'GET' && request.method !== 'HEAD') {
        response.writeHead(405, { Allow: 'GET, HEAD' });
        response.end();
        return;
    }

    let pathname;
    try {
        pathname = decodeURIComponent(requestUrl.pathname);
    } catch (_) {
        response.writeHead(400);
        response.end('Invalid path.');
        return;
    }

    if (pathname === '/') pathname = '/index.html';
    const filePath = path.resolve(ROOT, `.${pathname}`);
    if (filePath !== ROOT && !filePath.startsWith(`${ROOT}${path.sep}`)) {
        response.writeHead(403);
        response.end('Forbidden.');
        return;
    }

    try {
        const file = await fs.readFile(filePath);
        const contentType = MIME_TYPES[path.extname(filePath).toLowerCase()] || 'application/octet-stream';
        response.writeHead(200, { 'Cache-Control': 'no-cache', 'Content-Type': contentType });
        response.end(request.method === 'HEAD' ? undefined : file);
    } catch (error) {
        if (error.code === 'ENOENT' || error.code === 'EISDIR') {
            response.writeHead(404);
            response.end('Not found.');
            return;
        }
        writeJson(response, 500, { error: 'Unable to read the requested file.' });
    }
}

const server = http.createServer((request, response) => {
    let requestUrl;
    try {
        requestUrl = new URL(request.url, `http://${request.headers.host || 'localhost'}`);
    } catch (_) {
        response.writeHead(400);
        response.end('Invalid URL.');
        return;
    }

    if (requestUrl.pathname === '/api/news') {
        // Live crypto news (Cointelegraph RSS) for local runs.
        const newsHandler = require('./api/news.js');
        const res = {
            setHeader: (name, value) => response.setHeader(name, value),
            status(code) { response.statusCode = code; return this; },
            json(data) { response.setHeader('Content-Type', 'application/json'); response.end(JSON.stringify(data)); }
        };
        newsHandler(request, res);
    } else if (requestUrl.pathname.startsWith('/api/')) {
        proxyApi(request, response, requestUrl);
    } else {
        serveStatic(request, response, requestUrl);
    }
});

server.listen(PORT, HOST, () => {
    console.log(`CryptoTracker is running at http://127.0.0.1:${PORT}`);
});
