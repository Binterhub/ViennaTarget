'use strict';

const path = require('path');
const express = require('express');
const rateLimit = require('express-rate-limit');
const { config, hasApiCredentials } = require('./src/config');
const { MemoryCache } = require('./src/cache');
const { DataMatcherClient } = require('./src/datamatcher');
const { getMockPayload } = require('./src/fixtures');
const { findProjectsByOrcid, normalizeOrcid } = require('./src/fwf');
const {
  RANGE_DEFS,
  orcidCorpusDoctors,
  focusCorpusDoctors,
  doctorEvoid,
  collectPublicationItems,
  collectMediaItems,
  applyMediaDates,
  filterByRange,
  paginate,
} = require('./src/newsFeed');
const { resolveMediaDates } = require('./src/mediaDate');
const {
  isAuthenticated,
  createSessionCookie,
  clearSessionCookie,
  verifyPassword,
  requireAuth,
} = require('./src/auth');

const app = express();
const client = new DataMatcherClient();
const cache = new MemoryCache(config.cacheTtlMs);

/** Keep in sync with public/* HTML ?v= cache-bust tokens. */
const ASSET_VERSION = 'oak-6';
const NEWS_ASSET_VERSION = 'news-23';

let refreshPromise = null;

function setNoStore(res) {
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private');
  res.setHeader('Pragma', 'no-cache');
  res.setHeader('Expires', '0');
}

app.disable('x-powered-by');
// Required behind cloudflared/ngrok so express-rate-limit accepts X-Forwarded-For
app.set('trust proxy', 1);
app.use(express.json({ limit: '32kb' }));

const apiLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 60,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    success: false,
    error: 'Zu viele Anfragen. Bitte kurz warten und erneut versuchen.',
  },
});

/** FWF presence filter resolves many ORCIDs; keep above the shared API budget. */
const fffLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 400,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    success: false,
    error: 'Zu viele FWF-Abfragen. Bitte kurz warten und erneut versuchen.',
  },
});

/** ORCID → FWF projects (short TTL) so filter sweeps do not re-hit Open API. */
const fffCache = new Map();
const FFF_CACHE_TTL_MS = 30 * 60 * 1000;
/** Empty hits can be transient upstream noise — do not lock them in for the full TTL. */
const FFF_EMPTY_CACHE_TTL_MS = 45 * 1000;

function getCachedFff(orcid) {
  const entry = fffCache.get(orcid);
  if (!entry) return null;
  if (Date.now() >= entry.expiresAt) {
    fffCache.delete(orcid);
    return null;
  }
  return entry.value;
}

function setCachedFff(orcid, value) {
  const empty = !(value && Array.isArray(value.projects) && value.projects.length);
  const ttl = empty ? FFF_EMPTY_CACHE_TTL_MS : FFF_CACHE_TTL_MS;
  fffCache.set(orcid, { value, expiresAt: Date.now() + ttl });
}

const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 10,
  standardHeaders: true,
  legacyHeaders: false,
  // Count every attempt (success or fail) so stuffing still burns budget.
  skipSuccessfulRequests: false,
  message: {
    success: false,
    error: 'Zu viele Anmeldeversuche. Bitte später erneut versuchen.',
  },
});

app.get('/health', (_req, res) => {
  // Public liveness only — no config/cache details.
  res.json({
    status: 'ok',
    service: 'neotarget',
    timestamp: new Date().toISOString(),
  });
});

app.get('/api/meta', requireAuth, (_req, res) => {
  const meta = cache.meta();
  res.json({
    service: 'neotarget',
    focus: config.focusAdditionalSpecialization,
    country: config.country,
    configured: hasApiCredentials(),
    loginConfigured: Boolean(config.appPassword),
    authenticated: true,
    cache: meta,
  });
});

app.get('/api/session', (req, res) => {
  res.json({
    success: true,
    authenticated: isAuthenticated(req),
  });
});

app.post('/api/login', loginLimiter, (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  if (!config.appPassword) {
    return res.status(503).json({
      success: false,
      error: 'Login ist nicht konfiguriert (APP_PASSWORD fehlt).',
    });
  }

  // Never log req.body / password. Compare only server-side against env.
  const password = req.body && typeof req.body.password === 'string' ? req.body.password : '';
  if (!verifyPassword(password)) {
    return res.status(401).json({
      success: false,
      error: 'Passwort ist ungültig.',
    });
  }

  res.setHeader('Set-Cookie', createSessionCookie(req));
  // Response must not echo the password or any credential material.
  return res.json({ success: true });
});

