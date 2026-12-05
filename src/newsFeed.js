'use strict';

const { normalizeOrcid } = require('./fwf');

const RANGE_DEFS = {
  '1w': { label: '1 Woche', days: 7 },
  '2w': { label: '2 Wochen', days: 14 },
  '1m': { label: '1 Monat', months: 1 },
  '2m': { label: '2 Monate', months: 2 },
  '6m': { label: '6 Monate', months: 6 },
  '1y': { label: '1 Jahr', months: 12 },
  '2y': { label: '2 Jahre', months: 24 },
};

function startOfDay(d) {
  const x = new Date(d);
  x.setHours(0, 0, 0, 0);
  return x;
}

function endOfDay(d) {
  const x = new Date(d);
  x.setHours(23, 59, 59, 999);
  return x;
}

function rangeBounds(rangeKey, now = new Date()) {
  const key = RANGE_DEFS[rangeKey] ? rangeKey : '1w';
  const meta = RANGE_DEFS[key];
  const end = endOfDay(now);
  const start = startOfDay(now);
  if (meta.days) start.setDate(start.getDate() - meta.days);
  else if (meta.months) start.setMonth(start.getMonth() - meta.months);
  return { key, label: meta.label, start, end, startMs: start.getTime(), endMs: end.getTime() };
}

function doctorOrcid(doc) {
  if (!doc || typeof doc !== 'object') return '';
  const raw = doc.orcid || doc.ORCID || doc.Orcid || '';
  return normalizeOrcid(raw);
}

function doctorNameParts(doc) {
  if (!doc || typeof doc !== 'object') {
    return { title: '', firstname: '', lastname: '', name: '' };
  }
  const title = String(doc.title || doc.Title || '').trim();
  const firstname = String(doc.firstname || doc.firstName || doc.FirstName || '').trim();
  const lastname = String(doc.lastname || doc.lastName || doc.LastName || '').trim();
  const person = [firstname, lastname].filter(Boolean).join(' ');
  const name = [title, person].filter(Boolean).join(' ').trim();
  return { title, firstname, lastname, name };
}

function doctorDisplayName(doc) {
  return doctorNameParts(doc).name;
}

function doctorEvoid(doc) {
  if (!doc || typeof doc !== 'object') return '';
  return String(doc.evoid == null ? doc.evoId || '' : doc.evoid).trim();
}

function pubmedDateMs(item) {
  const raw = String(
    (item && (item.datePublished || item.DatePublished)) || ''
  ).trim();
  if (!raw) return 0;
  const t = Date.parse(raw);
  return Number.isFinite(t) ? t : 0;
}

function pubmedId(item) {
  if (!item || typeof item !== 'object') return '';
  const id = item.pubMedID || item.PubMedID || item.pubmedid || item.id;
  return id == null || id === '' ? '' : String(id);
}

function pubmedHref(item) {
  const direct = String((item && (item.url || item.URL)) || '').trim();
  if (direct) return direct;
  const id = pubmedId(item);
  return id ? `https://pubmed.ncbi.nlm.nih.gov/${encodeURIComponent(id)}/` : '';
}

/** Decode common HTML entities from upstream PubMed titles (e.g. &#xa0;). */
function decodeHtmlEntities(value) {
  return String(value == null ? '' : value)
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => {
      const code = Number.parseInt(hex, 16);
      return Number.isFinite(code) ? String.fromCodePoint(code) : _;
    })
    .replace(/&#(\d+);/g, (_, dec) => {
      const code = Number.parseInt(dec, 10);
      return Number.isFinite(code) ? String.fromCodePoint(code) : _;
    })
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&nbsp;/g, '\u00a0');
}

/**
 * Doctors in the live Fokus corpus that already carry an ORCID (PubMed path).
 * @param {object[]} doctors
 */
function orcidCorpusDoctors(doctors) {
  return (doctors || []).filter((d) => doctorOrcid(d) && doctorEvoid(d));
}

/**
 * All Fokus HCPs with an EvoID — Medienpräsenz does not require ORCID.
 * @param {object[]} doctors
 */
