'use strict';

/**
 * Resolve publication dates for Medienpräsenz (TVPress) URLs.
 * DataMatcher TVPressDTO has no date — scrape article:published_time / JSON-LD.
 */

const dateCache = new Map(); // url -> { ms, iso, fetchedAt }
const DATE_CACHE_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const FETCH_TIMEOUT_MS = 7000;
const CONCURRENCY = 8;
const USER_AGENT =
  'Mozilla/5.0 (compatible; EvoEdgeDeltaTrace/1.0; +https://edge.evolantis.com)';

function parseDateCandidate(raw) {
  const s = String(raw == null ? '' : raw).trim().replace(/\s+/g, ' ');
  if (!s || s.length < 8) return null;
  // Reject pure digit IDs mistaken for dates
  if (/^\d{8,}$/.test(s)) return null;
  const t = Date.parse(s);
  if (!Number.isFinite(t)) return null;
  // Sanity: 1990 … tomorrow
  const min = Date.UTC(1990, 0, 1);
  const max = Date.now() + 2 * 24 * 60 * 60 * 1000;
  if (t < min || t > max) return null;
  return { ms: t, iso: new Date(t).toISOString() };
}

function extractDateFromHtml(html) {
  const text = String(html || '');
  const patterns = [
    /<meta[^>]+(?:property|name)=["']article:published_time["'][^>]+content=["']([^"']+)["']/i,
    /<meta[^>]+content=["']([^"']+)["'][^>]+(?:property|name)=["']article:published_time["']/i,
    /<meta[^>]+(?:property|name)=["']og:published_time["'][^>]+content=["']([^"']+)["']/i,
    /<meta[^>]+content=["']([^"']+)["'][^>]+(?:property|name)=["']og:published_time["']/i,
    /"datePublished"\s*:\s*"([^"]+)"/i,
    /"date_published"\s*:\s*"([^"]+)"/i,
    /"date_published"\s*:\s*\{\s*"date"\s*:\s*"([^"]+)"/i,
    /<time[^>]+datetime=["']([^"']+)["']/i,
    /<meta[^>]+(?:property|name)=["'](?:pubdate|publish-date|date)["'][^>]+content=["']([^"']+)["']/i,
    /<meta[^>]+content=["']([^"']+)["'][^>]+(?:property|name)=["'](?:pubdate|publish-date|date)["']/i,
  ];
  for (const re of patterns) {
    const m = text.match(re);
    if (!m) continue;
    const parsed = parseDateCandidate(m[1]);
    if (parsed) return parsed;
  }
  return null;
}

async function fetchMediaDate(url) {
  const key = String(url || '').trim();
  if (!key) return null;
  const cached = dateCache.get(key);
  if (cached && Date.now() - cached.fetchedAt < DATE_CACHE_TTL_MS) {
    return cached.ms ? { ms: cached.ms, iso: cached.iso } : null;
  }
  try {
    const res = await fetch(key, {
      method: 'GET',
      redirect: 'follow',
      headers: {
        'User-Agent': USER_AGENT,
        Accept: 'text/html,application/xhtml+xml;q=0.9,*/*;q=0.8',
        'Accept-Language': 'de-AT,de;q=0.9,en;q=0.5',
      },
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    });
    if (!res.ok) {
      dateCache.set(key, { ms: 0, iso: '', fetchedAt: Date.now() });
      return null;
    }
    const html = await res.text();
    const parsed = extractDateFromHtml(html);
    if (!parsed) {
      dateCache.set(key, { ms: 0, iso: '', fetchedAt: Date.now() });
      return null;
    }
    dateCache.set(key, { ms: parsed.ms, iso: parsed.iso, fetchedAt: Date.now() });
    return parsed;
  } catch {
    dateCache.set(key, { ms: 0, iso: '', fetchedAt: Date.now() });
    return null;
  }
}

async function mapPool(items, limit, worker) {
  const results = new Array(items.length);
  let next = 0;
  async function run() {
    while (next < items.length) {
      const i = next++;
      results[i] = await worker(items[i], i);
    }
  }
  const n = Math.max(1, Math.min(limit, items.length || 1));
  await Promise.all(Array.from({ length: n }, () => run()));
  return results;
}

/**
 * Resolve dates for a list of media URLs. Returns Map<url, { ms, iso }>.
 * @param {string[]} urls
 */
async function resolveMediaDates(urls) {
  const unique = [...new Set((urls || []).map((u) => String(u || '').trim()).filter(Boolean))];
  const out = new Map();
  await mapPool(unique, CONCURRENCY, async (url) => {
    const parsed = await fetchMediaDate(url);
    if (parsed) out.set(url, parsed);
  });
  return out;
}

module.exports = {
  extractDateFromHtml,
  resolveMediaDates,
  fetchMediaDate,
};
