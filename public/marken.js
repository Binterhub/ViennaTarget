'use strict';

const PRODUCT_FOCI = {
  poractant: {
    id: 'poractant',
    label: 'Fokus: Poractant alfa',
    preferIngredient: 'poractant alfa',
    preferBrand: 'curosurf',
  },
  tacrolimus: {
    id: 'tacrolimus',
    label: 'Fokus: Tacrolimus',
    preferIngredient: 'tacrolimus',
    preferBrand: 'envarsus',
  },
};
const DEFAULT_PRODUCT_FOCUS = 'tacrolimus';
/** Related enrichment batch size (server caps at 500). */
const RELATED_BATCH = 500;

const state = {
  doctors: [],
  rows: [],
  brandOptions: [],
  brandFilter: '',
  /** When set, row matching uses brandname (shortcut CTAs / ?brand=). */
  brandNameFilter: '',
  productFocus: DEFAULT_PRODUCT_FOCUS,
  sortKey: 'score',
  sortDir: 'desc',
  loading: false,
  openEvoid: null,
};

const el = {
  banner: document.getElementById('banner'),
  brandFilter: document.getElementById('brand-filter'),
  resultsSummary: document.getElementById('results-summary'),
  tbody: document.getElementById('marken-body'),
  table: document.getElementById('marken-table'),
  loadingPanel: document.getElementById('loading-panel'),
  loadingTitle: document.getElementById('loading-title'),
  loadingElapsed: document.getElementById('loading-elapsed'),
  btnLogout: document.getElementById('btn-logout'),
  btnExportXlsx: document.getElementById('btn-export-xlsx'),
  btnEnvarsusFilter: document.getElementById('btn-envarsus-filter'),
  btnEnvarsusMarken: document.getElementById('btn-envarsus-marken'),
  btnCurosurfFilter: document.getElementById('btn-curosurf-filter'),
  btnCurosurfMarken: document.getElementById('btn-curosurf-marken'),
  doctorDetail: document.getElementById('doctor-detail'),
  doctorDetailTitle: document.getElementById('doctor-detail-title'),
  doctorDetailSub: document.getElementById('doctor-detail-sub'),
  doctorDetailSpecialties: document.getElementById('doctor-detail-specialties'),
  doctorDetailPhotoWrap: document.getElementById('doctor-detail-photo-wrap'),
  doctorDetailPhoto: document.getElementById('doctor-detail-photo'),
  doctorDetailAge: document.getElementById('doctor-detail-age'),
  doctorDetailFields: document.getElementById('doctor-detail-fields'),
  doctorDetailClose: document.getElementById('doctor-detail-close'),
  socialPreview: document.getElementById('social-preview'),
  socialPreviewClose: document.getElementById('social-preview-close'),
  socialPreviewIcon: document.getElementById('social-preview-icon'),
  socialPreviewTitle: document.getElementById('social-preview-title'),
  socialPreviewHost: document.getElementById('social-preview-host'),
  socialPreviewUrl: document.getElementById('social-preview-url'),
  socialPreviewOpen: document.getElementById('social-preview-open'),
  socialPreviewCopy: document.getElementById('social-preview-copy'),
  pubsPreview: document.getElementById('pubs-preview'),
  pubsPreviewClose: document.getElementById('pubs-preview-close'),
  pubsPreviewList: document.getElementById('pubs-preview-list'),
  productFocusButtons: () =>
    Array.from(document.querySelectorAll('[data-product-focus]')),
  envarsusButtons: () =>
    Array.from(document.querySelectorAll('.btn-envarsus')),
  curosurfButtons: () =>
    Array.from(document.querySelectorAll('.btn-curosurf')),
};

/** Shared person-detail module (loaded before this script). */
const Detail = window.NeoTargetDoctorDetail;
if (!Detail) {
  throw new Error('NeoTargetDoctorDetail missing — load /doctor-detail.js before marken.js');
}

async function openDoctorDetail(doc) {
  // Shared NeoTargetDoctorDetail — same FWF block as Ärzte (force refetch on open).
  await Detail.open(doc);
}
function closeDoctorDetail() {
  return Detail.close();
}