app.post('/api/logout', (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Set-Cookie', clearSessionCookie(req));
  res.json({ success: true });
});

/**
 * Always fetch Fokus HCPs live from DataMatcherAPI.
 * No TTL/memory cache hit and no stale-cache fallback on error.
 * Concurrent requests still share one in-flight promise (not a stored cache).
 */
async function loadDoctors(_opts = {}) {
  if (!hasApiCredentials()) {
    if (config.useMockData) {
      const payload = getMockPayload();
      return { ...payload, fromCache: false, stale: false };
    }
    const error = new Error(
      'DataMatcherAPI ist nicht konfiguriert. Bitte DATAMATCHER_API_URL und DATAMATCHER_API_KEY setzen.'
    );
    error.code = 'NOT_CONFIGURED';
    error.status = 503;
    throw error;
  }

  if (refreshPromise) {
    const data = await refreshPromise;
    return { ...data, fromCache: false, stale: false };
  }

  refreshPromise = (async () => client.fetchAllFocusDoctors())();

  try {
    const data = await refreshPromise;
    // Do not retain doctor payloads in MemoryCache — every /api/doctors is live.
    cache.clear();
    return { ...data, fromCache: false, stale: false };
  } finally {
    refreshPromise = null;
  }
}

/**
 * FFF / FWF Forschungsradar lookup by ORCID (server proxy — token never reaches the browser).
 * GET /api/fff?orcid=0000-0001-5387-6602
 */
app.get('/api/fff', fffLimiter, requireAuth, async (req, res) => {
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private');
  const orcid = normalizeOrcid(req.query && req.query.orcid);
  if (!orcid) {
    return res.status(400).json({
      success: false,
      orcid: null,
      projects: [],
      total: 0,
      error: 'ORCID fehlt oder ist ungültig.',
    });
  }
  // Person detail opens with force=1 so a poisoned empty filter-sweep entry cannot hide grants.
  const forceRaw = String((req.query && (req.query.force || req.query.refresh)) || '')
    .trim()
    .toLowerCase();
  const force = forceRaw === '1' || forceRaw === 'true';
  if (force) fffCache.delete(orcid);
  const cached = force ? null : getCachedFff(orcid);
  if (cached) {
    return res.json({
      success: true,
      orcid: cached.orcid,
      projects: cached.projects,
      total: cached.total,
      error: null,
      cached: true,
    });
  }
  try {
    const data = await findProjectsByOrcid(orcid);
    setCachedFff(orcid, data);
    return res.json({
      success: true,
      orcid: data.orcid,
      projects: data.projects,
      total: data.total,
      error: null,
    });
  } catch (err) {
    const status =
      err.code === 'NOT_CONFIGURED' ? 503 : err.code === 'BAD_ORCID' ? 400 : err.status || 502;
    return res.status(status).json({
      success: false,
      orcid,
      projects: [],
      total: 0,
      error: err.message || 'FFF-Abfrage fehlgeschlagen.',
    });
  }
});

app.get('/api/doctors', apiLimiter, requireAuth, async (_req, res) => {
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private');
  res.setHeader('Pragma', 'no-cache');
  try {
    const data = await loadDoctors();
    // Upstream filter-variant skips stay in server logs only — do not banner users.
    if (data.upstreamNotes && data.upstreamNotes.length) {
      console.warn(
        `DataMatcher filter variants skipped (${data.upstreamNotes.length}):`,
        data.upstreamNotes.slice(0, 3).join(' | ')
      );
    }
    res.json({
      success: true,
      doctors: data.doctors,
      total: data.total,
      fetchedAt: data.fetchedAt,
      fields: data.fields,
      focus: data.focus || config.focusAdditionalSpecialization,
      country: data.country || config.country,
      fromCache: false,
      stale: false,
      warning: null,
      error: null,
    });
  } catch (err) {
    const status = err.status || (err.code === 'NOT_CONFIGURED' ? 503 : 502);
    res.status(status).json({
      success: false,
      doctors: [],
      total: 0,
      fetchedAt: null,
      fields: { postalCode: false, gender: false, postalKey: null, genderKey: null },
      focus: config.focusAdditionalSpecialization,
      country: config.country,
      fromCache: false,
      stale: false,
      warning: null,
      error: err.message || 'Daten konnten nicht geladen werden.',
    });
  }
});

