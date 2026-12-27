// js/main.js — main application logic (ES module entry point).
import { getMarkets, getTrendingMarkets, getGlobal, getTrending, getMarketChart, getNews } from './api.js';
import { renderGlobal, renderTrending, renderTable, renderWatchlist, renderChart, showDataStatus, showApiNotice, showLoading, hideLoading, showError, hideError, renderNews } from './ui.js';
import { escapeHtml, formatPrice, formatPercent, debounce } from './utils.js';

window.addEventListener('DOMContentLoaded', () => {

    let coins = [];
    let trendingCoins = [];
    let trendingMarketCoins = [];
    const supportedCurrencies = ['usd', 'pkr', 'eur', 'gbp'];
    let currency = (localStorage.getItem('crypto-currency') || 'usd').toLowerCase();
    if (!supportedCurrencies.includes(currency)) currency = 'usd';
    let sortKey = 'market_cap_rank';
    let sortDirection = 'asc';
    let searchQuery = '';
    let chartDays = 1;
    const COINS_PER_PAGE = 10;
    let currentPage = 1;
    let isRefreshing = false;
    let otherFeedsFallback = false;
    let otherFeedsStale = false;

    let watchlist = [];
    try {
        watchlist = JSON.parse(localStorage.getItem('crypto-watchlist')) || [];
    } catch (_) {
        watchlist = [];
    }

    function saveWatchlist() {
        localStorage.setItem('crypto-watchlist', JSON.stringify(watchlist));
    }

    function syncTrendingPrices() {
        // Prefer market endpoint prices in the selected currency over USD-only trending values.
        const marketById = new Map(trendingMarketCoins.map(coin => [coin.id, coin]));
        coins.forEach(coin => marketById.set(coin.id, coin));
        trendingCoins = trendingCoins.map(coin => {
            const marketCoin = marketById.get(coin.id);
            if (!marketCoin) return coin;
            return {
                ...coin,
                current_price: marketCoin.current_price,
                price_change_percentage_24h: marketCoin.price_change_percentage_24h,
                data: {
                    ...coin.data,
                    price: marketCoin.current_price,
                    price_change_percentage_24h: { usd: marketCoin.price_change_percentage_24h }
                }
            };
        });
    }

    function toggleWatchlist(id) {
        if (watchlist.includes(id)) {
            watchlist = watchlist.filter(item => item !== id);
        } else {
            watchlist.push(id);
        }
        saveWatchlist();
        renderMarket();
        renderWatchlist(coins, watchlist, toggleWatchlist);
    }

    // Apply the current name/symbol search, then sort the matching market rows.
    function filteredCoins() {
        const query = searchQuery.trim().toLowerCase();
        let result = coins.filter(coin =>
            !query ||
            coin.name.toLowerCase().includes(query) ||
            coin.symbol.toLowerCase().includes(query)
        );
        result = [...result].sort((a, b) => {
            let left = a[sortKey];
            let right = b[sortKey];
            if (sortKey === 'name') {
                left = String(left).toLowerCase();
                right = String(right).toLowerCase();
                if (left < right) return sortDirection === 'asc' ? -1 : 1;
                if (left > right) return sortDirection === 'asc' ? 1 : -1;
                return 0;
            }
            left = Number(left) || 0;
            right = Number(right) || 0;
            return sortDirection === 'asc' ? left - right : right - left;
        });
        return result;
    }

    // Display only the current ten-coin page and update the arrow controls.
    function renderMarket() {
        const filtered = filteredCoins();
        const totalPages = Math.max(1, Math.ceil(filtered.length / COINS_PER_PAGE));
        if (currentPage > totalPages) currentPage = totalPages;
        const start = (currentPage - 1) * COINS_PER_PAGE;
        renderTable(filtered.slice(start, start + COINS_PER_PAGE), watchlist, toggleWatchlist);

        const indicator = document.getElementById('pageIndicator');
        const previous = document.getElementById('prevPageBtn');
        const next = document.getElementById('nextPageBtn');
        indicator.textContent = `Page ${currentPage} of ${totalPages}`;
        previous.disabled = currentPage <= 1;
        next.disabled = currentPage >= totalPages;
    }

    // Custom Midnight Gold currency dropdown (native select popups ignore theme).
    const currencyBtn = document.getElementById('currencyBtn');
    const currencyMenu = document.getElementById('currencyMenu');
    const currencyLabel = document.getElementById('currencyLabel');
    function syncCurrencyUi() {
        currencyLabel.textContent = currency.toUpperCase();
        currencyMenu.querySelectorAll('[data-currency]').forEach(btn => {
            const active = btn.dataset.currency === currency;
            btn.classList.toggle('active', active);
            btn.setAttribute('aria-selected', String(active));
        });
    }
    function closeCurrencyMenu() {
        currencyMenu.hidden = true;
        currencyBtn.setAttribute('aria-expanded', 'false');
    }
    syncCurrencyUi();
    currencyBtn.addEventListener('click', (event) => {
        event.stopPropagation();
        const open = currencyMenu.hidden;
        currencyMenu.hidden = !open;
        currencyBtn.setAttribute('aria-expanded', String(open));
    });
    currencyMenu.addEventListener('click', (event) => {
        const btn = event.target.closest('[data-currency]');
        if (!btn) return;
        closeCurrencyMenu();
        if (btn.dataset.currency === currency) return;
        currency = btn.dataset.currency;
        localStorage.setItem('crypto-currency', currency);
        syncCurrencyUi();
        currentPage = 1;
        refresh(true);
    });
    document.addEventListener('click', (event) => {
        if (!event.target.closest('#currencyPicker')) closeCurrencyMenu();
    });
    document.addEventListener('keydown', (event) => {
        if (event.key === 'Escape') closeCurrencyMenu();
    });

    // Refresh the chart data and return its source status to the main refresh flow.
    async function loadChart(days = chartDays) {
        chartDays = days;
        const result = await getMarketChart(days, currency);
        renderChart(result.data, days);
        return result;
    }

    // Load dashboard feeds together; timer refreshes update prices without refetching every feed.
    async function refresh(force = false, pricesOnly = false) {
        if (isRefreshing) return;
        isRefreshing = true;
        const refreshButton = document.getElementById('refreshBtn');
        if (!pricesOnly) {
            refreshButton.disabled = true;
            refreshButton.textContent = '↻ Updating...';
            document.getElementById('apiNotice').hidden = true;
            hideError();
            showLoading(coins.length ? 'Refreshing live crypto prices...' : 'Loading live crypto prices...');
        }

        try {
            const marketResult = await getMarkets(force, currency);
            if (pricesOnly) {
                if (marketResult.isFallback && coins.length) {
                    showApiNotice(['Price refresh failed. Showing the most recent available coin prices.']);
                    return;
                }

                coins = marketResult.data;
                syncTrendingPrices();
                renderTrending(trendingCoins, otherFeedsFallback);
                renderMarket();
                renderWatchlist(coins, watchlist, toggleWatchlist);
                const isStale = marketResult.isStale || otherFeedsStale;
                showDataStatus(otherFeedsFallback, new Date(), isStale);
                showApiNotice(otherFeedsFallback
                    ? ['Coin prices updated. Some other market feeds are still using fallback data.']
                    : isStale
                        ? ['CoinGecko is rate-limited; recently cached live data is being shown.']
                        : []);
                return;
            }

            const [globalResult, trendingResult, chartResult] = await Promise.all([
                getGlobal(force, currency),
                getTrending(force),
                loadChart(chartDays)
            ]);
            const chartFallback = chartResult.isFallback;

            const listedIds = new Set(marketResult.data.map(coin => coin.id));
            const missingTrendingIds = trendingResult.data
                .slice(0, 8)
                .map(coin => coin.id)
                .filter(id => !listedIds.has(id));
            const trendingMarketsResult = await getTrendingMarkets(missingTrendingIds, currency, force);

            coins = marketResult.data;
            trendingCoins = trendingResult.data;
            trendingMarketCoins = trendingMarketsResult.data;
            syncTrendingPrices();
            renderGlobal(globalResult.data, currency);
            renderTrending(trendingCoins, trendingResult.isFallback || trendingMarketsResult.isFallback);
            renderMarket();
            renderWatchlist(coins, watchlist, toggleWatchlist);

            const isFallback = marketResult.isFallback || globalResult.isFallback ||
                trendingResult.isFallback || trendingMarketsResult.isFallback || chartFallback;
            const isStale = marketResult.isStale || globalResult.isStale || trendingResult.isStale ||
                trendingMarketsResult.isStale || chartResult.isStale;
            otherFeedsFallback = globalResult.isFallback || trendingResult.isFallback ||
                trendingMarketsResult.isFallback || chartFallback;
            otherFeedsStale = globalResult.isStale || trendingResult.isStale ||
                trendingMarketsResult.isStale || chartResult.isStale;
            showDataStatus(isFallback, new Date(), isStale);

            const notices = [];
            if (isFallback) {
                const errors = [
                    marketResult.error,
                    globalResult.error,
                    trendingResult.error,
                    trendingMarketsResult.error
                ].filter(Boolean);
                notices.push('Some live market feeds are temporarily unavailable. Fallback data is labeled.');
                if (errors.some(error => error.status === 429)) {
                    notices.push('CoinGecko rate limit reached; cached or fallback data is being used.');
                }
                if (chartFallback) notices.push('Bitcoin chart is using fallback sample points.');
            } else if (isStale) {
                notices.push('CoinGecko is rate-limited; recently cached live data is being shown.');
            }
            showApiNotice(notices);
            hideError();
        } catch (error) {
            // Dedicated error state with Retry; existing data stays on screen.
            showError(error?.message || 'Failed to load cryptocurrency data. Please try again.');
        } finally {
            hideLoading();
            isRefreshing = false;
            if (!pricesOnly) {
                refreshButton.disabled = false;
                refreshButton.textContent = '↻ Refresh';
            }
        }
    }

    const searchInput = document.getElementById('coinSearch');
    const clearSearchBtn = document.getElementById('clearSearch');
    // Dynamic, case-insensitive search by coin name or symbol.
    searchInput.addEventListener('input', debounce(event => {
        searchQuery = event.target.value;
        clearSearchBtn.hidden = !event.target.value;
        currentPage = 1;
        renderMarket();
    }));
    // Clear: empty the input, restore the full market list, reset filters/pagination.
    clearSearchBtn.addEventListener('click', () => {
        searchInput.value = '';
        searchQuery = '';
        sortKey = 'market_cap_rank';
        sortDirection = 'asc';
        currentPage = 1;
        clearSearchBtn.hidden = true;
        renderMarket();
        searchInput.focus();
    });
    // Load live news once; failure shows a friendly note, never breaks the page.
    (async () => {
        try {
            const newsResult = await getNews();
            renderNews(newsResult.data);
        } catch (_) {
            renderNews([]);
        }
    })();

    // Retry button in the error state re-runs the full data load.
    document.getElementById('retryBtn').addEventListener('click', () => refresh(true));

    const searchToggle = document.getElementById('searchToggle');
    if (searchToggle) {
        searchToggle.addEventListener('click', () => {
            document.getElementById('coinSearch').scrollIntoView({ behavior: 'smooth', block: 'center' });
            document.getElementById('coinSearch').focus();
        });
    }

    // Header nav: selected (active) mark follows the clicked / visible section.
    const navLinks = [...document.querySelectorAll('.nav-links a')];
    function setActiveNav(hash) {
        navLinks.forEach(link => link.classList.toggle('active', link.getAttribute('href') === hash));
    }
    navLinks.forEach(link => link.addEventListener('click', () => setActiveNav(link.getAttribute('href'))));
    // Scrollspy: mark = last section whose top passed the middle of the screen.
    const spySections = ['trending', 'markets', 'watchlist', 'news']
        .map(id => document.getElementById(id)).filter(Boolean);
    function updateActiveOnScroll() {
        const middle = window.innerHeight * 0.45;
        let current = 'trending';
        spySections.forEach(section => {
            if (section.getBoundingClientRect().top <= middle) current = section.id;
        });
        // Page bottom always means the last section (News/footer area -> Watchlist above it).
        if (window.innerHeight + window.scrollY >= document.body.scrollHeight - 4) current = 'news';
        setActiveNav('#' + current);
    }
    window.addEventListener('scroll', updateActiveOnScroll, { passive: true });
    updateActiveOnScroll();

    document.getElementById('menuToggle').addEventListener('click', event => {
        event.currentTarget.setAttribute('aria-expanded', 'true');
        openMainMenu();
    });

    document.querySelectorAll('.mobile-nav a').forEach(link => {
        link.addEventListener('click', () => {
            document.getElementById('mobileNav').classList.remove('open');
            document.getElementById('menuToggle').setAttribute('aria-expanded', 'false');
        });
    });

    document.querySelectorAll('.time-btn').forEach(button => {
        button.addEventListener('click', async () => {
            document.querySelectorAll('.time-btn').forEach(item => item.classList.remove('active'));
            button.classList.add('active');
            button.disabled = true;
            await loadChart(Number(button.dataset.days));
            button.disabled = false;
        });
    });

    document.querySelectorAll('.sort-btn').forEach(button => {
        button.addEventListener('click', () => {
            const key = button.dataset.sort;
            if (sortKey === key) {
                sortDirection = sortDirection === 'asc' ? 'desc' : 'asc';
            } else {
                sortKey = key;
                sortDirection = key === 'name' ? 'asc' : 'desc';
            }
            document.querySelectorAll('.sort-btn').forEach(item => item.classList.remove('active'));
            button.classList.add('active');
            currentPage = 1;
            renderMarket();
        });
    });

    document.getElementById('prevPageBtn').addEventListener('click', () => {
        if (currentPage > 1) {
            currentPage -= 1;
            renderMarket();
            document.getElementById('markets').scrollIntoView({ behavior: 'smooth', block: 'start' });
        }
    });

    document.getElementById('nextPageBtn').addEventListener('click', () => {
        const totalPages = Math.max(1, Math.ceil(filteredCoins().length / COINS_PER_PAGE));
        if (currentPage < totalPages) {
            currentPage += 1;
            renderMarket();
            document.getElementById('markets').scrollIntoView({ behavior: 'smooth', block: 'start' });
        }
    });

    document.getElementById('refreshBtn').addEventListener('click', () => refresh(true));

    const AUTO_REFRESH_MS = 15 * 1000;
    let autoRefreshTimer;

    function startAutoRefresh() {
        window.clearInterval(autoRefreshTimer);
        // Poll only market prices; the server cache prevents repeated upstream API calls.
        autoRefreshTimer = window.setInterval(() => {
            if (!document.hidden) refresh(true, true);
        }, AUTO_REFRESH_MS);
    }

    document.addEventListener('visibilitychange', () => {
        if (document.hidden) {
            window.clearInterval(autoRefreshTimer);
        } else {
            refresh(false);
            startAutoRefresh();
        }
    });

    startAutoRefresh();

    const menuModal = document.getElementById('menuModal');
    const menuModalTitle = document.getElementById('menuModalTitle');
    const menuModalContent = document.getElementById('menuModalContent');

    // Fill the mobile menu dialog with the selected trending, watchlist, or news view.
    function openMenuCard(type) {
        if (type === 'trending') {
            menuModalTitle.textContent = 'Trending Coins';
            const data = trendingCoins.length
                ? trendingCoins.slice(0, 8)
                : coins.slice(0, 8);
            menuModalContent.innerHTML = data.length
                ? `<div class="menu-card-list">${data.map((coin, index) => {
                    const name = coin.name || coin.id;
                    const symbol = (coin.symbol || '').toUpperCase();
                    const image = coin.thumb || coin.image || '';
                    const price = coin.current_price;
                    const change = coin.data?.price_change_percentage_24h?.usd
                        ?? coin.price_change_percentage_24h
                        ?? 0;
                    const changeClass = Number(change) >= 0 ? 'positive' : 'negative';
                    return `<a class="menu-card-row" href="coin.html?id=${encodeURIComponent(coin.id)}">
                        <span class="menu-card-rank">${index + 1}</span>
                        ${image ? `<img src="${escapeHtml(image)}" alt="${escapeHtml(name)}">` : ''}
                        <span class="menu-card-name"><strong>${escapeHtml(name)}</strong><small>${escapeHtml(symbol)}</small></span>
                        <span class="menu-card-value"><strong>${formatPrice(price)}</strong><small class="${changeClass}">${formatPercent(change)}</small></span>
                    </a>`;
                }).join('')}</div>`
                : '<p class="stat-note">Trending coins are still loading.</p>';
        } else if (type === 'watchlist') {
            menuModalTitle.textContent = 'Your Watchlist';
            const watched = coins.filter(coin => watchlist.includes(coin.id));
            menuModalContent.innerHTML = watched.length
                ? `<div class="menu-card-list">${watched.map(coin => {
                    const change = Number(coin.price_change_percentage_24h);
                    return `<a class="menu-card-row" href="coin.html?id=${encodeURIComponent(coin.id)}">
                        <img src="${escapeHtml(coin.image)}" alt="${escapeHtml(coin.name)}">
                        <span class="menu-card-name"><strong>${escapeHtml(coin.name)}</strong><small>${escapeHtml(coin.symbol.toUpperCase())}</small></span>
                        <span class="menu-card-value"><strong>${formatPrice(coin.current_price)}</strong><small class="${change >= 0 ? 'positive' : 'negative'}">${formatPercent(change)}</small></span>
                    </a>`;
                }).join('')}</div>`
                : '<p class="stat-note">Your watchlist is empty. Add coins using the star icon in the market table.</p>';
        } else if (type === 'news') {
            menuModalTitle.textContent = 'Market News';
            menuModalContent.innerHTML = `
                <div class="menu-news-card">
                    <span class="eyebrow">MARKET UPDATE</span>
                    <h3>Track live cryptocurrency trends</h3>
                    <p>Use the dashboard to monitor market capitalization, trading volume, coin prices, watchlists and Bitcoin market performance.</p>
                    <a class="menu-news-link" href="#markets">Explore markets →</a>
                </div>`;
        }

        menuModal.hidden = false;
        document.body.classList.add('modal-open');
        menuModal.querySelector('.menu-modal-close').focus();
    }

    // Close the dialog and restore the menu button's accessibility state.
    function closeMenuCard() {
        menuModal.hidden = true;
        document.body.classList.remove('modal-open');
        const menuToggle = document.getElementById('menuToggle');
        if (menuToggle) menuToggle.setAttribute('aria-expanded', 'false');
    }

    // Show the top-level links when the mobile navigation button is pressed.
    function openMainMenu() {
        menuModalTitle.textContent = 'Menu';
        menuModalContent.innerHTML = `
            <nav class="menu-main-list">
                <a class="menu-main-item active" href="index.html#trending"><span>Trending</span></a>
                <a class="menu-main-item" href="index.html#markets"><span>Markets</span></a>
                <a class="menu-main-item" href="index.html#watchlist"><span>Watchlist</span></a>
                <a class="menu-main-item" href="index.html#news"><span>News</span></a>
            </nav>
            <a class="menu-cta" href="index.html#markets">Live Markets <span>→</span></a>`;
        menuModal.hidden = false;
        document.body.classList.add('modal-open');
        menuModal.querySelector('.menu-modal-close').focus();

        menuModalContent.querySelectorAll('[data-popup-menu]').forEach(button => {
            button.addEventListener('click', () => openMenuCard(button.dataset.popupMenu));
        });

        menuModalContent.querySelectorAll('a').forEach(link => {
            link.addEventListener('click', closeMenuCard);
        });
    }

    document.querySelectorAll('[data-menu-card]').forEach(link => {
        link.addEventListener('click', event => {
            event.preventDefault();
            openMenuCard(link.dataset.menuCard);
            document.getElementById('mobileNav').classList.remove('open');
            document.getElementById('menuToggle').setAttribute('aria-expanded', 'false');
        });
    });

    document.querySelectorAll('[data-close-modal]').forEach(button => {
        button.addEventListener('click', closeMenuCard);
    });

    document.addEventListener('keydown', event => {
        if (event.key === 'Escape' && !menuModal.hidden) closeMenuCard();
    });

    ['loginBtn', 'signupBtn'].forEach(id => {
        const button = document.getElementById(id);
        if (button) {
            button.addEventListener('click', () => {
                showApiNotice(['Account services are not included in this market-tracking demo.']);
                window.setTimeout(() => showApiNotice([]), 3500);
            });
        }
    });

    document.addEventListener('error', event => {
        if (event.target instanceof HTMLImageElement) {
            event.target.style.display = 'none';
        }
    }, true);

    refresh(false);
});