function initDoctorDetailModule() {
  Detail.init({
    elements: {
      doctorDetail: el.doctorDetail,
      doctorDetailTitle: el.doctorDetailTitle,
      doctorDetailSub: el.doctorDetailSub,
      doctorDetailSpecialties: el.doctorDetailSpecialties,
      doctorDetailPhotoWrap: el.doctorDetailPhotoWrap,
      doctorDetailPhoto: el.doctorDetailPhoto,
      doctorDetailAge: el.doctorDetailAge,
      doctorDetailFields: el.doctorDetailFields,
      doctorDetailClose: el.doctorDetailClose,
      socialPreview: el.socialPreview,
      socialPreviewClose: el.socialPreviewClose,
      socialPreviewIcon: el.socialPreviewIcon,
      socialPreviewTitle: el.socialPreviewTitle,
      socialPreviewHost: el.socialPreviewHost,
      socialPreviewUrl: el.socialPreviewUrl,
      socialPreviewOpen: el.socialPreviewOpen,
      socialPreviewCopy: el.socialPreviewCopy,
      pubsPreview: el.pubsPreview,
      pubsPreviewClose: el.pubsPreviewClose,
      pubsPreviewList: el.pubsPreviewList,
    },
    onOpenEvoidChange(evoid) {
      state.openEvoid = evoid;
    },
    markOpenRow: markOpenDoctorRow,
    findDoctor: findDoctorByEvoid,
    mergeDoctorPatch(patch) {
      if (!patch || !patch.evoid) return;
      const key = text(patch.evoid).trim();
      state.doctors.forEach((doc) => {
        if (!doc || doctorKey(doc) !== key) return;
        if (patch.brands) doc.brands = patch.brands;
      });
    },
  });
}

function text(value) {
  if (value === null || value === undefined) return '';
  return String(value);
}