/**
 * News caches are split on purpose:
 * - Publications stay ORCID-scoped (~224 related) so the page paints fast.
 * - Medienpräsenz loads all Fokus HCPs (no ORCID gate) on its own path.
 * Coupling them made cold /api/news/* wait ~80s and empty both panels.
 */
let newsPubsCache = null;
let newsPubsInflight = null;
let newsMediaCache = null;
let newsMediaInflight = null;
const NEWS_FEED_TTL_MS = 20 * 60 * 1000;
/** fetchRelatedForEvoids caps ~500 IDs; page through for full Fokus media coverage. */
const NEWS_RELATED_BATCH = 500;

async function fetchRelatedBatched(evoids) {
  const ids = [...new Set((evoids || []).map((id) => String(id || '').trim()).filter(Boolean))];
  if (!ids.length) return [];
  const batches = [];
  for (let i = 0; i < ids.length; i += NEWS_RELATED_BATCH) {
    batches.push(ids.slice(i, i + NEWS_RELATED_BATCH));
  }
  const byId = new Map();
  // Parallelize 500-ID pages (each page already chunks internally).
  const CONCURRENCY = 2;
  let cursor = 0;
  async function runNext() {
    const idx = cursor;
    cursor += 1;
    if (idx >= batches.length) return;
    const related = await client.fetchRelatedForEvoids(batches[idx]);
    for (const row of related.doctors || []) {
      const key = String(row && row.evoid != null ? row.evoid : '').trim();
      if (key) byId.set(key, row);
    }
    await runNext();
  }
  await Promise.all(
    Array.from({ length: Math.min(CONCURRENCY, batches.length) }, () => runNext())
  );
  return Array.from(byId.values());
}

async function loadNewsPublicationCorpus() {
  if (newsPubsCache && Date.now() < newsPubsCache.expiresAt) {
    return newsPubsCache;
  }
  if (newsPubsInflight) return newsPubsInflight;

  newsPubsInflight = (async () => {
    const data = await loadDoctors();
    const orcidCorpus = orcidCorpusDoctors(data.doctors || []);
    const evoids = orcidCorpus.map((d) => doctorEvoid(d)).filter(Boolean);
    const related = evoids.length
      ? await client.fetchRelatedForEvoids(evoids)
      : { doctors: [] };
    const relatedRows = related.doctors || [];
    const items = collectPublicationItems(orcidCorpus, relatedRows);
    const payload = {
      items,
      corpusSize: orcidCorpus.length,
      relatedRows: relatedRows.length,
      fetchedAt: new Date().toISOString(),
      expiresAt: Date.now() + NEWS_FEED_TTL_MS,
    };
    newsPubsCache = payload;
    return payload;
  })();

  try {
    return await newsPubsInflight;
  } finally {
    newsPubsInflight = null;
  }
}

/** Waiters that accept the first usable media payload (ORCID partial is OK). */
let newsMediaPartialWaiters = [];

function publishNewsMediaCache(payload) {
  newsMediaCache = payload;
  const waiters = newsMediaPartialWaiters;
  newsMediaPartialWaiters = [];
  for (const resolve of waiters) resolve(payload);
}

