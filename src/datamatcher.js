'use strict';

const { config } = require('./config');

const OPTIONAL_POSTAL_KEYS = ['postalcode', 'postalCode', 'plz', 'zip', 'zipcode', 'zipCode'];
const OPTIONAL_GENDER_KEYS = ['gender', 'geschlecht', 'sex', 'Geschlecht'];

/**
 * After the 2026-11 DB change, country-only (and some city-only) filters return
 * HTTP 400 "Nullable object must have a value.". Working pulls need at least one
 * additional supported field (specialization / additionalspecialization / lastname).
 * Success bodies are often a raw JSON array instead of { results, resultCount }.
 */
/** Alternate spellings of the Fokus Additivfach (kept for matching only). */
const FOCUS_ADDITIVFACH_ALIASES = [
  'Neonatologie und Pädiatrische Intensivmedizin',
  'Neonatologie und pädiatrische Intensivmedizin',
  'Neonatologie und pädriatrische Intensivmedizin',
];

/**
 * Max evoids per includeRelatedData doctorsearch.
 * Upstream returns HTTP 400 for longer comma-separated evoid filters (~25+).
 */
const RELATED_EVOID_CHUNK = 20;

/**
 * @deprecated Kept exported for scripts/tests; no longer used for corpus pulls.
 * Full Hauptfach seed pulls were loading ~35k HCPs — Fokus scope uses Additivfach only.
 */
const AUSTRIA_SPECIALIZATION_SEEDS = [];

class DataMatcherClient {
  constructor() {
    this.accessToken = null;
    this.tokenExpiresAt = 0;
  }