function escapeHtml(value) {
  return text(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function normalize(value) {
  return text(value).trim().toLocaleLowerCase('de-AT');
}

function compareDe(a, b) {
  return text(a).localeCompare(text(b), 'de', { sensitivity: 'base', numeric: true });
}

function doctorKey(doc) {
  return text(doc && doc.evoid).trim();
}

function showBanner(message, { error = false } = {}) {
  if (!el.banner) return;
  if (!message) {
    el.banner.hidden = true;
    el.banner.textContent = '';
    el.banner.classList.remove('is-error');
    return;
  }
  el.banner.hidden = false;
  el.banner.textContent = message;
  el.banner.classList.toggle('is-error', Boolean(error));
}

function setLoading(on, title, progress) {
  state.loading = Boolean(on);
  if (!el.loadingPanel) return;
  el.loadingPanel.hidden = !state.loading;
  if (el.loadingTitle && title) el.loadingTitle.textContent = title;
  if (el.loadingElapsed) el.loadingElapsed.textContent = progress || 'Fortschritt: –';
}

function normalizeBrandEntries(value) {
  if (!Array.isArray(value)) return [];
  return value
    .filter((item) => item && typeof item === 'object')
    .map((item) => {
      const scoreNum = Number(item.score);
      return {
        evoid: text(item.evoid).trim(),
        brandid: item.brandid == null || item.brandid === '' ? '' : item.brandid,
        brandname: text(item.brandname).trim(),
        activeingredient: text(item.activeingredient).trim(),
        score: Number.isFinite(scoreNum) ? scoreNum : 0,
      };
    })
    .filter((item) => item.brandname || item.activeingredient);
}

function brandOptionKey(brand) {
  if (!brand) return '';
  if (brand.brandid !== '' && brand.brandid != null) return `id:${brand.brandid}`;
  return `name:${normalize(brand.brandname)}|${normalize(brand.activeingredient)}`;
}

function brandOptionLabel(brand) {
  const name = brand.brandname || '–';
  const ingredient = brand.activeingredient || '–';
  return `${name} · ${ingredient}`;
}

function activeProductFocusMeta() {
  return PRODUCT_FOCI[state.productFocus] || PRODUCT_FOCI[DEFAULT_PRODUCT_FOCUS];
}

function syncProductFocusUi() {
  const meta = activeProductFocusMeta();
  el.productFocusButtons().forEach((btn) => {
    const active = btn.getAttribute('data-product-focus') === meta.id;
    btn.classList.toggle('is-active', active);
    btn.setAttribute('aria-pressed', active ? 'true' : 'false');
  });
  document.title = `EvoEdge – Marken · ${meta.label}`;
}

function setProductFocus(focusId, { refilter = true } = {}) {
  const next = PRODUCT_FOCI[focusId] ? focusId : DEFAULT_PRODUCT_FOCUS;
  state.productFocus = next;
  try {
    sessionStorage.setItem('neotarget-product-focus', next);
  } catch {
    // ignore
  }
  syncProductFocusUi();
  if (refilter) {
    closeDoctorDetail();
    applyDefaultBrandFilter();
    renderTable();
  } else {
    syncBrandShortcutButtons();
  }
}

function hasFocusAdditivfach(doc) {
  const raw = text(doc && doc.additionalspecialization);
  if (!raw.trim()) return false;
  const aliases = [
    'neonatologie und pädiatrische intensivmedizin',
    'neonatologie und padiatrische intensivmedizin',
    'neonatologie und pädriatrische intensivmedizin',
  ];
  return raw
    .split(',')
    .map((part) => normalize(part).replace(/\s+/g, ' '))
    .some((part) => aliases.some((alias) => part === alias || part.includes(alias)));
}

function matchesTacrolimusFocus(doc) {
  const zusatz = text(doc && doc.additionalspecialization);
  const haupt = normalize(doc && doc.specialization);
  const zusatzNorm = zusatz
    .split(',')
    .map((part) => normalize(part).replace(/\s+/g, ' '));
  const hasZusatz = zusatzNorm.some(
    (part) =>
      part.includes('gastroenterologie und hepatologie') || part.includes('nephrologie')
  );
  const hasHaupt = haupt.includes('viszeralchirurgie');
  return hasZusatz || hasHaupt;
}

function matchesActiveProductFocus(doc) {
  if (state.productFocus === 'tacrolimus') return matchesTacrolimusFocus(doc);
  return hasFocusAdditivfach(doc);
}

function rebuildBrandOptions() {
  const byKey = new Map();
  for (const doc of state.doctors) {
    if (!matchesActiveProductFocus(doc)) continue;
    for (const brand of normalizeBrandEntries(doc.brands)) {
      const key = brandOptionKey(brand);
      if (!key || byKey.has(key)) continue;
      byKey.set(key, brand);
    }
  }
  state.brandOptions = Array.from(byKey.values()).sort(
    (a, b) =>
      compareDe(a.brandname, b.brandname) ||
      compareDe(a.activeingredient, b.activeingredient)
  );
  if (el.brandFilter) {
    const options = ['<option value="">Alle Marken</option>'].concat(
      state.brandOptions.map(
        (b) =>
          `<option value="${escapeHtml(brandOptionKey(b))}">${escapeHtml(
            brandOptionLabel(b)
          )}</option>`
      )
    );
    el.brandFilter.innerHTML = options.join('');
    // Prefer named shortcut (Curosurf/Envarsus) so brandid variance never drops the filter.
    const named = findBrandOptionByBrandName(state.brandNameFilter);
    if (named) {
      const key = brandOptionKey(named);
      state.brandFilter = key;
      el.brandFilter.value = key;
    } else if (
      state.brandFilter &&
      state.brandOptions.some((b) => brandOptionKey(b) === state.brandFilter)
    ) {
      el.brandFilter.value = state.brandFilter;
    } else {
      el.brandFilter.value = '';
      state.brandFilter = '';
    }
  }
}

function findBrandOptionByBrandName(brandName) {
  const want = normalize(brandName);
  if (!want) return null;
  return (
    state.brandOptions.find((b) => normalize(b.brandname) === want) ||
    state.brandOptions.find((b) => normalize(b.brandname).includes(want)) ||
    null
  );
}

function brandMatchesActiveFilter(brand) {
  if (state.brandNameFilter) {
    const want = normalize(state.brandNameFilter);
    const name = normalize(brand && brand.brandname);
    return name === want || name.includes(want);
  }
  if (!state.brandFilter) return true;
  return brandOptionKey(brand) === state.brandFilter;
}

function syncShortcutBrandButton(brandName, buttons) {
  const active = normalize(state.brandNameFilter) === normalize(brandName);
  buttons.forEach((btn) => {
    btn.classList.toggle('is-active', active);
    btn.setAttribute('aria-pressed', active ? 'true' : 'false');
  });
}

function syncBrandShortcutButtons() {
  const name = normalize(state.brandNameFilter);
  const isEnvarsus = name === 'envarsus';
  const isCurosurf = name === 'curosurf';

  // Toolbar beside Marke dropdown: only the selected shortcut brand.
  if (el.btnEnvarsusFilter) {
    el.btnEnvarsusFilter.hidden = !isEnvarsus;
    el.btnEnvarsusFilter.classList.toggle('is-active', isEnvarsus);
    el.btnEnvarsusFilter.setAttribute('aria-pressed', isEnvarsus ? 'true' : 'false');
  }
  if (el.btnCurosurfFilter) {
    el.btnCurosurfFilter.hidden = !isCurosurf;
    el.btnCurosurfFilter.classList.toggle('is-active', isCurosurf);
    el.btnCurosurfFilter.setAttribute('aria-pressed', isCurosurf ? 'true' : 'false');
  }

  // Header CTAs stay both visible.
  const headerEnvarsus = el.envarsusButtons().filter((btn) => btn !== el.btnEnvarsusFilter);
  const headerCurosurf = el.curosurfButtons().filter((btn) => btn !== el.btnCurosurfFilter);
  syncShortcutBrandButton('Envarsus', headerEnvarsus);
  syncShortcutBrandButton('Curosurf', headerCurosurf);
}

function syncMarkenUrl() {
  try {
    const url = new URL(window.location.href);
    url.searchParams.delete('ingredient');
    const selected =
      state.brandOptions.find((b) => brandOptionKey(b) === state.brandFilter) || null;
    const brandName =
      text(state.brandNameFilter).trim() ||
      (selected ? text(selected.brandname).trim() : '');
    if (brandName) url.searchParams.set('brand', brandName);
    else url.searchParams.delete('brand');
    window.history.replaceState({}, '', `${url.pathname}${url.search}${url.hash}`);
  } catch {
    // ignore
  }
}

/** Filter to a brandname + score descending; optionally switch product focus. */
function applyNamedBrandFilter(brandName, focusId, { render = true } = {}) {
  const nextFocus = PRODUCT_FOCI[focusId] ? focusId : state.productFocus;
  state.productFocus = nextFocus;
  state.brandNameFilter = text(brandName).trim();
  try {
    sessionStorage.setItem('neotarget-product-focus', nextFocus);
  } catch {
    // ignore
  }
  syncProductFocusUi();
  rebuildBrandOptions();
  const match = findBrandOptionByBrandName(brandName);
  state.sortKey = 'score';
  state.sortDir = 'desc';
  if (match && el.brandFilter) {
    const key = brandOptionKey(match);
    state.brandFilter = key;
    el.brandFilter.value = key;
  } else if (el.brandFilter) {
    // Keep brandNameFilter so rows still match once API scores arrive.
    state.brandFilter = '';
    el.brandFilter.value = '';
  }
  syncBrandShortcutButtons();
  syncMarkenUrl();
  if (render) renderTable();
}

/** Filter to brandname Envarsus + score descending (top-down). */
function applyEnvarsusBrandFilter({ render = true } = {}) {
  applyNamedBrandFilter('Envarsus', 'tacrolimus', { render });
}

/** Filter to brandname Curosurf + score descending (top-down). */
function applyCurosurfBrandFilter({ render = true } = {}) {
  applyNamedBrandFilter('Curosurf', 'poractant', { render });
}

function readBrandHintsFromUrl() {
  let brandHint = '';
  let ingredientHint = '';
  try {
    const params = new URLSearchParams(window.location.search);
    brandHint = params.get('brand') || '';
    ingredientHint = params.get('ingredient') || '';
  } catch {
    brandHint = '';
    ingredientHint = '';
  }
  return { brandHint, ingredientHint };
}

/** Map CTA / ?brand= to the product focus that owns that brand corpus. */
function focusIdForBrandHint(brandHint, ingredientHint = '') {
  const brand = normalize(brandHint);
  const ingredient = normalize(ingredientHint);
  if (brand === 'curosurf' || ingredient.includes('poractant')) return 'poractant';
  if (
    brand === 'envarsus' ||
    ingredient === 'tacrolimus' ||
    ingredient.includes('tacrolimus')
  ) {
    return 'tacrolimus';
  }
  return '';
}

function applyDefaultBrandFilter() {
  rebuildBrandOptions();
  const { brandHint, ingredientHint } = readBrandHintsFromUrl();
  // Prefer ?brand=… shortcuts; keep legacy ?ingredient=Tacrolimus → Envarsus.
  if (
    normalize(brandHint) === 'envarsus' ||
    normalize(ingredientHint) === 'tacrolimus'
  ) {
    applyEnvarsusBrandFilter({ render: false });
    return;
  }
  if (normalize(brandHint) === 'curosurf') {
    applyCurosurfBrandFilter({ render: false });
    return;
  }
  const meta = activeProductFocusMeta();
  const preferIngredient = normalize(meta.preferIngredient);
  const preferBrand = normalize(meta.preferBrand);
  state.brandNameFilter = '';
  const match =
    state.brandOptions.find((b) => normalize(b.brandname) === preferBrand) ||
    state.brandOptions.find(
      (b) => normalize(b.activeingredient) === preferIngredient
    ) ||
    state.brandOptions.find((b) =>
      normalize(b.activeingredient).includes(preferIngredient)
    ) ||
    null;
  if (match && el.brandFilter) {
    const key = brandOptionKey(match);
    state.brandFilter = key;
    el.brandFilter.value = key;
    state.brandNameFilter = text(match.brandname).trim();
  }
  syncBrandShortcutButtons();
}

function buildRows() {
  const rows = [];
  for (const doc of state.doctors) {
    if (!matchesActiveProductFocus(doc)) continue;
    const brands = normalizeBrandEntries(doc.brands);
    if (!brands.length) continue;
    for (const brand of brands) {
      if (!brandMatchesActiveFilter(brand)) continue;
      rows.push({
        title: text(doc.title).trim(),
        firstname: text(doc.firstname).trim(),
        lastname: text(doc.lastname).trim(),
        city: text(doc.city).trim(),
        specialization: text(doc.specialization).trim(),
        additionalspecialization: text(doc.additionalspecialization).trim(),
        brandname: brand.brandname,
        activeingredient: brand.activeingredient,
        score: brand.score,
        evoid: doctorKey(doc),
      });
    }
  }
  rows.sort((a, b) => {
    const key = state.sortKey;
    let cmp = 0;
    if (key === 'score') cmp = Number(a.score) - Number(b.score);
    else cmp = compareDe(a[key], b[key]);
    if (cmp === 0) cmp = compareDe(a.lastname, b.lastname);
    if (cmp === 0) cmp = compareDe(a.firstname, b.firstname);
    return state.sortDir === 'asc' ? cmp : -cmp;
  });
  state.rows = rows;
}

function updateSortHeaders() {
  if (!el.table) return;
  el.table.querySelectorAll('th[data-sort]').forEach((th) => {
    const key = th.getAttribute('data-sort');
    const active = key === state.sortKey;
    th.setAttribute('aria-sort', active ? (state.sortDir === 'asc' ? 'ascending' : 'descending') : 'none');
    th.classList.toggle('is-sorted', active);
    th.classList.toggle('is-asc', active && state.sortDir === 'asc');
    th.classList.toggle('is-desc', active && state.sortDir === 'desc');
  });
}

function findDoctorByEvoid(evoid) {
  const key = text(evoid).trim();
  if (!key) return null;
  return state.doctors.find((d) => doctorKey(d) === key) || null;
}

function markOpenDoctorRow() {
  if (!el.tbody) return;
  const openKey = text(state.openEvoid);
  el.tbody.querySelectorAll('tr.doctor-row').forEach((row) => {
    row.classList.toggle('is-open', Boolean(openKey) && row.getAttribute('data-evoid') === openKey);
  });
}

function formatScoreWhole(score) {
  const n = Number(score);
  if (!Number.isFinite(n)) return text(score).trim() || '–';
  return String(Math.round(n));
}

/** Traffic-light tiers: green ≥1000, yellow 100–999, light blue-gray <100. */
function scoreTier(score) {
  const n = Number(score);
  if (!Number.isFinite(n)) return 'unknown';
  if (n >= 1000) return 'high';
  if (n >= 100) return 'medium';
  return 'low';
}

function scoreTierLabel(tier) {
  if (tier === 'high') return 'hoch · mehr Potenzial';
  if (tier === 'medium') return 'mittel';
  if (tier === 'low') return 'niedrig · weniger Potenzial';
  return 'Score unbekannt';
}

function renderScoreSignal(score) {
  const whole = formatScoreWhole(score);
  const tier = scoreTier(score);
  const label = scoreTierLabel(tier);
  const tip = escapeHtml(`${whole} · ${label}`);
  return `<span class="score-signal score-signal--${tier} has-source-tip" data-tip="${tip}" title="${tip}" role="img" aria-label="Score ${tip}"></span>`;
}

function stampExportFilename() {
  const d = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  return `neotarget-marken-${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}.xlsx`;
}

function exportFilteredXlsx() {
  if (!state.rows.length) {
    showBanner('Keine Treffer zum Exportieren.', { error: true });
    return;
  }
  if (typeof XLSX === 'undefined') {
    showBanner('XLSX-Bibliothek nicht geladen. Bitte Seite neu laden.', { error: true });
    return;
  }

  const rows = state.rows.map((r) => ({
    'EVO-ID': text(r.evoid),
    Titel: text(r.title),
    Vorname: text(r.firstname),
    Nachname: text(r.lastname),
    Hauptfach: text(r.specialization),
    Zusatzfach: text(r.additionalspecialization),
    Ort: text(r.city),
    Brand: text(r.brandname),
    Wirkstoff: text(r.activeingredient),
    Score: (() => {
      const n = Number(r.score);
      return Number.isFinite(n) ? Math.round(n) : text(r.score);
    })(),
  }));

  const sheet = XLSX.utils.json_to_sheet(rows);
  const book = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(book, sheet, 'Marken');
  XLSX.writeFile(book, stampExportFilename());
  showBanner(`${rows.length} Treffer als XLSX exportiert.`);
  setTimeout(() => showBanner(''), 2500);
}

function renderTable() {
  buildRows();
  updateSortHeaders();
  syncBrandShortcutButtons();
  if (el.btnExportXlsx) el.btnExportXlsx.disabled = state.rows.length === 0;
  if (el.resultsSummary) {
    const brandLabel =
      state.brandOptions.find((b) => brandOptionKey(b) === state.brandFilter) ||
      findBrandOptionByBrandName(state.brandNameFilter) ||
      null;
    const brandText = brandLabel
      ? brandOptionLabel(brandLabel)
        : state.brandNameFilter
        ? state.brandNameFilter
        : 'alle Marken';
    el.resultsSummary.textContent = state.rows.length
      ? `${state.rows.length} Zeilen · Filter: ${brandText}`
      : `Keine Marken-Treffer · Filter: ${brandText}`;
  }
  if (!el.tbody) return;
  if (!state.rows.length) {
    el.tbody.innerHTML =
      '<tr><td colspan="7" class="empty">Keine Marken-Scores für den aktuellen Fokus/Filter.</td></tr>';
    return;
  }
  const openKey = text(state.openEvoid);
  el.tbody.innerHTML = state.rows
    .map((r) => {
      const id = escapeHtml(r.evoid);
      const lastname = escapeHtml(r.lastname || '–');
      const openClass = openKey && r.evoid === openKey ? ' is-open' : '';
      return `<tr class="doctor-row${openClass}" tabindex="0" data-evoid="${id}" title="Details anzeigen">
        <td class="cell-title">${escapeHtml(r.title || '')}</td>
        <td class="cell-firstname">${escapeHtml(r.firstname || '')}</td>
        <td class="cell-lastname"><button type="button" class="lastname-link" data-open-doctor="${id}">${lastname}</button></td>
        <td class="cell-specialty">${escapeHtml(r.specialization || '')}</td>
        <td class="cell-specialty">${escapeHtml(r.additionalspecialization || '')}</td>
        <td class="cell-city">${escapeHtml(r.city || '')}</td>
        <td class="cell-score">${renderScoreSignal(r.score)}</td>
      </tr>`;
    })
    .join('');
}

async function fetchDoctors() {
  const res = await fetch('/api/doctors', {
    headers: { Accept: 'application/json' },
    credentials: 'same-origin',
  });
  if (res.status === 401) {
    window.location.href = '/login';
    return [];
  }
  const data = await res.json();
  if (!res.ok || !data || data.success === false) {
    throw new Error((data && data.error) || 'Ärztedaten konnten nicht geladen werden.');
  }
  return Array.isArray(data.doctors) ? data.doctors : [];
}

async function fetchRelatedBatch(evoids) {
  const res = await fetch('/api/doctors/related', {
    method: 'POST',
    headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
    credentials: 'same-origin',
    body: JSON.stringify({ evoids }),
  });
  if (res.status === 401) {
    window.location.href = '/login';
    return [];
  }
  if (!res.ok) return [];
  const data = await res.json();
  if (!data || data.success === false) return [];
  return Array.isArray(data.doctors) ? data.doctors : [];
}

async function enrichBrandChunk(byId, chunk) {
  const rows = await fetchRelatedBatch(chunk);
  for (const row of rows) {
    const key = doctorKey(row);
    const doc = byId.get(key);
    if (!doc) continue;
    doc.brands = normalizeBrandEntries(row.brands);
  }
}

/**
 * Enrich related/brands from API. When a focus is prioritized (Curosurf→Poractant,
 * Envarsus→Tacrolimus), load that corpus first, then continue the rest.
 */
async function enrichAllBrands(doctors, { priorityFocusId = '', onPriorityReady = null } = {}) {
  const byId = new Map(doctors.map((d) => [doctorKey(d), d]));
  const ids = [...byId.keys()].filter(Boolean);
  let already = 0;
  for (const doc of doctors) {
    if (normalizeBrandEntries(doc.brands).length) already += 1;
  }
  const need = ids.filter((id) => !normalizeBrandEntries(byId.get(id).brands).length);
  if (!need.length) {
    setLoading(false);
    return [...byId.values()];
  }

  const priorityNeed = [];
  const restNeed = [];
  if (PRODUCT_FOCI[priorityFocusId]) {
    const prevFocus = state.productFocus;
    state.productFocus = priorityFocusId;
    for (const id of need) {
      const doc = byId.get(id);
      if (doc && matchesActiveProductFocus(doc)) priorityNeed.push(id);
      else restNeed.push(id);
    }
    state.productFocus = prevFocus;
  } else {
    restNeed.push(...need);
  }

  const total = need.length;
  let done = 0;
  let blocking = true;
  setLoading(true, 'Marken-Scores werden geladen…', `Fortschritt: 0 / ${total}`);

  function progressText() {
    return (
      `Fortschritt: ${Math.min(done, total)} / ${total}` +
      (already ? ` · ${already} bereits vorhanden` : '')
    );
  }

  async function runQueue(queue, label) {
    for (let i = 0; i < queue.length; i += RELATED_BATCH) {
      const chunk = queue.slice(i, i + RELATED_BATCH);
      await enrichBrandChunk(byId, chunk);
      done += chunk.length;
      if (blocking) {
        setLoading(true, label, progressText());
      } else {
        // Priority Potenzialanalyse already visible — don't re-block the page.
        showBanner(`${label} · ${progressText()}`);
      }
    }
  }

  if (priorityNeed.length) {
    await runQueue(priorityNeed, 'Marken-Scores (Fokus) werden geladen…');
    if (typeof onPriorityReady === 'function') {
      onPriorityReady([...byId.values()]);
      // Unblock UI once Curosurf/Envarsus Fokus scores are painted.
      setLoading(false);
      blocking = false;
    }
  }
  if (restNeed.length) {
    await runQueue(restNeed, 'Weitere Brand-Scores werden nachgeladen…');
  }
  setLoading(false);
  return [...byId.values()];
}

async function loadPage() {
  showBanner('');
  setLoading(true, 'Ärztedaten werden geladen…', 'Fortschritt: Corpus');
  try {
    const { brandHint, ingredientHint } = readBrandHintsFromUrl();
    const priorityFocusId = focusIdForBrandHint(brandHint, ingredientHint);
    if (priorityFocusId) {
      state.productFocus = priorityFocusId;
      try {
        sessionStorage.setItem('neotarget-product-focus', priorityFocusId);
      } catch {
        // ignore
      }
      syncProductFocusUi();
    }

    const doctors = await fetchDoctors();
    state.doctors = doctors;

    const paintShortcutScores = () => {
      applyDefaultBrandFilter();
      renderTable();
      const focusCount = state.doctors.filter((d) => matchesActiveProductFocus(d)).length;
      const withBrands = state.doctors.filter(
        (d) => matchesActiveProductFocus(d) && normalizeBrandEntries(d.brands).length
      ).length;
      showBanner(
        withBrands
          ? `${withBrands} / ${focusCount} Fokus-HCPs mit Brand-Scores (API) · Rest wird nachgeladen…`
          : 'Fokus geladen — warte auf Brand-Scores…'
      );
    };

    state.doctors = await enrichAllBrands(doctors, {
      priorityFocusId,
      onPriorityReady: priorityFocusId ? paintShortcutScores : null,
    });
    applyDefaultBrandFilter();
    renderTable();
    const withBrands = state.doctors.filter((d) => normalizeBrandEntries(d.brands).length)
      .length;
    showBanner(
      withBrands
        ? `${withBrands} HCPs mit Brand-Scores geladen.`
        : 'Keine Brand-Scores im aktuellen Corpus.',
      { error: withBrands === 0 }
    );
  } catch (err) {
    setLoading(false);
    state.doctors = [];
    state.rows = [];
    renderTable();
    showBanner(err.message || 'Laden fehlgeschlagen.', { error: true });
  }
}

function bindEvents() {
  try {
    const storedFocus = sessionStorage.getItem('neotarget-product-focus');
    if (PRODUCT_FOCI[storedFocus]) state.productFocus = storedFocus;
  } catch {
    // ignore
  }
  // Deep-link CTAs win over a stale session focus (Curosurf → Poractant).
  const { brandHint, ingredientHint } = readBrandHintsFromUrl();
  const hintFocus = focusIdForBrandHint(brandHint, ingredientHint);
  if (hintFocus) state.productFocus = hintFocus;
  syncProductFocusUi();
  initDoctorDetailModule();
  Detail.bindChrome();

  const header = document.querySelector('.site-header');
  if (header) {
    header.addEventListener('click', (event) => {
      const btn =
        event.target && event.target.closest
          ? event.target.closest('[data-product-focus]')
          : null;
      if (!btn || !header.contains(btn)) return;
      event.preventDefault();
      setProductFocus(btn.getAttribute('data-product-focus'));
    });
  }

  if (el.brandFilter) {
    el.brandFilter.addEventListener('change', () => {
      state.brandFilter = el.brandFilter.value || '';
      const selected =
        state.brandOptions.find((b) => brandOptionKey(b) === state.brandFilter) || null;
      state.brandNameFilter = selected ? text(selected.brandname).trim() : '';
      syncBrandShortcutButtons();
      syncMarkenUrl();
      renderTable();
    });
  }

  const onEnvarsusClick = (event) => {
    event.preventDefault();
    applyEnvarsusBrandFilter({ render: true });
  };
  if (el.btnEnvarsusFilter) {
    el.btnEnvarsusFilter.addEventListener('click', onEnvarsusClick);
  }
  if (el.btnEnvarsusMarken) {
    el.btnEnvarsusMarken.addEventListener('click', onEnvarsusClick);
  }
  const onCurosurfClick = (event) => {
    event.preventDefault();
    applyCurosurfBrandFilter({ render: true });
  };
  if (el.btnCurosurfFilter) {
    el.btnCurosurfFilter.addEventListener('click', onCurosurfClick);
  }
  if (el.btnCurosurfMarken) {
    el.btnCurosurfMarken.addEventListener('click', onCurosurfClick);
  }
  if (el.btnExportXlsx) {
    el.btnExportXlsx.addEventListener('click', exportFilteredXlsx);
  }

  if (el.table) {
    el.table.querySelectorAll('th[data-sort]').forEach((th) => {
      th.style.cursor = 'pointer';
      th.addEventListener('click', () => {
        const key = th.getAttribute('data-sort');
        if (!key) return;
        if (state.sortKey === key) {
          state.sortDir = state.sortDir === 'asc' ? 'desc' : 'asc';
        } else {
          state.sortKey = key;
          state.sortDir = key === 'score' ? 'desc' : 'asc';
        }
        renderTable();
      });
    });
  }

  if (el.tbody) {
    el.tbody.addEventListener('click', (event) => {
      const target = event.target;
      if (!target || !target.closest) return;
      const openBtn = target.closest('[data-open-doctor]');
      const row = target.closest('tr.doctor-row');
      const key =
        (openBtn && openBtn.getAttribute('data-open-doctor')) ||
        (row && row.getAttribute('data-evoid')) ||
        '';
      if (!key) return;
      event.preventDefault();
      const doc = findDoctorByEvoid(key);
      if (doc) openDoctorDetail(doc);
    });
    el.tbody.addEventListener('keydown', (event) => {
      if (event.key !== 'Enter' && event.key !== ' ') return;
      const row = event.target && event.target.closest
        ? event.target.closest('tr.doctor-row')
        : null;
      if (!row) return;
      event.preventDefault();
      const doc = findDoctorByEvoid(row.getAttribute('data-evoid'));
      if (doc) openDoctorDetail(doc);
    });
  }

  if (el.btnLogout) {
    el.btnLogout.addEventListener('click', async () => {
      try {
        await fetch('/api/logout', { method: 'POST', credentials: 'same-origin' });
      } catch {
        // still redirect
      }
      window.location.href = '/login';
    });
  }
}

bindEvents();
loadPage();