function focusCorpusDoctors(doctors) {
  return (doctors || []).filter((d) => doctorEvoid(d));
}

/**
 * Flatten PubMed rows from related enrichment onto doctor meta; dedupe by PubMed ID.
 * @param {object[]} doctorsWithOrcid
 * @param {object[]} relatedRows
 */
function collectPublicationItems(doctorsWithOrcid, relatedRows) {
  const metaByEvoid = new Map();
  for (const doc of doctorsWithOrcid || []) {
    const evoid = doctorEvoid(doc);
    if (!evoid) continue;
    const parts = doctorNameParts(doc);
    metaByEvoid.set(evoid, {
      evoid,
      orcid: doctorOrcid(doc),
      name: parts.name,
      nameTitle: parts.title,
      firstname: parts.firstname,
      lastname: parts.lastname,
      city: String(doc.city || '').trim(),
    });
  }

  const byPubId = new Map();
  for (const row of relatedRows || []) {
    const evoid = String(row && row.evoid != null ? row.evoid : '').trim();
    if (!evoid) continue;
    const meta = metaByEvoid.get(evoid);
    if (!meta) continue;
    const pubs = Array.isArray(row.pubmed) ? row.pubmed : [];
    for (const p of pubs) {
      if (!p || typeof p !== 'object') continue;
      const id = pubmedId(p);
      const dateMs = pubmedDateMs(p);
      if (!id || !dateMs) continue;
      const href = pubmedHref(p);
      if (!href) continue;
      const existing = byPubId.get(id);
      // Keep newest-facing meta; prefer first seen doctor if same paper shared.
      if (existing) {
        if (!existing.authors.includes(meta.name) && meta.name) {
          existing.authors.push(meta.name);
        }
        continue;
      }
      byPubId.set(id, {
        pubMedID: id,
        title: decodeHtmlEntities(String(p.title || p.Title || '').trim()),
        journal: decodeHtmlEntities(String(p.journalFull || p.journal || '').trim()),
        datePublished: String(p.datePublished || p.DatePublished || '').trim(),
        dateMs,
        url: href,
        evoid: meta.evoid,
        orcid: meta.orcid,
        name: meta.name,
        nameTitle: meta.nameTitle,
        firstname: meta.firstname,
        lastname: meta.lastname,
        city: meta.city,
        authors: meta.name ? [meta.name] : [],
      });
    }
  }

  return Array.from(byPubId.values()).sort((a, b) => b.dateMs - a.dateMs);
}

const MEDIA_HOST_OUTLETS = [
  { re: /(^|\.)kurier\.at$/i, name: 'Kurier' },
  { re: /(^|\.)krone\.at$/i, name: 'Krone' },
  { re: /(^|\.)diepresse\.com$/i, name: 'Die Presse' },
  { re: /(^|\.)derstandard\.at$/i, name: 'Der Standard' },
  { re: /(^|\.)orf\.at$/i, name: 'ORF' },
  { re: /(^|\.)tt\.com$/i, name: 'Tiroler Tageszeitung' },
  { re: /(^|\.)kleinezeitung\.at$/i, name: 'Kleine Zeitung' },
  { re: /(^|\.)ots\.at$/i, name: 'OTS' },
  { re: /(^|\.)oe24\.at$/i, name: 'oe24' },
];

function hostFromUrl(rawUrl) {
  const href = String(rawUrl || '').trim();
  if (!href) return '';
  try {
    const u = new URL(href.includes('://') ? href : `https://${href}`);
    return (u.hostname || '').replace(/^www\./i, '').toLowerCase();
  } catch {
    return '';
  }
}

function outletFromMediaUrl(url) {
  const host = hostFromUrl(url);
  if (!host) return '';
  for (const row of MEDIA_HOST_OUTLETS) {
    if (row.re.test(host)) return row.name;
  }
  return host;
}

function cleanMediaTitle(rawTitle) {
  const raw = decodeHtmlEntities(String(rawTitle || '').trim());
  if (!raw) return '';
  const pipe = raw.match(/\s+[|\u2013\u2014-]\s*([^|–—-]{2,40})$/);
  if (pipe) return raw.slice(0, pipe.index).trim() || raw;
  return raw;
}