  async fetchWithTimeout(url, options = {}) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), config.apiTimeoutMs);
    try {
      return await fetch(url, { ...options, signal: controller.signal });
    } finally {
      clearTimeout(timer);
    }
  }

  async getToken({ force = false } = {}) {
    const skewMs = 30_000;
    if (!force && this.accessToken && Date.now() < this.tokenExpiresAt - skewMs) {
      return this.accessToken;
    }

    const url = `${config.apiUrl}/api/auth/token`;
    let response;
    try {
      response = await this.fetchWithTimeout(url, {
        method: 'POST',
        headers: {
          'X-API-Key': config.apiKey,
          Accept: 'application/json',
          'Cache-Control': 'no-cache, no-store',
          Pragma: 'no-cache',
        },
      });
    } catch (err) {
      const message =
        err.name === 'AbortError'
          ? 'Zeitüberschreitung bei der Anmeldung an der DataMatcherAPI.'
          : 'DataMatcherAPI ist derzeit nicht erreichbar.';
      const error = new Error(message);
      error.code = 'UPSTREAM_UNAVAILABLE';
      error.cause = err;
      throw error;
    }

    if (!response.ok) {
      const error = new Error(this.statusMessage(response.status, 'Anmeldung'));
      error.status = response.status;
      error.code = 'AUTH_FAILED';
      throw error;
    }

    const body = await response.json();
    if (!body || !body.accessToken) {
      const error = new Error('Unerwartete Antwort bei der Token-Ausstellung.');
      error.code = 'AUTH_INVALID_RESPONSE';
      throw error;
    }

    const expiresInSec = Number(body.expiresIn) || 900;
    this.accessToken = body.accessToken;
    this.tokenExpiresAt = Date.now() + expiresInSec * 1000;
    return this.accessToken;
  }

  statusMessage(status, action) {
    switch (status) {
      case 400:
        return `Ungültige Anfrage bei ${action}.`;
      case 401:
        return `Authentifizierung fehlgeschlagen bei ${action}.`;
      case 429:
        return `Zu viele Anfragen an die DataMatcherAPI (${action}). Bitte später erneut versuchen.`;
      case 500:
      case 502:
      case 503:
      case 504:
        return `Temporärer Serverfehler der DataMatcherAPI bei ${action}.`;
      default:
        return `Unerwarteter Fehler (${status}) bei ${action}.`;
    }
  }

  normalizePage(body) {
    // Default / empty: raw JSON array of doctors (or []).
    if (Array.isArray(body)) {
      return { results: body, resultCount: body.length, enrichment: null };
    }
    // includeRelatedData=true with ≥1 match: { results, enrichment }.
    if (body && typeof body === 'object') {
      const results = Array.isArray(body.results) ? body.results : [];
      const resultCount =
        typeof body.resultCount === 'number' ? body.resultCount : results.length;
      const enrichment =
        body.enrichment && typeof body.enrichment === 'object' ? body.enrichment : null;
      return { results, resultCount, enrichment, raw: body };
    }
    return { results: [], resultCount: 0, enrichment: null };
  }

  /**
   * Product-focus search jobs:
   * - Poractant alfa → Zusatzfach Neonatologie und Pädiatrische Intensivmedizin
   * - Tacrolimus → Zusatzfach „Gastroenterologie und Hepatologie“ OR Nephrologie
   *   OR Hauptfach Allgemeinchirurgie und Viszeralchirurgie (~2000 HCPs)
   *   plus explicit evoid seeds (e.g. newly inserted HCPs), still specialty-filtered
   * Do NOT seed every Hauptfach — that pulls the full ~35k Austria corpus.
   * Country alone is rejected by upstream; pair country + specialization fields.
   * AllgVisz 400s without a city — seed with Austrian cities.
   */
  buildSearchJobs() {
    const country = config.country;
    const focus = config.focusAdditionalSpecialization;
    const jobs = [];

    if (focus) {
      jobs.push({
        label: 'poractant-focus',
        payload: [{ country, additionalspecialization: focus }],
      });
      // Typo / alternate casing variants seen in older data.
      for (const alias of FOCUS_ADDITIVFACH_ALIASES) {
        if (alias === focus) continue;
        jobs.push({
          label: `poractant-alias:${alias}`,
          payload: [{ country, additionalspecialization: alias }],
        });
      }
    }

    for (const zusatz of config.tacrolimusAdditionalSpecializations || []) {
      jobs.push({
        label: `tacrolimus-zusatz:${zusatz}`,
        payload: [{ country, additionalspecialization: zusatz }],
      });
    }

    const cities = config.tacrolimusCitySeeds || [];
    for (const haupt of config.tacrolimusSpecializationSeeds || []) {
      // Country + specialization alone returns HTTP 400 ("Nullable object…") for
      // Allgemeinchirurgie und Viszeralchirurgie — unlock via city.
      if (cities.length) {
        for (const city of cities) {
          jobs.push({
            label: `tacrolimus-haupt:${haupt}@${city}`,
            payload: [{ country, specialization: haupt, city }],
          });
        }
      } else {
        jobs.push({
          label: `tacrolimus-haupt:${haupt}`,
          payload: [{ country, specialization: haupt }],
        });
      }
    }

    // Explicit EvoIDs (string; upstream rejects numeric evoid filters).
    const evoids = [...new Set(
      (config.tacrolimusEvoidSeeds || [])
        .map((id) => String(id == null ? '' : id).trim())
        .filter((id) => /^\d+$/.test(id))
    )];
    for (let i = 0; i < evoids.length; i += RELATED_EVOID_CHUNK) {
      const chunk = evoids.slice(i, i + RELATED_EVOID_CHUNK);
      jobs.push({
        label: `tacrolimus-evoid:${chunk[0]}${chunk.length > 1 ? `+${chunk.length - 1}` : ''}`,
        payload: [{ country, evoid: chunk.join(',') }],
      });
    }

    return jobs;
  }

  async searchPageWithPayload(
    payload,
    skip,
    take,
    { retried = false, includeRelatedData = false } = {}
  ) {
    const token = await this.getToken();
    const related = includeRelatedData ? '&includeRelatedData=true' : '';
    const url = `${config.apiUrl}/api/doctorsearch?skip=${skip}&take=${take}${related}`;

    let response;
    try {
      response = await this.fetchWithTimeout(url, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
          Accept: 'application/json',
          'Cache-Control': 'no-cache, no-store',
          Pragma: 'no-cache',
        },
        body: JSON.stringify(payload),
      });
    } catch (err) {
      const message =
        err.name === 'AbortError'
          ? 'Zeitüberschreitung bei der Ärztesuche.'
          : 'DataMatcherAPI ist derzeit nicht erreichbar.';
      const error = new Error(message);
      error.code = 'UPSTREAM_UNAVAILABLE';
      error.cause = err;
      throw error;
    }

    if (response.status === 401 && !retried) {
      await this.getToken({ force: true });
      return this.searchPageWithPayload(payload, skip, take, {
        retried: true,
        includeRelatedData,
      });
    }

    if (!response.ok) {
      let detail = '';
      try {
        const errBody = await response.json();
        detail = errBody && errBody.detail ? String(errBody.detail) : '';
      } catch {
        // ignore parse errors
      }
      // Keep upstream detail off the Error message (client-facing); retain on .detail for ops.
      if (detail) {
        console.warn(`DataMatcher search failed (${response.status}): ${detail.slice(0, 300)}`);
      }
      const error = new Error(this.statusMessage(response.status, 'Ärztesuche'));
      error.status = response.status;
      error.code = 'SEARCH_FAILED';
      error.detail = detail;
      throw error;
    }

    let body;
    try {
      body = await response.json();
    } catch {
      const error = new Error('Unerwartetes Antwortformat der DataMatcherAPI.');
      error.code = 'INVALID_RESPONSE';
      throw error;
    }

    return this.normalizePage(body);
  }

  async collectAllForPayload(payload, take, byId, { maxPages = 80 } = {}) {
    let skip = 0;
    let pages = 0;
    while (pages < maxPages) {
      const page = await this.searchPageWithPayload(payload, skip, take);
      pages += 1;
      for (const row of page.results) {
        if (!row || typeof row !== 'object') continue;
        const id = row.evoid;
        if (id === undefined || id === null || id === '') continue;
        const key = String(id);
        if (!byId.has(key)) byId.set(key, normalizeDoctorRow(row));
      }
      if (page.results.length === 0) break;
      if (page.results.length < take) break;
      skip += take;
    }
  }

  /**
   * Enrich only the given EvoIDs (current UI page) via includeRelatedData=true.
   * Does not pull the full Fokus/Austria corpus — evoid filter only.
   *
   * Upstream rejects long comma-separated evoid filters (~25+ → HTTP 400),
   * so requests are chunked (RELATED_EVOID_CHUNK).
   * @param {Array<string|number>} evoids
   */
  async fetchRelatedForEvoids(evoids) {
    const ids = [
      ...new Set(
        (evoids || [])
          .map((id) => String(id == null ? '' : id).trim())
          .filter((id) => /^\d+$/.test(id))
      ),
    ];
    if (!ids.length) {
      return { doctors: [], enrichment: null, total: 0, requested: 0 };
    }
    // Cap total IDs per request; still chunk below upstream evoid-filter limit.
    const capped = ids.slice(0, Math.min(ids.length, 500, config.pageSize || 500));
    const doctorsById = new Map();
    const enrichment = {
      pubmed: 'success',
      youtube: 'success',
      wko: 'success',
      tvpress: 'success',
      brands: 'success',
    };

    const chunks = [];
    for (let i = 0; i < capped.length; i += RELATED_EVOID_CHUNK) {
      chunks.push(capped.slice(i, i + RELATED_EVOID_CHUNK));
    }

    // Limited parallelism — brands pages request hundreds of EvoIDs at once.
    const CONCURRENCY = 4;
    let cursor = 0;
    async function runNext() {
      const idx = cursor;
      cursor += 1;
      if (idx >= chunks.length) return;
      const chunk = chunks[idx];
      const payload = [{ country: config.country, evoid: chunk.join(',') }];
      const page = await this.searchPageWithPayload(payload, 0, chunk.length, {
        includeRelatedData: true,
      });
      if (page.enrichment && typeof page.enrichment === 'object') {
        for (const key of Object.keys(enrichment)) {
          if (page.enrichment[key] === 'failed') enrichment[key] = 'failed';
        }
      }
      for (const row of page.results || []) {
        if (!row || typeof row !== 'object') continue;
        const key = String(row.evoid == null ? '' : row.evoid).trim();
        if (!key) continue;
        doctorsById.set(key, normalizeDoctorRow(row));
      }
      await runNext.call(this);
    }
    await Promise.all(
      Array.from({ length: Math.min(CONCURRENCY, chunks.length) }, () => runNext.call(this))
    );

    const doctors = Array.from(doctorsById.values());
    return {
      doctors,
      enrichment,
      total: doctors.length,
      requested: capped.length,
      fetchedAt: new Date().toISOString(),
    };
  }

  /**
   * Pull HCPs for Poractant alfa + Tacrolimus product foci.
   * Dedupes by evoid and re-checks specialty match server-side.
   * Related data is NOT loaded here — use fetchRelatedForEvoids for the current page.
   */
  async fetchAllFocusDoctors() {
    // Fresh auth each corpus pull so we never reuse a long-lived session against a stale edge.
    await this.getToken({ force: true });
    const take = config.pageSize;
    const byId = new Map();
    const jobs = this.buildSearchJobs();
    const errors = [];

    for (const job of jobs) {
      try {
        await this.collectAllForPayload(job.payload, take, byId);
      } catch (err) {
        // Skip broken filter variants; keep going so partial Fokus set still loads.
        errors.push(`${job.label}: ${err.message || err}`);
      }
    }

    const doctors = Array.from(byId.values()).filter(matchesAnyProductFocus);
    if (doctors.length === 0) {
      const error = new Error(
        errors[0] ||
          'Keine Fokus-HCPs (Poractant alfa / Tacrolimus) von der DataMatcherAPI erhalten.'
      );
      error.code = 'SEARCH_FAILED';
      error.status = 502;
      error.details = errors;
      throw error;
    }

    const fieldFlags = detectOptionalFields(doctors);

    return {
      doctors,
      total: doctors.length,
      fetchedAt: new Date().toISOString(),
      fields: fieldFlags,
      focus: config.focusAdditionalSpecialization,
      country: config.country,
      upstreamNotes: errors.length ? errors.slice(0, 5) : undefined,
    };
  }
}