async function loadNewsMediaCorpus() {
  if (newsMediaCache && Date.now() < newsMediaCache.expiresAt) {
    return newsMediaCache;
  }

  if (!newsMediaInflight) {
    newsMediaInflight = (async () => {
      const data = await loadDoctors();
      const focusCorpus = focusCorpusDoctors(data.doctors || []);
      const orcidCorpus = orcidCorpusDoctors(data.doctors || []);
      const orcidIds = new Set(orcidCorpus.map((d) => doctorEvoid(d)).filter(Boolean));
      const orcidEvoids = [...orcidIds];

      // Fast path: ORCID-related media so the panel is not blank for ~80s.
      const orcidRelated = orcidEvoids.length
        ? await client.fetchRelatedForEvoids(orcidEvoids)
        : { doctors: [] };
      const orcidRows = orcidRelated.doctors || [];
      let draft = collectMediaItems(focusCorpus, orcidRows);
      let dateByUrl = await resolveMediaDates(draft.map((m) => m.url));
      let mediaItems = applyMediaDates(draft, dateByUrl);
      publishNewsMediaCache({
        mediaItems,
        corpusSize: focusCorpus.length,
        relatedRows: orcidRows.length,
        mediaResolved: mediaItems.length,
        mediaCandidates: draft.length,
        partial: true,
        fetchedAt: new Date().toISOString(),
        expiresAt: Date.now() + NEWS_FEED_TTL_MS,
      });

      // Expand: remaining Fokus HCPs without ORCID.
      const rest = focusCorpus
        .map((d) => doctorEvoid(d))
        .filter((id) => id && !orcidIds.has(id));
      const moreRows = await fetchRelatedBatched(rest);
      const allRows = [...orcidRows, ...moreRows];
      draft = collectMediaItems(focusCorpus, allRows);
      dateByUrl = await resolveMediaDates(draft.map((m) => m.url));
      mediaItems = applyMediaDates(draft, dateByUrl);
      const full = {
        mediaItems,
        corpusSize: focusCorpus.length,
        relatedRows: allRows.length,
        mediaResolved: mediaItems.length,
        mediaCandidates: draft.length,
        partial: false,
        fetchedAt: new Date().toISOString(),
        expiresAt: Date.now() + NEWS_FEED_TTL_MS,
      };
      publishNewsMediaCache(full);
      return full;
    })().finally(() => {
      newsMediaInflight = null;
    });
  }

  if (newsMediaCache && Date.now() < newsMediaCache.expiresAt) {
    return newsMediaCache;
  }

  return new Promise((resolve, reject) => {
    newsMediaPartialWaiters.push(resolve);
    newsMediaInflight.then(resolve, (err) => {
      newsMediaPartialWaiters = newsMediaPartialWaiters.filter((w) => w !== resolve);
      reject(err);
    });
  });
}

function newsFeedJson(res, corpus, rangeKey, page, pageSize, listKey) {
  const source = Array.isArray(corpus[listKey]) ? corpus[listKey] : [];
  const { bounds, items: filtered } = filterByRange(source, rangeKey);
  const pageData = paginate(filtered, page, pageSize);
  return res.json({
    success: true,
    range: bounds.key,
    rangeLabel: bounds.label,
    from: bounds.start.toISOString(),
    to: bounds.end.toISOString(),
    corpusSize: corpus.corpusSize,
    relatedRows: corpus.relatedRows,
    fetchedAt: corpus.fetchedAt,
    cached: Date.now() < (corpus.expiresAt || 0),
    total: pageData.total,
    page: pageData.page,
    pageSize: pageData.pageSize,
    pages: pageData.pages,
    items: pageData.items,
    error: null,
  });
}

/**
 * News · Delta Trace Publikationen for the selected register window.
 * GET /api/news/publications?range=1w&page=1&pageSize=25
 * PubMed path stays scoped to Fokus HCPs with ORCID.
 */
app.get('/api/news/publications', apiLimiter, requireAuth, async (req, res) => {
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private');
  const rangeKey = String((req.query && req.query.range) || '1w').trim();
  if (!RANGE_DEFS[rangeKey]) {
    return res.status(400).json({
      success: false,
      items: [],
      total: 0,
      error: 'Ungültiges Zeitintervall.',
    });
  }
  const page = Number(req.query && req.query.page) || 1;
  const pageSize = Number(req.query && req.query.pageSize) || 25;
  try {
    const corpus = await loadNewsPublicationCorpus();
    // Warm full-Fokus media corpus in the background (do not block PubMed).
    loadNewsMediaCorpus().catch(() => {});
    return newsFeedJson(res, corpus, rangeKey, page, pageSize, 'items');
  } catch (err) {
    const status = err.status || 502;
    return res.status(status).json({
      success: false,
      items: [],
      total: 0,
      error: err.message || 'News-Publikationen konnten nicht geladen werden.',
    });
  }
});