function doctorMetaByEvoid(doctors) {
  const metaByEvoid = new Map();
  for (const doc of doctors || []) {
    const evoid = doctorEvoid(doc);
    if (!evoid) continue;
    const parts = doctorNameParts(doc);
    metaByEvoid.set(evoid, {
      evoid,
      orcid: doctorOrcid(doc),
      name: parts.name,
      nameTitle: parts.title,
      firstname: parts.firstname,
      lastname: parts.lastname,
      city: String(doc.city || '').trim(),
    });
  }
  return metaByEvoid;
}

/**
 * Flatten TVPress (Medienpräsenz) rows onto doctor meta; dedupe by URL.
 * dateMs is filled later via resolveMediaDates (API DTO has no date).
 * Corpus may include Fokus HCPs without ORCID.
 * @param {object[]} focusDoctors
 * @param {object[]} relatedRows
 */
function collectMediaItems(focusDoctors, relatedRows) {
  const metaByEvoid = doctorMetaByEvoid(focusDoctors);
  const byUrl = new Map();
  for (const row of relatedRows || []) {
    const evoid = String(row && row.evoid != null ? row.evoid : '').trim();
    if (!evoid) continue;
    const meta = metaByEvoid.get(evoid);
    if (!meta) continue;
    const items = Array.isArray(row.tvpress) ? row.tvpress : [];
    for (const t of items) {
      if (!t || typeof t !== 'object') continue;
      const url = String(t.url || t.URL || '').trim();
      if (!url) continue;
      const existing = byUrl.get(url);
      if (existing) {
        if (!existing.authors.includes(meta.name) && meta.name) {
          existing.authors.push(meta.name);
        }
        continue;
      }
      const title =
        cleanMediaTitle(t.title || t.Title) ||
        decodeHtmlEntities(String(t.description || t.Description || '').trim()).slice(0, 120) ||
        url;
      byUrl.set(url, {
        id: url,
        title,
        outlet: outletFromMediaUrl(url),
        description: decodeHtmlEntities(String(t.description || t.Description || '').trim()),
        url,
        datePublished: '',
        dateMs: 0,
        evoid: meta.evoid,
        orcid: meta.orcid,
        name: meta.name,
        nameTitle: meta.nameTitle,
        firstname: meta.firstname,
        lastname: meta.lastname,
        city: meta.city,
        authors: meta.name ? [meta.name] : [],
      });
    }
  }
  return Array.from(byUrl.values());
}

/**
 * Apply resolved dates; drop undated; sort newest first.
 * @param {object[]} mediaItems
 * @param {Map<string,{ms:number,iso:string}>} dateByUrl
 */
function applyMediaDates(mediaItems, dateByUrl) {
  const out = [];
  for (const item of mediaItems || []) {
    const hit = dateByUrl && dateByUrl.get(item.url);
    if (!hit || !hit.ms) continue;
    out.push({
      ...item,
      dateMs: hit.ms,
      datePublished: hit.iso || new Date(hit.ms).toISOString(),
    });
  }
  return out.sort((a, b) => b.dateMs - a.dateMs);
}

function filterByRange(items, rangeKey, now = new Date()) {
  const bounds = rangeBounds(rangeKey, now);
  const filtered = (items || []).filter(
    (item) => item.dateMs >= bounds.startMs && item.dateMs <= bounds.endMs
  );
  return { bounds, items: filtered };
}

function paginate(items, page, pageSize) {
  const total = items.length;
  const size = Math.max(1, Math.min(100, Number(pageSize) || 25));
  const pages = Math.max(1, Math.ceil(total / size) || 1);
  const p = Math.min(pages, Math.max(1, Number(page) || 1));
  const start = (p - 1) * size;
  return {
    total,
    page: p,
    pageSize: size,
    pages,
    items: items.slice(start, start + size),
  };
}

module.exports = {
  RANGE_DEFS,
  rangeBounds,
  orcidCorpusDoctors,
  focusCorpusDoctors,
  doctorEvoid,
  collectPublicationItems,
  collectMediaItems,
  applyMediaDates,
  filterByRange,
  paginate,
};
