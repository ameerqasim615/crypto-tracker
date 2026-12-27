// Vercel serverless: live crypto news from Cointelegraph RSS (free, no API key).
function pick(block, tag) {
  const match = block.match(new RegExp(`<${tag}[^>]*>([\\s\\S]*?)</${tag}>`));
  if (!match) return '';
  return match[1].replace(/<!\[CDATA\[|\]\]>/g, '').replace(/<[^>]+>/g, '').trim();
}

module.exports = async (req, res) => {
  try {
    const response = await fetch('https://cointelegraph.com/rss', {
      headers: { 'User-Agent': 'CryptoTracker/1.0 (educational project)' }
    });
    if (!response.ok) throw new Error(`News feed responded ${response.status}`);
    const xml = await response.text();
    const items = [...xml.matchAll(/<item>([\s\S]*?)<\/item>/g)].slice(0, 6).map(([, block]) => {
      const image = (block.match(/<media:content[^>]*url="([^"]+)"/) || [])[1] || '';
      return {
        title: pick(block, 'title'),
        link: pick(block, 'link'),
        description: pick(block, 'description').slice(0, 160),
        publishedAt: pick(block, 'pubDate'),
        source: 'Cointelegraph',
        image
      };
    }).filter(item => item.title && item.link);
    if (!items.length) throw new Error('No news items in feed');
    res.setHeader('Cache-Control', 's-maxage=900, stale-while-revalidate=1800');
    res.status(200).json({ news: items });
  } catch (error) {
    res.status(502).json({ error: 'News feed unavailable', detail: String(error.message || error) });
  }
};
