window.CryptoUI = (() => {
    let chart;
    const utils = window.CryptoUtils;

    // Fill the market summary cards with values for the active currency.
    function renderGlobal(global, currency = utils.getCurrency()) {
        document.getElementById('marketCap').textContent = utils.formatCompact(global.total_market_cap?.[currency], currency);
        document.getElementById('volume').textContent = utils.formatCompact(global.total_volume?.[currency], currency);
        document.getElementById('btcDominance').textContent = `${Number(global.market_cap_percentage.btc).toFixed(1)}%`;
        document.getElementById('coinCount').textContent = Number(global.active_cryptocurrencies).toLocaleString('en-US');
    }

    // Build the trending cards and make each one open its coin detail page.
    function renderTrending(trending, isFallback) {
        const container = document.getElementById('trendingCoins');
        if (!trending.length) {
            container.innerHTML = '<p class="stat-note">No trending coins available.</p>';
            return;
        }
        // A missing quote stays "--" instead of displaying the trending endpoint's USD-only value.
        container.innerHTML = trending.slice(0, 8).map(coin => {
            const image = coin.thumb || coin.image || '';
            const price = coin.current_price;
            const change = coin.data?.price_change_percentage_24h?.usd
                ?? coin.price_change_percentage_24h
                ?? 0;
            const changeClass = Number(change) >= 0 ? 'positive' : 'negative';
            return `
                <article class="trend-card clickable-card" data-coin="${utils.escapeHtml(coin.id)}" role="link" tabindex="0" aria-label="Open ${utils.escapeHtml(coin.name)} details">
                    <div class="coin-heading">
                        ${image ? `<img src="${utils.escapeHtml(image)}" alt="${utils.escapeHtml(coin.name)}">` : ''}
                        <div><h3>${utils.escapeHtml(coin.name)}</h3><span>${utils.escapeHtml((coin.symbol || '').toUpperCase())}</span></div>
                    </div>
                    <div class="trend-price">${utils.formatPrice(price)}</div>
                    <span class="${changeClass}">${utils.formatPercent(change)}</span>
                    ${isFallback ? '<small class="fallback-label">Fallback</small>' : ''}
                </article>`;
        }).join('');

        container.querySelectorAll('[data-coin]').forEach(card => {
            const openCoin = () => {
                window.location.href = `coin.html?id=${encodeURIComponent(card.dataset.coin)}`;
            };
            card.addEventListener('click', openCoin);
            card.addEventListener('keydown', event => {
                if (event.key === 'Enter' || event.key === ' ') {
                    event.preventDefault();
                    openCoin();
                }
            });
        });
    }

    // Render the current market page and connect its row and watchlist actions.
    function renderTable(coins, watchlist, onToggle) {
        const table = document.getElementById('coinTable');
        if (!coins.length) {
            table.innerHTML = '<tr><td colspan="7" class="loading">No cryptocurrencies match your search.</td></tr>';
            return;
        }
        table.innerHTML = coins.map(coin => {
            const change = Number(coin.price_change_percentage_24h);
            const changeClass = change >= 0 ? 'positive' : 'negative';
            const watched = watchlist.includes(coin.id);
            return `
                <tr class="clickable-row" data-row-coin="${utils.escapeHtml(coin.id)}">
                    <td>${coin.market_cap_rank || '--'}</td>
                    <td><div class="coin-info">
                        <img src="${utils.escapeHtml(coin.image)}" alt="${utils.escapeHtml(coin.name)}" loading="lazy">
                        <a class="coin-name coin-link" href="coin.html?id=${encodeURIComponent(coin.id)}">${utils.escapeHtml(coin.name)}</a>
                        <span class="coin-symbol">${utils.escapeHtml(coin.symbol.toUpperCase())}</span>
                    </div></td>
                    <td>${utils.formatPrice(coin.current_price)}</td>
                    <td><span class="${changeClass}">${utils.formatPercent(change)}</span></td>
                    <td>${utils.formatCompact(coin.market_cap)}</td>
                    <td>${utils.formatCompact(coin.total_volume)}</td>
                    <td><button type="button" class="watch-btn ${watched ? 'active' : ''}" data-watch="${utils.escapeHtml(coin.id)}" aria-label="${watched ? 'Remove' : 'Add'} ${utils.escapeHtml(coin.name)} ${watched ? 'from' : 'to'} watchlist" title="${watched ? 'Remove from' : 'Add to'} watchlist">${watched ? '★' : '☆'}</button></td>
                </tr>`;
        }).join('');

        table.querySelectorAll('[data-watch]').forEach(button => {
            button.addEventListener('click', () => onToggle(button.dataset.watch));
        });

        table.querySelectorAll('[data-row-coin]').forEach(row => {
            row.addEventListener('click', event => {
                if (event.target.closest('[data-watch], a')) return;
                window.location.href = `coin.html?id=${encodeURIComponent(row.dataset.rowCoin)}`;
            });
            row.style.cursor = 'pointer';
        });
    }

    // Show only saved coin IDs, or a helpful empty state when none are saved.
    function renderWatchlist(coins, watchlist, onRemove) {
        const container = document.getElementById('watchlistCoins');
        const watched = coins.filter(coin => watchlist.includes(coin.id));
        if (!watched.length) {
            container.innerHTML = '<p class="stat-note">Add coins using the star icon in the market table.</p>';
            return;
        }
        container.innerHTML = watched.map(coin => {
            const change = Number(coin.price_change_percentage_24h);
            return `
                <article class="watch-item">
                    <div class="coin-info">
                        <img src="${utils.escapeHtml(coin.image)}" alt="${utils.escapeHtml(coin.name)}">
                        <div><a class="coin-name coin-link" href="coin.html?id=${encodeURIComponent(coin.id)}">${utils.escapeHtml(coin.name)}</a><div class="${change >= 0 ? 'positive' : 'negative'}">${utils.formatPercent(change)}</div></div>
                    </div>
                    <button type="button" class="watch-remove" data-remove="${utils.escapeHtml(coin.id)}" aria-label="Remove ${utils.escapeHtml(coin.name)}">Remove</button>
                </article>`;
        }).join('');

        container.querySelectorAll('[data-remove]').forEach(button => {
            button.addEventListener('click', () => onRemove(button.dataset.remove));
        });
    }

    // Replace the previous chart with formatted labels and prices for this range.
    function renderChart(prices, days) {
        if (typeof Chart === 'undefined') return;
        const canvas = document.getElementById('marketChart');
        const context = canvas.getContext('2d');
        const gradient = context.createLinearGradient(0, 0, 0, 300);
        gradient.addColorStop(0, 'rgba(105, 160, 255, 0.34)');
        gradient.addColorStop(0.55, 'rgba(72, 120, 210, 0.10)');
        gradient.addColorStop(1, 'rgba(72, 120, 210, 0)');
        const labels = prices.map(([timestamp]) => {
            const date = new Date(timestamp);
            return days === 1
                ? date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
                : date.toLocaleDateString([], { month: 'short', day: 'numeric' });
        });
        const values = prices.map(([, value]) => value);

        if (chart) chart.destroy();
        chart = new Chart(context, {
            type: 'line',
            data: {
                labels,
                datasets: [{
                    label: `Bitcoin (${utils.getCurrency().toUpperCase()})`,
                    data: values,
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

    // Keep the data source label and last-updated time in sync with the rendered data.
    function showDataStatus(isFallback, updated = new Date(), isStale = false) {
        const status = document.getElementById('dataStatus');
        if (status) {
            status.textContent = isFallback
                ? 'Fallback Data'
                : isStale ? 'Cached Live Data' : 'Live Market Data';
        }
        const marketStatus = document.querySelector('.market-status');
        if (marketStatus) {
            marketStatus.classList.toggle('fallback-status', isFallback);
            marketStatus.classList.toggle('cached-status', !isFallback && isStale);
        }
        const lastUpdated = document.getElementById('lastUpdated');
        if (lastUpdated) lastUpdated.textContent = `Last updated ${updated.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`;
    }

    // Hide the notice when there are no warnings; otherwise join and display them.
    function showApiNotice(messages) {
        const notice = document.getElementById('apiNotice');
        notice.hidden = messages.length === 0;
        notice.textContent = messages.join(' ');
    }

    return { renderGlobal, renderTrending, renderTable, renderWatchlist, renderChart, showDataStatus, showApiNotice };
})();