/**
 * News · Delta Trace Medienpräsenz for the selected register window.
 * GET /api/news/media?range=1w&page=1&pageSize=25
 * All Fokus HCPs (ORCID not required); media date resolved from article pages.
 * Separate cache from publications so a long Fokus related pull cannot blank PubMed.
 */
app.get('/api/news/media', apiLimiter, requireAuth, async (req, res) => {
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private');
  const rangeKey = String((req.query && req.query.range) || '1w').trim();
  if (!RANGE_DEFS[rangeKey]) {
    return res.status(400).json({
      success: false,
      items: [],
      total: 0,
      error: 'Ungültiges Zeitintervall.',
    });
  }
  const page = Number(req.query && req.query.page) || 1;
  const pageSize = Number(req.query && req.query.pageSize) || 25;
  try {
    const corpus = await loadNewsMediaCorpus();
    return newsFeedJson(res, corpus, rangeKey, page, pageSize, 'mediaItems');
  } catch (err) {
    const status = err.status || 502;
    return res.status(status).json({
      success: false,
      items: [],
      total: 0,
      error: err.message || 'News-Medienpräsenz konnte nicht geladen werden.',
    });
  }
});

/**
 * Related-data enrichment for the current UI page only.
 * POST /api/doctors/related  { "evoids": ["1989381", ...] }
 * Proxies DataMatcher doctorsearch?includeRelatedData=true with an evoid filter —
 * never pulls the full Austria / Fokus corpus.
 */
app.post('/api/doctors/related', apiLimiter, requireAuth, async (req, res) => {
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private');
  if (!hasApiCredentials()) {
    return res.status(503).json({
      success: false,
      doctors: [],
      enrichment: null,
      total: 0,
      error: 'DataMatcherAPI ist nicht konfiguriert.',
    });
  }
  const raw = req.body && Array.isArray(req.body.evoids) ? req.body.evoids : [];
  const evoids = raw
    .map((id) => String(id == null ? '' : id).trim())
    .filter((id) => /^\d+$/.test(id))
    .slice(0, 500);
  if (!evoids.length) {
    return res.status(400).json({
      success: false,
      doctors: [],
      enrichment: null,
      total: 0,
      error: 'evoids fehlt oder ist ungültig.',
    });
  }
  try {
    const data = await client.fetchRelatedForEvoids(evoids);
    return res.json({
      success: true,
      doctors: data.doctors,
      enrichment: data.enrichment,
      total: data.total,
      requested: data.requested,
      fetchedAt: data.fetchedAt,
      error: null,
    });
  } catch (err) {
    const status = err.status || 502;
    return res.status(status).json({
      success: false,
      doctors: [],
      enrichment: null,
      total: 0,
      error: err.message || 'Related-Data Abfrage fehlgeschlagen.',
    });
  }
});

const publicDir = path.join(__dirname, 'public');

/**
 * Public build fingerprint (no auth) — confirms which asset stamp / git SHA Railway serves.
 * Also reports whether FWF Open API token is configured (boolean only).
 */
app.get(['/version', '/api/version'], (_req, res) => {
  setNoStore(res);
  res.json({
    service: 'neotarget',
    assetVersion: ASSET_VERSION,
    newsAssetVersion: NEWS_ASSET_VERSION,
    fwfConfigured: Boolean(config.fwfOpenApiToken),
    gitSha:
      process.env.RAILWAY_GIT_COMMIT_SHA ||
      process.env.RAILWAY_GIT_COMMIT ||
      process.env.GITHUB_SHA ||
      null,
  });
});

// Public assets for login + shared static files
app.use(
  '/assets',
  express.static(path.join(publicDir, 'assets'), {
    setHeaders(res) {
      setNoStore(res);
    },
  })
);
app.get('/login.css', (_req, res) => {
  setNoStore(res);
  res.sendFile(path.join(publicDir, 'login.css'));
});
app.get('/login.js', (_req, res) => {
  setNoStore(res);
  res.sendFile(path.join(publicDir, 'login.js'));
});

app.get('/login', (req, res) => {
  if (isAuthenticated(req)) return res.redirect('/');
  setNoStore(res);
  res.sendFile(path.join(publicDir, 'login.html'));
});

