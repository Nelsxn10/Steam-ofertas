// Función serverless de Vercel: ofertas de Steam por páginas (se pueden recorrer todas).
const decode = (s) => s.replace(/<[^>]+>/g, "").replace(/&amp;/g, "&").replace(/&#39;|&apos;/g, "'").replace(/&quot;/g, '"').replace(/&nbsp;/g, " ").trim();
const SORTS = { popular: "", reviews: "&sort_by=Reviews_DESC", price: "&sort_by=Price_ASC" };

async function fromSearch(cc, start, sort) {
  const url = `https://store.steampowered.com/search/results/?query&start=${start}&count=50&specials=1&category1=998${SORTS[sort] ?? ""}&infinite=1&cc=${cc}&l=spanish`;
  const r = await fetch(url, { headers: { "Accept-Language": "es", "User-Agent": "Mozilla/5.0" } });
  if (!r.ok) throw new Error("Steam respondió " + r.status);
  const { results_html = "", total_count = 0 } = await r.json();
  const items = [];
  for (const m of results_html.matchAll(/<a [^>]*data-ds-appid="(\d+)[^"]*"[^>]*>([\s\S]*?)<\/a>/g)) {
    const [, id, b] = m;
    const discount = +(b.match(/data-discount="(\d+)"/) || [])[1] || 0;
    const name = (b.match(/<span class="title">([\s\S]*?)<\/span>/) || [])[1];
    if (!discount || !name) continue;
    items.push({
      id: +id, name: decode(name), discount,
      rating: +((b.match(/search_review_summary[^>]*data-tooltip-html="[^"]*?(\d{1,3})%/) || [])[1]) || null,
      reviews: +(((b.match(/search_review_summary[^>]*data-tooltip-html="[^"]*?%[^"0-9]*([\d.,]+)/) || [])[1] || "").replace(/\D/g, "")) || 0,
      final: +(b.match(/data-price-final="(\d+)"/) || [])[1] || 0,
      finalText: decode((b.match(/discount_final_price[^>]*>([\s\S]*?)<\/div>/) || [])[1] || ""),
      originalText: decode((b.match(/discount_original_price[^>]*>([\s\S]*?)<\/div>/) || [])[1] || ""),
      image: `https://cdn.cloudflare.steamstatic.com/steam/apps/${id}/header.jpg`,
      url: `https://store.steampowered.com/app/${id}`,
    });
  }
  return { items, total: total_count };
}

async function fromFeatured(cc) {
  const r = await fetch(`https://store.steampowered.com/api/featuredcategories?cc=${cc}&l=spanish`);
  if (!r.ok) throw new Error("Steam respondió " + r.status);
  const json = await r.json();
  const items = (json.specials?.items || []).filter((g) => g.discounted).map((g) => ({
    id: g.id, name: g.name, discount: g.discount_percent, rating: null,
    final: g.final_price, original: g.original_price, currency: g.currency,
    image: g.large_capsule_image || g.small_capsule_image,
    url: `https://store.steampowered.com/app/${g.id}`,
  }));
  return { items, total: items.length };
}

module.exports = async (req, res) => {
  const cc = String(req.query.cc || "es").toLowerCase().replace(/[^a-z]/g, "").slice(0, 2);
  const start = Math.max(0, parseInt(req.query.start, 10) || 0);
  const sort = SORTS[req.query.sort] !== undefined ? req.query.sort : "popular";
  try {
    let page = { items: [], total: 0 };
    try { page = await fromSearch(cc, start, sort); } catch {}
    if (start === 0 && page.items.length < 10) page = await fromFeatured(cc); // plan B
    res.setHeader("Cache-Control", "s-maxage=60, stale-while-revalidate=120");
    res.status(200).json({ updatedAt: Date.now(), start, ...page });
  } catch (e) {
    res.status(502).json({ error: e.message });
  }
};
