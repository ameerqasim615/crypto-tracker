window.addEventListener('DOMContentLoaded', () => {
    const api = window.CryptoApi;
    const utils = window.CryptoUtils;
    const params = new URLSearchParams(window.location.search);
    const coinId = params.get('id') || 'bitcoin';
    let currency = utils.getCurrency();
    let chartDays = 7;
    let chart;
    let coinData;

    let watchlist = [];
    try {
        watchlist = JSON.parse(localStorage.getItem('crypto-watchlist')) || [];
    } catch (_) {
        watchlist = [];
    }

    // Reflect whether this coin is already stored in the user's watchlist.
    function updateWatchButton() {
        const button = document.getElementById('detailWatchBtn');
        const watched = watchlist.includes(coinId);
        button.textContent = watched ? '★ Watching' : '☆ Add to Watchlist';
        button.classList.toggle('active', watched);
    }

    // Fill the detail header and stats, keeping fallback/cached data clearly identified.
    function renderCoin(coin, isFallback, isStale) {
        const market = coin.market_data || {};
        const currentPrice = market.current_price?.[currency];
        const change = market.price_change_percentage_24h;
        const changeClass = Number(change) >= 0 ? 'positive' : 'negative';
        const image = coin.image?.large || coin.image?.small || '';

        document.title = `${coin.name} Price | CryptoTracker`;
        document.getElementById('coinHeader').innerHTML = `
            <div class="detail-identity">
                ${image ? `<img src="${utils.escapeHtml(image)}" alt="${utils.escapeHtml(coin.name)}">` : ''}
                <div>
                    <span class="detail-symbol">${utils.escapeHtml((coin.symbol || '').toUpperCase())}</span>
                    <h1>${utils.escapeHtml(coin.name)}</h1>
                </div>
            </div>
            <div class="detail-price-block">
                <span class="detail-price">${utils.formatPrice(currentPrice)}</span>
                <span class="${changeClass}">${utils.formatPercent(change)}</span>
            </div>
            ${isFallback
                ? '<span class="fallback-label">Fallback data</span>'
                : isStale ? '<span class="fallback-label">Cached live data</span>' : ''}`;

        document.getElementById('coinStats').innerHTML = `
            <div class="detail-stat"><span>Market Rank</span><strong>#${coin.market_cap_rank || '--'}</strong></div>
            <div class="detail-stat"><span>Market Cap</span><strong>${utils.formatCompact(market.market_cap?.[currency], currency)}</strong></div>
            <div class="detail-stat"><span>24h Volume</span><strong>${utils.formatCompact(market.total_volume?.[currency], currency)}</strong></div>
            <div class="detail-stat"><span>24h High</span><strong>${utils.formatPrice(market.high_24h?.[currency], currency)}</strong></div>
            <div class="detail-stat"><span>24h Low</span><strong>${utils.formatPrice(market.low_24h?.[currency], currency)}</strong></div>
            <div class="detail-stat"><span>Circulating Supply</span><strong>${market.circulating_supply ? `${new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 }).format(market.circulating_supply)} ${coin.symbol.toUpperCase()}` : '--'}</strong></div>
            <div class="detail-stat"><span>All-Time High</span><strong>${utils.formatPrice(market.ath?.[currency], currency)}</strong></div>`;

        let description = '';
        if (coin.description?.en) {
            description = coin.description.en.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
        } else {
            description = `${coin.name} is a cryptocurrency tracked through the CryptoTracker market dashboard. Live values and chart data are provided by CoinGecko when available.`;
        }
        const compactDescription = description.length > 220
            ? `${description.slice(0, 220).replace(/\s+\S*$/, '')}...`
            : description;
        document.getElementById('coinDescription').textContent = compactDescription;
    }

    // Draw the selected coin's history and replace any chart from the previous range.
    function renderChart(prices) {
        if (typeof Chart === 'undefined') return;
        const context = document.getElementById('coinChart').getContext('2d');
        const gradient = context.createLinearGradient(0, 0, 0, 300);
        gradient.addColorStop(0, 'rgba(105, 160, 255, 0.34)');
        gradient.addColorStop(1, 'rgba(72, 120, 210, 0)');
        const labels = prices.map(([timestamp]) => new Date(timestamp).toLocaleString([], {
            month: 'short',
            day: 'numeric',
            hour: '2-digit',
            minute: '2-digit'
        }));

        if (chart) chart.destroy();
        chart = new Chart(context, {
            type: 'line',
            data: {
                labels,
                datasets: [{
                    label: coinData?.name || 'Coin',
                    data: prices.map(([, value]) => value),
                    borderColor: '#85b1ff',
                    backgroundColor: gradient,
                    fill: true,
                    pointRadius: 0,
                    borderWidth: 2,
                    tension: 0.35
                }]
            },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                interaction: { intersect: false, mode: 'index' },
                plugins: {
                    legend: { display: false },
                    tooltip: { callbacks: { label: item => utils.formatPrice(item.parsed.y) } }
                },
                scales: {
                    x: { ticks: { color: '#848e9c', maxTicksLimit: 7 }, grid: { display: false } },
                    y: { ticks: { color: '#848e9c', callback: value => utils.formatCompact(value) }, grid: { color: '#2b3139' } }
                }
            }
        });
    }

    // Fetch the requested chart range and update its live/cached/fallback subtitle.
    async function loadChart(days = chartDays) {
        chartDays = days;
        document.querySelectorAll('.time-btn').forEach(button => {
            button.disabled = true;
        });
        const result = await api.getCoinChart(coinId, days, currency);
        renderChart(result.data);
        document.getElementById('chartSubtitle').textContent =
            result.isFallback
                ? 'Fallback chart data'
                : result.isStale ? 'Cached live price history' : 'Live CoinGecko price history';
        document.querySelectorAll('.time-btn').forEach(button => {
            button.disabled = false;
        });
        return result;
    }

    document.getElementById('detailWatchBtn').addEventListener('click', () => {
        watchlist = watchlist.includes(coinId)
            ? watchlist.filter(id => id !== coinId)
            : [...watchlist, coinId];
        localStorage.setItem('crypto-watchlist', JSON.stringify(watchlist));
        updateWatchButton();
    });

    document.querySelectorAll('.time-btn').forEach(button => {
        button.addEventListener('click', () => {
            document.querySelectorAll('.time-btn').forEach(item => item.classList.remove('active'));
            button.classList.add('active');
            loadChart(Number(button.dataset.days));
        });
    });

    // Persist the selected denomination and reload the detail values in that currency.
    const currencySelect = document.getElementById('currencySelect');
    currencySelect.value = currency;
    currencySelect.addEventListener('change', () => {
        currency = currencySelect.value;
        localStorage.setItem('crypto-currency', currency);
        init();
    });

    // Load this coin's data first, then its chart, and report any fallback clearly.
    async function init() {
        updateWatchButton();
        const coinResult = await api.getCoin(coinId, currency);
        if (!coinResult.data) {
            document.getElementById('coinHeader').innerHTML =
                '<div class="loading">Coin details could not be loaded. Please return to the market.</div>';
            document.getElementById('apiNotice').hidden = false;
            document.getElementById('apiNotice').textContent =
                'Coin data is currently unavailable. The market API may be rate-limited.';
            return;
        }
        coinData = coinResult.data;
        renderCoin(coinResult.data, coinResult.isFallback, coinResult.isStale);
        const chartResult = await loadChart(chartDays);
        const notice = document.getElementById('apiNotice');
        const notices = [];
        if (coinResult.isFallback) {
            notices.push('Live coin details are unavailable. Clearly labeled fallback data is shown.');
        } else if (coinResult.isStale) {
            notices.push('CoinGecko is rate-limited; recently cached live coin details are being shown.');
        }
        if (chartResult.isFallback) {
            notices.push('Chart data is using a clearly labeled fallback sample.');
        } else if (chartResult.isStale) {
            notices.push('Chart is using recently cached live price history.');
        }
        notice.hidden = notices.length === 0;
        notice.textContent = notices.join(' ');
    }

    init();
});