// Public Impressum (linked from login)
app.get(['/impressum', '/impressum.html'], (_req, res) => {
  setNoStore(res);
  res.sendFile(path.join(publicDir, 'impressum.html'));
});

// Public legal notice (linked from app footer)
app.get(['/datenquellen', '/datenquellen.html'], (_req, res) => {
  setNoStore(res);
  res.sendFile(path.join(publicDir, 'datenquellen.html'));
});

// Short login-related privacy notice (public; linked from /login only)
app.get(['/datenschutz-login', '/datenschutz-login.html'], (_req, res) => {
  setNoStore(res);
  res.sendFile(path.join(publicDir, 'datenschutz-login.html'));
});

// Full Datenschutzerklärung (authenticated / post-login footers)
app.get(['/datenschutz', '/datenschutz.html'], requireAuth, (_req, res) => {
  setNoStore(res);
  res.sendFile(path.join(publicDir, 'datenschutz.html'));
});

// Public Use Cases page (linked from app header)
app.get(['/usecases', '/usecases.html'], (_req, res) => {
  setNoStore(res);
  res.sendFile(path.join(publicDir, 'usecases.html'));
});

// Glossar (after login) — Pharma-Produktmanagement terms used in the app
app.get(['/glossar', '/glossar.html'], requireAuth, (_req, res) => {
  setNoStore(res);
  res.sendFile(path.join(publicDir, 'glossar.html'));
});

// News · Delta Trace (after login)
app.get(['/news', '/news.html'], requireAuth, (_req, res) => {
  setNoStore(res);
  res.sendFile(path.join(publicDir, 'news.html'));
});

app.get('/news.js', requireAuth, (_req, res) => {
  setNoStore(res);
  res.sendFile(path.join(publicDir, 'news.js'));
});

// Brand × doctor ranking table (after login)
app.get(['/marken', '/marken.html'], requireAuth, (_req, res) => {
  setNoStore(res);
  res.sendFile(path.join(publicDir, 'marken.html'));
});

// Favoriten placeholder (after login)
app.get(['/favoriten', '/favoriten.html'], requireAuth, (_req, res) => {
  setNoStore(res);
  res.sendFile(path.join(publicDir, 'favoriten.html'));
});

// Protect app shell + authenticated static assets
app.get('/', requireAuth, (_req, res) => {
  setNoStore(res);
  res.sendFile(path.join(publicDir, 'index.html'));
});

app.get('/styles.css', requireAuth, (_req, res) => {
  setNoStore(res);
  res.sendFile(path.join(publicDir, 'styles.css'));
});

app.get('/app.js', requireAuth, (_req, res) => {
  setNoStore(res);
  res.sendFile(path.join(publicDir, 'app.js'));
});

app.get('/marken.js', requireAuth, (_req, res) => {
  setNoStore(res);
  res.sendFile(path.join(publicDir, 'marken.js'));
});

app.get('/favoriten.js', requireAuth, (_req, res) => {
  setNoStore(res);
  res.sendFile(path.join(publicDir, 'favoriten.js'));
});

app.get('/doctor-detail.js', requireAuth, (_req, res) => {
  setNoStore(res);
  res.sendFile(path.join(publicDir, 'doctor-detail.js'));
});

app.get('*', (req, res) => {
  if (!isAuthenticated(req)) return res.redirect('/login');
  setNoStore(res);
  res.sendFile(path.join(publicDir, 'index.html'));
});

app.use((err, _req, res, _next) => {
  console.error('Unhandled error:', err.message);
  res.status(500).json({
    success: false,
    error: 'Ein interner Fehler ist aufgetreten.',
  });
});

if (require.main === module) {
  app.listen(config.port, () => {
    console.log(`NeoTarget listening on port ${config.port}`);
    console.log(`Focus Zusatzfach: ${config.focusAdditionalSpecialization}`);
    if (!config.appPassword) {
      console.warn('Warning: APP_PASSWORD not set. Login will fail until configured.');
    }
    if (!hasApiCredentials()) {
      console.warn(
        'Warning: DATAMATCHER_API_URL / DATAMATCHER_API_KEY not set. Configure .env before loading doctors.'
      );
    }
  });
}

module.exports = { app, loadDoctors, cache, client };
