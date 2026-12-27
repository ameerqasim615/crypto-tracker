// js/utils.js — reusable utility functions (ES module, named exports).

// Keep the selected currency consistent between the dashboard and coin pages.
export function getCurrency() {
    return (localStorage.getItem('crypto-currency') || 'usd').toLowerCase();
}

// Format individual prices with extra precision for low-priced coins.
export function formatPrice(value, currency = getCurrency()) {
    const number = Number(value);
    if (!Number.isFinite(number)) return '--';
    const formatted = new Intl.NumberFormat('en-US', {
        style: 'currency',
        currency: currency.toUpperCase(),
        minimumFractionDigits: Math.abs(number) < 1 ? 4 : 2,
        maximumFractionDigits: Math.abs(number) < 1 ? 6 : 2
    }).format(number);
    return currency.toLowerCase() === 'pkr' ? formatted.replace(/^PKR\s*/, 'Rs ') : formatted;
}

// Shorten large market values, such as market cap and trading volume.
export function formatCompact(value, currency = getCurrency()) {
    const number = Number(value);
    if (!Number.isFinite(number)) return '--';
    const formatted = new Intl.NumberFormat('en-US', {
        style: 'currency',
        currency: currency.toUpperCase(),
        notation: 'compact',
        maximumFractionDigits: 2
    }).format(number);
    return currency.toLowerCase() === 'pkr' ? formatted.replace(/^PKR\s*/, 'Rs ') : formatted;
}

// Add a plus sign to positive changes and keep percentage precision consistent.
export function formatPercent(value) {
    const number = Number(value);
    if (!Number.isFinite(number)) return '--';
    return `${number >= 0 ? '+' : ''}${number.toFixed(2)}%`;
}

// Escape API-provided text before placing it inside generated HTML.
export function escapeHtml(value) {
    return String(value)
        .replaceAll('&', '&amp;')
        .replaceAll('<', '&lt;')
        .replaceAll('>', '&gt;')
        .replaceAll('"', '&quot;')
        .replaceAll("'", '&#039;');
}

// Delay rapid input events so search filtering runs after typing pauses.
export function debounce(callback, delay = 250) {
    let timer;
    return (...args) => {
        window.clearTimeout(timer);
        timer = window.setTimeout(() => callback(...args), delay);
    };
}

// Broken coin icon -> gold letter badge (some coins have no icon anywhere).
document.addEventListener('error', (event) => {
    const img = event.target;
    if (!img || img.tagName !== 'IMG' || img.dataset.iconFallback) return;
    img.dataset.iconFallback = '1';
    const badge = document.createElement('span');
    badge.className = 'coin-icon-fallback';
    badge.textContent = (img.alt || '?').trim().charAt(0).toUpperCase() || '?';
    img.replaceWith(badge);
}, true);