function normalizeAdditivfachPart(value) {
  return String(value || '')
    .trim()
    .toLocaleLowerCase('de-AT')
    .replace(/\s+/g, ' ');
}

function hasFocusAdditivfach(doc) {
  const raw = doc && doc.additionalspecialization != null ? String(doc.additionalspecialization) : '';
  if (!raw.trim()) return false;
  const aliases = FOCUS_ADDITIVFACH_ALIASES.map(normalizeAdditivfachPart);
  return raw
    .split(',')
    .map((part) => normalizeAdditivfachPart(part))
    .some((part) => aliases.some((alias) => part === alias || part.includes(alias)));
}

function hasTacrolimusZusatzfach(doc) {
  const raw = doc && doc.additionalspecialization != null ? String(doc.additionalspecialization) : '';
  if (!raw.trim()) return false;
  const targets = (config.tacrolimusAdditionalSpecializations || []).map(normalizeAdditivfachPart);
  return raw
    .split(',')
    .map((part) => normalizeAdditivfachPart(part))
    .some((part) => targets.some((target) => part === target || part.includes(target)));
}

function hasTacrolimusHauptfach(doc) {
  // Matches „Allgemeinchirurgie und Viszeralchirurgie“ (and bare Viszeralchirurgie if present).
  const raw = doc && doc.specialization != null ? String(doc.specialization) : '';
  if (!raw.trim()) return false;
  const norm = normalizeAdditivfachPart(raw);
  return norm.includes('viszeralchirurgie');
}

function matchesTacrolimusFocus(doc) {
  return hasTacrolimusZusatzfach(doc) || hasTacrolimusHauptfach(doc);
}

function matchesAnyProductFocus(doc) {
  return hasFocusAdditivfach(doc) || matchesTacrolimusFocus(doc);
}

function asRelatedArray(value) {
  return Array.isArray(value) ? value : [];
}

/** Live doctorsearch brands[]: { evoid, brandid, brandname, activeingredient, score }. */
function normalizeBrands(value) {
  if (!Array.isArray(value)) return [];
  const pass = (v) => (v == null ? '' : v);
  return value
    .filter((item) => item && typeof item === 'object')
    .map((item) => {
      const scoreNum = Number(item.score);
      return {
        evoid: pass(item.evoid),
        brandid: item.brandid == null || item.brandid === '' ? '' : item.brandid,
        brandname: pass(item.brandname),
        activeingredient: pass(item.activeingredient),
        score: Number.isFinite(scoreNum) ? scoreNum : 0,
      };
    });
}

function normalizeDoctorRow(row) {
  // Pass name/specialty strings through unchanged (including intentional canaries).
  // Only coerce null/undefined → '' so the UI never sees nullish text fields.
  const pass = (v) => (v == null ? '' : v);
  const out = {
    ...row,
    title: pass(row.title),
    firstname: pass(row.firstname),
    lastname: pass(row.lastname),
    city: pass(row.city),
    specialization: pass(row.specialization),
    additionalspecialization: pass(row.additionalspecialization),
    country: pass(row.country),
    // Court-sworn expert flag + JustizOnline address code (W######).
    expertwitness: pass(row.expertwitness),
    expertwitnessid: pass(row.expertwitnessid),
    // Birth year (number or ''); UI derives current age — never invent DOB.
    birthyear: row.birthyear == null || row.birthyear === '' ? '' : row.birthyear,
  };
  // When includeRelatedData is on, keep arrays; otherwise omit so extras UI stays clean.
  if (
    Object.prototype.hasOwnProperty.call(row, 'pubmed') ||
    Object.prototype.hasOwnProperty.call(row, 'youtube') ||
    Object.prototype.hasOwnProperty.call(row, 'wko') ||
    Object.prototype.hasOwnProperty.call(row, 'tvpress') ||
    Object.prototype.hasOwnProperty.call(row, 'brands')
  ) {
    out.pubmed = asRelatedArray(row.pubmed);
    out.youtube = asRelatedArray(row.youtube);
    out.wko = asRelatedArray(row.wko);
    out.tvpress = asRelatedArray(row.tvpress);
    out.brands = normalizeBrands(row.brands);
  }
  return out;
}

function detectOptionalFields(doctors) {
  let hasPostal = false;
  let hasGender = false;
  let postalKey = null;
  let genderKey = null;

  for (const doc of doctors) {
    if (!hasPostal) {
      for (const key of OPTIONAL_POSTAL_KEYS) {
        if (Object.prototype.hasOwnProperty.call(doc, key) && doc[key] != null && doc[key] !== '') {
          hasPostal = true;
          postalKey = key;
          break;
        }
      }
      if (!hasPostal) {
        for (const key of OPTIONAL_POSTAL_KEYS) {
          if (Object.prototype.hasOwnProperty.call(doc, key)) {
            hasPostal = true;
            postalKey = key;
            break;
          }
        }
      }
    }
    if (!hasGender) {
      for (const key of OPTIONAL_GENDER_KEYS) {
        if (Object.prototype.hasOwnProperty.call(doc, key)) {
          hasGender = true;
          genderKey = key;
          break;
        }
      }
    }
    if (hasPostal && hasGender) break;
  }

  return {
    postalCode: hasPostal,
    postalKey,
    gender: hasGender,
    genderKey,
  };
}

module.exports = {
  DataMatcherClient,
  detectOptionalFields,
  normalizeDoctorRow,
  normalizeBrands,
  hasFocusAdditivfach,
  hasTacrolimusZusatzfach,
  hasTacrolimusHauptfach,
  matchesTacrolimusFocus,
  matchesAnyProductFocus,
  FOCUS_ADDITIVFACH_ALIASES,
  RELATED_EVOID_CHUNK,
  AUSTRIA_SPECIALIZATION_SEEDS,
  OPTIONAL_POSTAL_KEYS,
  OPTIONAL_GENDER_KEYS,
};
