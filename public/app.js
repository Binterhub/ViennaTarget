'use strict';

/** Zusatzfach filter value for Poractant alfa. */
const FOCUS_ZUSATZFACH = 'Neonatologie und Pädiatrische Intensivmedizin';
/** Visible product focus labels in the UI (not the raw specialty strings). */
const PRODUCT_FOCI = {
  poractant: {
    id: 'poractant',
    label: 'Fokus: Poractant alfa',
  },
  tacrolimus: {
    id: 'tacrolimus',
    label: 'Fokus: Tacrolimus',
  },
};
/** Default product focus after login. */
const DEFAULT_PRODUCT_FOCUS = 'tacrolimus';
const FOCUS_LABEL = PRODUCT_FOCI.tacrolimus.label;
/** Official BASG/AGES Arzneispezialitätenregister Fachinformation (Curosurf / Poractant alfa). */
const PRODUKTINFO_FACHINFO_URL =
  'https://medikamente.basg.gv.at/documents/1-20927__DOTC_FACH_INFO.pdf';

// Live API spelling; also accept earlier typo variant in UI matching.
const FOCUS_ZUSATZFACH_ALIASES = [
  FOCUS_ZUSATZFACH,
  'Neonatologie und pädriatrische Intensivmedizin',
  'Neonatologie und pädiatrische Intensivmedizin',
];

/** Tacrolimus Zusatzfach OR-match — exact ÖÄK names. */
const TACROLIMUS_ZUSATZFACH = ['Gastroenterologie und Hepatologie', 'Nephrologie'];

const state = {
  doctors: [],
  fields: { postalCode: false, gender: false, postalKey: null, genderKey: null },
  filtered: [],
  sortKey: 'hindex',
  sortDir: 'desc',
  page: 1,
  pageSize: 50,
  chart: null,
  chartExpanded: false,
  fetchedAt: null,
  focus: FOCUS_ZUSATZFACH,
  /** Active product focus: tacrolimus (default after login) | poractant */
  productFocus: DEFAULT_PRODUCT_FOCUS,
  focusOnly: true,
  openEvoid: null,
  /** When h-Index presence filter is on: { sortKey, sortDir } to restore later. */
  sortBeforeHindex: null,
};

const el = {
  banner: document.getElementById('banner'),
  chart: document.getElementById('city-chart'),
  chartWrap: document.getElementById('chart-wrap'),
  chartToggle: document.getElementById('chart-toggle'),
  chartToggleHint: document.getElementById('chart-toggle-hint'),
  filterName: document.getElementById('filter-name'),
  filterEvoid: document.getElementById('filter-evoid'),
  filterPostal: document.getElementById('filter-postal'),
  filterGender: document.getElementById('filter-gender'),
  filterCity: document.getElementById('filter-city'),
  fieldPostal: document.getElementById('field-postal'),
  fieldGender: document.getElementById('field-gender'),
  thPostal: document.getElementById('th-postal'),
  thZusatzfach: document.getElementById('th-zusatzfach'),
  thCity: document.getElementById('th-city'),
  thHindex: document.getElementById('th-hindex'),
  btnReset: document.getElementById('btn-reset'),
  moreFiltersToggle: document.getElementById('more-filters-toggle'),
  moreFiltersPanel: document.getElementById('more-filters-panel'),
  moreFiltersHint: document.getElementById('more-filters-hint'),
  focusNote: document.getElementById('focus-note'),
  productFocusButtons: () =>
    Array.from(document.querySelectorAll('[data-product-focus]')),
  presenceChecks: () =>
    Array.from(document.querySelectorAll('input[name="presence"][type="checkbox"]')),
  btnLogout: document.getElementById('btn-logout'),
  btnProduktinfo: document.getElementById('btn-produktinfo'),
  btnExportXlsx: document.getElementById('btn-export-xlsx'),
  lastUpdated: document.getElementById('last-updated'),
  resultsSummary: document.getElementById('results-summary'),
  pageSize: document.getElementById('page-size'),
  tbody: document.getElementById('doctors-body'),
  pagePrev: document.getElementById('page-prev'),
  pageNext: document.getElementById('page-next'),
  pageInfo: document.getElementById('page-info'),
  loadingPanel: document.getElementById('loading-panel'),
  loadingTitle: document.getElementById('loading-title'),
  loadingElapsed: document.getElementById('loading-elapsed'),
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
};

/** Shared person-detail module (loaded before this script). */
const Detail = window.NeoTargetDoctorDetail;
if (!Detail) {
  throw new Error('NeoTargetDoctorDetail missing — load /doctor-detail.js before app.js');
}

function openDoctorDetail(doc) {
  return Detail.open(doc);
}
function closeDoctorDetail() {
  return Detail.close();
}
function ensureRelatedForEvoids(evoids, opts) {
  return Detail.ensureRelatedForEvoids(evoids, opts);
}
function ensureFffPresenceForDoctors(docs) {
  return Detail.ensureFffPresenceForDoctors(docs);
}
function doctorHasFwfFunding(doc) {
  return Detail.doctorHasFwfFunding(doc);
}
function renderHindexStar(hIndex) {
  return Detail.renderHindexStar(hIndex);
}
function socialIconFromUrl(url) {
  return Detail.socialIconFromUrl(url);
}

function doctorKey(doc) {
  return text(doc && doc.evoid);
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
      const apply = (doc) => {
        if (!doc || doctorKey(doc) !== key) return;
        if (patch.brands) doc.brands = patch.brands;
      };
      state.doctors.forEach(apply);
      state.filtered.forEach(apply);
    },
  });
}



let loadingTimer = null;
let loadingStartedAt = 0;

function setLoading(active, { refresh = false } = {}) {
  if (!el.loadingPanel) return;
  if (loadingTimer) {
    clearInterval(loadingTimer);
    loadingTimer = null;
  }
  if (!active) {
    el.loadingPanel.hidden = true;
    if (el.btnExportXlsx) el.btnExportXlsx.disabled = state.filtered.length === 0;
    return;
  }

  loadingStartedAt = Date.now();
  el.loadingPanel.hidden = false;
  if (el.loadingTitle) {
    el.loadingTitle.textContent = refresh
      ? 'Ärztedaten werden aktualisiert…'
      : 'Ärztedaten werden geladen…';
  }
  if (el.loadingElapsed) el.loadingElapsed.textContent = 'Laufzeit: 0 s';
  if (el.btnExportXlsx) el.btnExportXlsx.disabled = true;

  loadingTimer = setInterval(() => {
    const secs = Math.floor((Date.now() - loadingStartedAt) / 1000);
    if (el.loadingElapsed) {
      el.loadingElapsed.textContent =
        secs < 25
          ? `Laufzeit: ${secs} s`
          : `Laufzeit: ${secs} s — großer Abruf, bitte weiter warten`;
    }
  }, 1000);
}

let bannerHideTimer = null;

function showBanner(message, type = 'warn', { autoHideMs = 0 } = {}) {
  if (bannerHideTimer) {
    clearTimeout(bannerHideTimer);
    bannerHideTimer = null;
  }
  if (!message) {
    el.banner.hidden = true;
    el.banner.textContent = '';
    el.banner.className = 'banner';
    return;
  }
  el.banner.hidden = false;
  el.banner.textContent = message;
  const typeClass =
    type === 'error' ? 'error' : type === 'info' ? 'info' : type === 'loading' ? 'loading' : '';
  el.banner.className = `banner ${typeClass}`.trim();
  if (autoHideMs > 0) {
    bannerHideTimer = setTimeout(() => {
      bannerHideTimer = null;
      showBanner('');
    }, autoHideMs);
  }
}

function text(value) {
  if (value === null || value === undefined) return '';
  return String(value);
}

/** Friendly labels for leftover API keys shown in the detail pane. */
function labelForExtraField(key) {
  const k = text(key).toLocaleLowerCase('en-US');
  if (k === 'workstation' || k === 'dienstort') return 'DIENSTORT';
  return text(key);
}

function normalize(value) {
  return text(value).trim().toLocaleLowerCase('de-AT');
}

function compareDe(a, b) {
  return text(a).localeCompare(text(b), 'de', { sensitivity: 'base', numeric: true });
}

function getPostal(doc) {
  const key = state.fields.postalKey;
  if (key && Object.prototype.hasOwnProperty.call(doc, key)) return doc[key];
  return '';
}

function getGender(doc) {
  const key = state.fields.genderKey;
  if (key && Object.prototype.hasOwnProperty.call(doc, key)) return doc[key];
  return '';
}

function uniqueSorted(values) {
  const set = new Set();
  for (const v of values) {
    const t = text(v).trim();
    if (t) set.add(t);
  }
  return Array.from(set).sort(compareDe);
}

function fillSelect(select, options, { keepSelection = true, preferSelected = [] } = {}) {
  const previous = keepSelection
    ? new Set(Array.from(select.selectedOptions).map((o) => o.value))
    : new Set(preferSelected);
  select.innerHTML = '';
  for (const opt of options) {
    const option = document.createElement('option');
    option.value = opt;
    option.textContent = opt;
    if (previous.has(opt)) option.selected = true;
    select.appendChild(option);
  }
}

function selectedValues(select) {
  return Array.from(select.selectedOptions).map((o) => o.value);
}

function focusAliasNorms() {
  return FOCUS_ZUSATZFACH_ALIASES.map((s) => normalize(s));
}

function hasFocusZusatzfach(doc) {
  const raw = text(doc.additionalspecialization);
  if (!raw) return false;
  const aliases = focusAliasNorms();
  // Field may contain comma-separated values (OR semantics upstream).
  // Match exact focus / aliases — never match shorter unrelated Zusatzfächer.
  return raw
    .split(',')
    .map((part) => normalize(part))
    .some((part) => aliases.some((focus) => part === focus || part.includes(focus)));
}

function hasTacrolimusZusatzfach(doc) {
  const raw = text(doc.additionalspecialization);
  if (!raw) return false;
  const targets = TACROLIMUS_ZUSATZFACH.map((s) => normalize(s));
  return raw
    .split(',')
    .map((part) => normalize(part))
    .some((part) => targets.some((target) => part === target || part.includes(target)));
}

function hasTacrolimusHauptfach(doc) {
  const raw = normalize(doc.specialization);
  return Boolean(raw) && raw.includes('viszeralchirurgie');
}

function matchesTacrolimusFocus(doc) {
  return hasTacrolimusZusatzfach(doc) || hasTacrolimusHauptfach(doc);
}

function matchesActiveProductFocus(doc) {
  if (state.productFocus === 'tacrolimus') return matchesTacrolimusFocus(doc);
  return hasFocusZusatzfach(doc);
}

function activeProductFocusMeta() {
  return PRODUCT_FOCI[state.productFocus] || PRODUCT_FOCI[DEFAULT_PRODUCT_FOCUS];
}

function countFocusDoctors() {
  return state.doctors.filter(matchesActiveProductFocus).length;
}

function syncProductFocusUi() {
  const meta = activeProductFocusMeta();
  el.productFocusButtons().forEach((btn) => {
    const active = btn.getAttribute('data-product-focus') === meta.id;
    btn.classList.toggle('is-active', active);
    btn.setAttribute('aria-pressed', active ? 'true' : 'false');
  });
  if (el.focusNote) {
    el.focusNote.innerHTML = `Aktiv: <strong>${escapeHtml(meta.label)}</strong>`;
  }
  document.title = `EvoEdge – ${meta.label}`;
}

function setProductFocus(focusId, { refresh = true } = {}) {
  const next = PRODUCT_FOCI[focusId] ? focusId : DEFAULT_PRODUCT_FOCUS;
  if (state.productFocus === next) {
    syncProductFocusUi();
    if (refresh) refreshView();
    return;
  }
  state.productFocus = next;
  try {
    sessionStorage.setItem('neotarget-product-focus', next);
  } catch {
    // sessionStorage may be unavailable
  }
  state.focusOnly = true;
  state.page = 1;
  // Ort filters are focus-specific; clear so switching products doesn't leave an empty list.
  if (el.filterCity) {
    el.filterCity.value = '';
    el.filterCity.dataset.exact = '';
  }
  try {
    closeDoctorDetail();
  } catch {
    // Focus switch must still refilter even if the detail pane fails to close.
  }
  syncProductFocusUi();
  if (refresh) {
    refreshView();
    const focusLabel = activeProductFocusMeta().label;
    const n = state.filtered.length;
    showBanner(
      n
        ? `${n} Treffer für „${focusLabel}“.`
        : `Keine Treffer für „${focusLabel}“ in den geladenen Daten.`,
      n ? 'info' : 'warn',
      { autoHideMs: 5000 }
    );
  }
}

function applyOptionalFields() {
  const showPostal = Boolean(state.fields.postalCode);
  const showGender = Boolean(state.fields.gender);
  el.thPostal.hidden = !showPostal;

  el.filterPostal.disabled = !showPostal;
  el.filterPostal.title = showPostal
    ? ''
    : 'Nicht in den aktuellen Daten verfügbar';
  el.fieldPostal.classList.toggle('field-disabled', !showPostal);
  if (!showPostal) el.filterPostal.value = '';

  el.filterGender.disabled = !showGender;
  el.filterGender.title = showGender
    ? ''
    : 'Nicht in den aktuellen Daten verfügbar';
  el.fieldGender.classList.toggle('field-disabled', !showGender);

  if (showGender) {
    const genders = uniqueSorted(state.doctors.map(getGender));
    const current = el.filterGender.value;
    el.filterGender.innerHTML = '<option value="">Alle</option>';
    for (const g of genders) {
      const option = document.createElement('option');
      option.value = g;
      option.textContent = g;
      el.filterGender.appendChild(option);
    }
    if (genders.includes(current)) el.filterGender.value = current;
  } else {
    el.filterGender.innerHTML = '<option value="">–</option>';
  }
}

function populateFilterOptions({ applyFocusDefault = false } = {}) {
  if (applyFocusDefault) state.focusOnly = true;
  applyOptionalFields();
}

function selectFocusZusatzfach() {
  state.focusOnly = true;
  if (!PRODUCT_FOCI[state.productFocus]) state.productFocus = DEFAULT_PRODUCT_FOCUS;
  syncProductFocusUi();
}

function matchesFilters(doc) {
  const nameQ = normalize(el.filterName.value);
  if (nameQ) {
    // Name search also matches title (Prof/Doz/Prim/Ing/MR, …) — case-insensitive substring.
    const full = `${normalize(doc.firstname)} ${normalize(doc.lastname)}`;
    const reverse = `${normalize(doc.lastname)} ${normalize(doc.firstname)}`;
    if (
      !full.includes(nameQ) &&
      !reverse.includes(nameQ) &&
      !normalize(doc.firstname).includes(nameQ) &&
      !normalize(doc.lastname).includes(nameQ) &&
      !normalize(doc.title).includes(nameQ)
    ) {
      return false;
    }
  }

  const evoidQ = normalize(el.filterEvoid.value);
  if (evoidQ && !normalize(doc.evoid).includes(evoidQ)) return false;

  if (state.fields.postalCode) {
    const postalQ = normalize(el.filterPostal.value);
    if (postalQ && !normalize(getPostal(doc)).includes(postalQ)) return false;
  }

  if (state.fields.gender) {
    const genderQ = el.filterGender.value;
    if (genderQ && text(getGender(doc)) !== genderQ) return false;
  }

  const cityQ = normalize(el.filterCity.value);
  if (cityQ) {
    const city = normalize(doc.city);
    if (cityQ === normalize('(ohne Angabe)')) {
      if (city) return false;
    } else if (el.filterCity.dataset.exact === '1') {
      // Chart-bar clicks use exact Ort match (avoid Wien → Wiener Neustadt).
      if (city !== cityQ) return false;
    } else if (!city.includes(cityQ)) {
      return false;
    }
  }

  if (state.focusOnly && !matchesActiveProductFocus(doc)) return false;

  const selectedPresence = getSelectedPresenceFilters();
  if (selectedPresence.length > 0) {
    // OR across selected presence signals; AND with other filters above.
    if (!selectedPresence.some((key) => doctorHasPresence(doc, key))) return false;
  }

  return true;
}

function getSelectedPresenceFilters() {
  return el
    .presenceChecks()
    .filter((input) => input.checked)
    .map((input) => input.value);
}


function doctorHasPresence(doc, kind) {
  return Detail.doctorHasPresence(doc, kind);
}


/** Title “power” ranks — lower number = higher power (Prim. first). */
const TITLE_POWER_RANKS = [
  { rank: 1, re: /\bprim\.?\b/ },
  { rank: 2, re: /\buniv\.?\s*-?\s*prof\.?\b/ },
  { rank: 3, re: /\bassoz\.?\s*-?\s*prof\.?\b/ },
  { rank: 4, re: /\buniv\.?\s*-?\s*doz\.?\b/ },
  { rank: 5, re: /\boa\b/ },
  { rank: 6, re: /\boä\b|\boae\b/ },
  { rank: 7, re: /\bpriv\.?\s*-?\s*doz\.?\b/ },
  { rank: 8, re: /\bass\.?\s*-?\s*prof\.?\b/ },
  { rank: 9, re: /\bprof\.?\b/ },
  { rank: 10, re: /\bfa\b/ },
  { rank: 11, re: /\bfä\b|\bfae\b/ },
  { rank: 12, re: /\buniv\.?\s*-?\s*ass\.?\b/ },
  { rank: 13, re: /\bddr\.?\b/ },
  { rank: 14, re: /\bdr\.?\b/ },
  { rank: 15, re: /\bmudr\.?\b/ },
  { rank: 16, re: /\bmag\.?\b/ },
];

function normalizeTitleForRank(value) {
  return text(value)
    .toLocaleLowerCase('de-AT')
    .normalize('NFKC')
    .replace(/ä/g, 'ae')
    .replace(/ö/g, 'oe')
    .replace(/ü/g, 'ue')
    .replace(/ß/g, 'ss')
    .replace(/[–—−]/g, '-')
    .replace(/[._/]+/g, '.')
    .replace(/\s+/g, ' ')
    .trim();
}

function titlePowerRank(title) {
  const normalized = normalizeTitleForRank(title);
  if (!normalized) return 999;
  let best = 999;
  for (const { rank, re } of TITLE_POWER_RANKS) {
    if (rank >= best) continue;
    if (re.test(normalized)) best = rank;
  }
  return best;
}

function sortValue(doc, key) {
  if (key === 'postal') return getPostal(doc);
  return doc[key];
}

function hindexNumber(doc) {
  return Detail.hindexNumber(doc);
}

function isHindexFilterActive() {
  return getSelectedPresenceFilters().includes('hindex');
}

function syncHindexColumnMode() {
  const active = isHindexFilterActive();
  if (el.thZusatzfach) el.thZusatzfach.hidden = active;
  if (el.thCity) el.thCity.hidden = active;
  if (el.thHindex) el.thHindex.hidden = !active;

  if (active) {
    // Entering h-Index mode: remember prior sort and switch to numeric desc once.
    if (!state.sortBeforeHindex) {
      state.sortBeforeHindex = { sortKey: state.sortKey, sortDir: state.sortDir };
      state.sortKey = 'hindex';
      state.sortDir = 'desc';
    }
  } else if (state.sortBeforeHindex) {
    state.sortKey = state.sortBeforeHindex.sortKey;
    state.sortDir = state.sortBeforeHindex.sortDir;
    state.sortBeforeHindex = null;
  }
  updateSortHeaders();
}

function sortDoctors(list) {
  const { sortKey, sortDir } = state;
  const dir = sortDir === 'asc' ? 1 : -1;
  return list.slice().sort((a, b) => {
    let cmp;
    if (sortKey === 'title') {
      // asc = highest power first (Prim. → … → Mag.)
      cmp = titlePowerRank(a.title) - titlePowerRank(b.title);
      if (cmp === 0) cmp = compareDe(a.title, b.title);
    } else if (sortKey === 'hindex') {
      const na = hindexNumber(a);
      const nb = hindexNumber(b);
      // Missing h-Index always last, whether asc or desc (highest-first default).
      if (na == null && nb == null) cmp = 0;
      else if (na == null) return 1;
      else if (nb == null) return -1;
      else cmp = na - nb;
    } else {
      cmp = compareDe(sortValue(a, sortKey), sortValue(b, sortKey));
    }
    if (cmp === 0 && sortKey === 'lastname') {
      cmp = compareDe(a.firstname, b.firstname);
    }
    if (cmp === 0) {
      cmp = compareDe(a.lastname, b.lastname);
    }
    if (cmp === 0) {
      cmp = compareDe(a.evoid, b.evoid);
    }
    return cmp * dir;
  });
}

/** Max places shown in the graphical Orts ranking. */
const CITY_RANKING_TOP_N = 10;

function rankCities(list, { limit = null } = {}) {
  const counts = new Map();
  for (const d of list) {
    const s = text(d.city).trim() || '(ohne Angabe)';
    counts.set(s, (counts.get(s) || 0) + 1);
  }
  const ranked = Array.from(counts.entries()).sort((a, b) => b[1] - a[1] || compareDe(a[0], b[0]));
  if (limit == null || !(limit > 0)) return ranked;
  return ranked.slice(0, limit);
}

/** Draw HCP counts at the end of each horizontal bar. */
const hcpCountLabelsPlugin = {
  id: 'hcpCountLabels',
  afterDatasetsDraw(chart) {
    const { ctx } = chart;
    const meta = chart.getDatasetMeta(0);
    if (!meta || !meta.data) return;
    ctx.save();
    const expanded = chart.canvas?.closest?.('.chart-wrap')?.classList.contains('is-expanded');
    const fontSize = expanded ? 13 : 10;
    ctx.fillStyle = '#063d3c';
    ctx.font = `600 ${fontSize}px "DM Sans", "Segoe UI", sans-serif`;
    ctx.textBaseline = 'middle';
    meta.data.forEach((bar, i) => {
      const value = chart.data.datasets[0].data[i];
      if (value == null) return;
      const label = String(value);
      const x = Math.min(bar.x + 6, chart.chartArea.right - ctx.measureText(label).width - 2);
      ctx.textAlign = 'left';
      ctx.fillText(label, x, bar.y);
    });
    ctx.restore();
  },
};

function chartPixelHeight(rowCount, expanded) {
  if (!expanded) return 72;
  const rows = Math.max(rowCount, 1);
  // More vertical room per Ort so expanded ranking is easier to scan/click.
  return Math.max(260, rows * 40 + 36);
}

function applyChartCanvasHeight(rowCount) {
  if (!el.chart) return;
  const h = chartPixelHeight(rowCount, state.chartExpanded);
  el.chart.style.height = `${h}px`;
  el.chart.height = h;
}

function selectOnlyCity(cityLabel) {
  el.filterCity.value = cityLabel || '';
  el.filterCity.dataset.exact = cityLabel ? '1' : '';
}

function filterByCityFromChart(cityLabel) {
  if (!cityLabel) return;
  selectOnlyCity(cityLabel);
  state.sortKey = 'lastname';
  state.sortDir = 'asc';
  state.page = 1;
  updateSortHeaders();
  refreshView();
  showBanner(
    cityLabel === '(ohne Angabe)'
      ? 'Gefiltert: Ort ohne Angabe · sortiert nach Nachname.'
      : `Gefiltert: Ort „${cityLabel}“ · sortiert nach Nachname.`,
    'info'
  );
  setTimeout(() => showBanner(''), 2800);
  const results = document.querySelector('.results');
  if (results) results.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

function chartBarMetrics(expanded) {
  if (expanded) {
    return {
      barPercentage: 0.72,
      categoryPercentage: 0.78,
      maxBarThickness: 28,
      tickFont: 13,
      valuePadRight: 32,
      labelMax: 32,
    };
  }
  return {
    barPercentage: 0.45,
    categoryPercentage: 0.65,
    maxBarThickness: 8,
    tickFont: 10,
    valuePadRight: 22,
    labelMax: 22,
  };
}

function applyChartExpandedUi() {
  const expanded = Boolean(state.chartExpanded);
  if (el.chartWrap) el.chartWrap.classList.toggle('is-expanded', expanded);
  if (el.chartToggle) el.chartToggle.setAttribute('aria-expanded', expanded ? 'true' : 'false');
  if (el.chartToggleHint) el.chartToggleHint.textContent = expanded ? 'Zuklappen' : 'Aufklappen';
}

function applyChartScaleFonts(metrics) {
  if (!state.chart?.options?.scales) return;
  const max = metrics.labelMax;
  state.chart.options.layout.padding.right = metrics.valuePadRight;
  state.chart.options.scales.x.ticks.font = { size: metrics.tickFont };
  state.chart.options.scales.y.ticks.font = { size: metrics.tickFont };
  state.chart.options.scales.y.ticks.callback = function truncatedLabel(value) {
    const label = this.getLabelForValue(value);
    return label.length > max ? `${label.slice(0, max - 1)}…` : label;
  };
}

function syncChartBarMetrics() {
  if (!state.chart) return;
  const metrics = chartBarMetrics(state.chartExpanded);
  const ds = state.chart.data.datasets[0];
  ds.barPercentage = metrics.barPercentage;
  ds.categoryPercentage = metrics.categoryPercentage;
  ds.maxBarThickness = metrics.maxBarThickness;
  state.chart.options.maintainAspectRatio = false;
  applyChartScaleFonts(metrics);
  const rowCount = state.chart.data.labels?.length || 0;
  applyChartCanvasHeight(rowCount);
  state.chart.update();
  requestAnimationFrame(() => {
    if (state.chart) state.chart.resize();
  });
}

function setChartExpanded(expanded) {
  state.chartExpanded = Boolean(expanded);
  applyChartExpandedUi();
  syncChartBarMetrics();
}

function toggleChartExpanded() {
  setChartExpanded(!state.chartExpanded);
}

function renderChart(list) {
  const ranked = rankCities(list, { limit: CITY_RANKING_TOP_N });
  const labels = ranked.map(([name]) => name);
  const values = ranked.map(([, count]) => count);

  const metrics = chartBarMetrics(state.chartExpanded);
  applyChartExpandedUi();
  applyChartCanvasHeight(labels.length);

  if (state.chart) {
    state.chart.data.labels = labels;
    state.chart.data.datasets[0].data = values;
    state.chart.data.datasets[0].barPercentage = metrics.barPercentage;
    state.chart.data.datasets[0].categoryPercentage = metrics.categoryPercentage;
    state.chart.data.datasets[0].maxBarThickness = metrics.maxBarThickness;
    state.chart.options.maintainAspectRatio = false;
    applyChartScaleFonts(metrics);
    state.chart.update();
    requestAnimationFrame(() => {
      if (state.chart) state.chart.resize();
    });
    return;
  }

  if (typeof Chart === 'undefined' || !el.chart) return;

  state.chart = new Chart(el.chart, {
    type: 'bar',
    data: {
      labels,
      datasets: [
        {
          label: 'HCPs',
          data: values,
          backgroundColor: '#0a5c5a',
          borderRadius: 2,
          barPercentage: metrics.barPercentage,
          categoryPercentage: metrics.categoryPercentage,
          maxBarThickness: metrics.maxBarThickness,
        },
      ],
    },
    options: {
      indexAxis: 'y',
      responsive: true,
      maintainAspectRatio: false,
      layout: {
        padding: { top: 4, right: metrics.valuePadRight, bottom: 4, left: 0 },
      },
      onHover(event, elements) {
        const canvas = event?.native?.target || el.chart;
        if (canvas && canvas.style) {
          canvas.style.cursor = elements && elements.length ? 'pointer' : 'default';
        }
      },
      onClick(_event, elements, chart) {
        if (!elements || !elements.length) return;
        const index = elements[0].index;
        const label = chart.data.labels[index];
        filterByCityFromChart(label);
      },
      plugins: {
        legend: { display: false },
        tooltip: {
          callbacks: {
            title(items) {
              return items[0]?.label || '';
            },
            label(item) {
              const n = item.parsed?.x ?? item.raw;
              return `${n} HCP${n === 1 ? '' : 's'}`;
            },
            afterBody() {
              return 'Klicken zum Filtern nach Ort';
            },
          },
        },
      },
      scales: {
        x: {
          beginAtZero: true,
          ticks: { precision: 0, font: { size: metrics.tickFont } },
          grid: { color: '#dce8e6' },
        },
        y: {
          ticks: {
            autoSkip: false,
            font: { size: metrics.tickFont },
            callback(value) {
              const label = this.getLabelForValue(value);
              const max = metrics.labelMax;
              return label.length > max ? `${label.slice(0, max - 1)}…` : label;
            },
          },
          grid: { display: false },
        },
      },
    },
    plugins: [hcpCountLabelsPlugin],
  });
}

function formatUpdated(iso) {
  if (!iso) return 'Letzte Aktualisierung: –';
  try {
    const d = new Date(iso);
    return `Letzte Aktualisierung: ${d.toLocaleString('de-AT')}`;
  } catch {
    return `Letzte Aktualisierung: ${iso}`;
  }
}

function stampExportFilename() {
  const d = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  return `neotarget-aerzte-${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}.xlsx`;
}

function exportFilteredXlsx() {
  if (!state.filtered.length) {
    showBanner('Keine Treffer zum Exportieren.', 'warn');
    return;
  }
  if (typeof XLSX === 'undefined') {
    showBanner('XLSX-Bibliothek nicht geladen. Bitte Seite neu laden.', 'error');
    return;
  }

  const rows = state.filtered.map((d) => {
    const row = {
      'EVO-ID': text(d.evoid),
      Titel: text(d.title),
      Vorname: text(d.firstname),
      Nachname: text(d.lastname),
      Hauptfach: text(d.specialization),
      Zusatzfach: text(d.additionalspecialization),
      Ort: text(d.city),
      DIENSTORT: text(d.workstation),
      Land: text(d.country),
      SV: text(d.expertwitness),
      'SV-ID': text(d.expertwitnessid),
      Alter: (() => {
        const age = ageFromBirthYear(d);
        return age == null ? '' : age;
      })(),
    };
    if (state.fields.postalCode) {
      row.Postleitzahl = text(getPostal(d));
    }
    if (state.fields.gender) {
      row.Geschlecht = text(getGender(d));
    }
    return row;
  });

  const sheet = XLSX.utils.json_to_sheet(rows);
  const book = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(book, sheet, 'Aerzte');
  XLSX.writeFile(book, stampExportFilename());
  showBanner(`${rows.length} Treffer als XLSX exportiert.`, 'info');
  setTimeout(() => showBanner(''), 2500);
}



function markOpenDoctorRow() {
  if (!el.tbody) return;
  const openKey = text(state.openEvoid);
  el.tbody.querySelectorAll('tr.doctor-row').forEach((row) => {
    row.classList.toggle('is-open', Boolean(openKey) && row.getAttribute('data-evoid') === openKey);
  });
}


function findDoctorByEvoid(evoid) {
  const key = text(evoid);
  if (!key) return null;
  return (
    state.filtered.find((d) => doctorKey(d) === key) ||
    state.doctors.find((d) => doctorKey(d) === key) ||
    null
  );
}

function renderTable() {
  const total = state.filtered.length;
  const pages = Math.max(1, Math.ceil(total / state.pageSize));
  if (state.page > pages) state.page = pages;
  if (state.page < 1) state.page = 1;

  const start = (state.page - 1) * state.pageSize;
  const pageRows = state.filtered.slice(start, start + state.pageSize);

  // Enrich only the current page (includeRelatedData) — fire-and-forget; detail force-fetches.
  const pageEvoids = pageRows.map((d) => doctorKey(d)).filter(Boolean);
  if (pageEvoids.length) {
    ensureRelatedForEvoids(pageEvoids).then(() => {
      Detail.syncOpenRelatedIfOnPage(pageEvoids);
    });
  }

  el.resultsSummary.textContent =
    total === 0
      ? 'Keine Treffer für die aktuellen Filter.'
      : `Zeige ${start + 1}–${start + pageRows.length} von ${total} Treffern`;

  if (el.btnExportXlsx) {
    el.btnExportXlsx.disabled = total === 0;
  }

  el.pageInfo.textContent = `Seite ${state.page} von ${pages}`;
  el.pagePrev.disabled = state.page <= 1;
  el.pageNext.disabled = state.page >= pages;

  const hindexMode = isHindexFilterActive();
  // Title + Vorname + Nachname + Hauptfach + (h-Index | Zusatzfach+Ort) + optional PLZ
  const colCount = 4 + (hindexMode ? 1 : 2) + (state.fields.postalCode ? 1 : 0);

  if (pageRows.length === 0) {
    el.tbody.innerHTML = `<tr><td colspan="${colCount}" class="empty">Keine Einträge gefunden.</td></tr>`;
    return;
  }

  const html = pageRows
    .map((d) => {
      const id = escapeHtml(doctorKey(d));
      const lastname = escapeHtml(text(d.lastname));
      const cells = [
        `<td class="cell-title">${escapeHtml(text(d.title))}</td>`,
        `<td class="cell-firstname">${escapeHtml(text(d.firstname))}</td>`,
        `<td class="cell-lastname"><button type="button" class="lastname-link" data-open-doctor="${id}">${lastname || '–'}</button></td>`,
        `<td class="cell-specialty">${escapeHtml(text(d.specialization))}</td>`,
      ];
      if (hindexMode) {
        const hi = hindexNumber(d);
        cells.push(
          `<td class="cell-hindex">${
            hi == null
              ? '–'
              : `<strong>${escapeHtml(String(hi))}</strong>${renderHindexStar(hi)}`
          }</td>`
        );
      } else {
        cells.push(`<td class="cell-specialty">${escapeHtml(text(d.additionalspecialization))}</td>`);
        cells.push(`<td>${escapeHtml(text(d.city))}</td>`);
      }
      if (state.fields.postalCode) {
        cells.push(`<td>${escapeHtml(text(getPostal(d)))}</td>`);
      }
      const openClass = state.openEvoid && doctorKey(d) === text(state.openEvoid) ? ' is-open' : '';
      return `<tr class="doctor-row${openClass}" tabindex="0" data-evoid="${id}" title="Details anzeigen">${cells.join('')}</tr>`;
    })
    .join('');
  el.tbody.innerHTML = html;
}

function escapeHtml(value) {
  return text(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function refreshView() {
  syncHindexColumnMode();
  state.filtered = sortDoctors(state.doctors.filter(matchesFilters));
  renderChart(state.filtered.length ? state.filtered : state.doctors);
  renderTable();
}

function updateSortHeaders() {
  document.querySelectorAll('#doctors-table th[data-sort]').forEach((th) => {
    const key = th.getAttribute('data-sort');
    th.classList.toggle('sorted', key === state.sortKey);
    th.classList.toggle('asc', key === state.sortKey && state.sortDir === 'asc');
    th.classList.toggle('desc', key === state.sortKey && state.sortDir === 'desc');
  });
}

async function logout() {
  try {
    await fetch('/api/logout', { method: 'POST', headers: { Accept: 'application/json' } });
  } catch {
    // still leave the app shell
  }
  window.location.href = '/login';
}

async function loadDoctors({ refresh = false } = {}) {
  const hadDoctors = state.doctors.length > 0;
  setLoading(true, { refresh });
  showBanner(
    refresh
      ? 'Daten werden aktualisiert (Austria-weiter Abruf, bitte warten)…'
      : 'Daten werden geladen (Austria-weiter Abruf kann 30–90 s dauern)…',
    'loading'
  );
  // Keep existing rows visible during refresh so a failed reload cannot blank the UI.
  if (!hadDoctors) {
    el.tbody.innerHTML = `<tr><td colspan="6" class="empty">Daten werden geladen — bitte warten…</td></tr>`;
  }
  if (el.resultsSummary && !hadDoctors) {
    el.resultsSummary.textContent = 'Lade Ärztedaten von DataMatcherAPI…';
  }

  try {
    // Server always pulls live from DataMatcher (no response cache).
    const url = '/api/doctors';
    const res = await fetch(url, { headers: { Accept: 'application/json' }, credentials: 'same-origin' });

    if (res.status === 401) {
      setLoading(false);
      window.location.href = '/login';
      return;
    }

    const data = await res.json();
    const incoming = Array.isArray(data.doctors) ? data.doctors : [];

    if ((!data.success && incoming.length === 0) || (data.success && incoming.length === 0 && !hadDoctors)) {
      if (!hadDoctors) {
        state.doctors = [];
        state.filtered = [];
        el.tbody.innerHTML = `<tr><td colspan="6" class="empty">${escapeHtml(data.error || 'Keine Daten')}</td></tr>`;
        el.lastUpdated.textContent = formatUpdated(null);
      } else {
        refreshView();
      }
      showBanner(
        data.error ||
          (hadDoctors
            ? 'Aktualisierung fehlgeschlagen — bestehende Daten bleiben sichtbar.'
            : 'Daten konnten nicht geladen werden.'),
        'error'
      );
      return;
    }

    if (incoming.length === 0 && hadDoctors) {
      refreshView();
      showBanner('Aktualisierung lieferte keine Daten — bestehende Treffer bleiben sichtbar.', 'warn');
      return;
    }

    state.doctors = incoming;
    state.fields = data.fields || state.fields;
    state.fetchedAt = data.fetchedAt;
    state.focus = data.focus || FOCUS_ZUSATZFACH;
    state.page = 1;

    populateFilterOptions({ applyFocusDefault: true });
    refreshView();
    updateSortHeaders();
    el.lastUpdated.textContent = formatUpdated(data.fetchedAt);

    const focusCount = countFocusDoctors();
    const focusLabel = activeProductFocusMeta().label;
    syncProductFocusUi();

    if (data.warning) {
      showBanner(data.warning, 'warn');
    } else if (data.stale) {
      showBanner('Zwischengespeicherte Daten werden angezeigt.', 'warn');
    } else if (state.doctors.length === 0) {
      showBanner('Keine Ärztedaten für das Land gefunden.', 'warn');
    } else {
      showBanner(
        data.fromCache
          ? `Daten aus dem Cache (${state.doctors.length} gesamt, ${focusCount} mit ${focusLabel}).`
          : `${state.doctors.length} Ärztinnen und Ärzte geladen · ${focusCount} mit „${focusLabel}“.`,
        'info',
        { autoHideMs: 5000 }
      );
    }
  } catch {
    if (hadDoctors) {
      refreshView();
      showBanner('Netzwerkfehler — bestehende Daten bleiben sichtbar.', 'error');
    } else {
      showBanner('Netzwerkfehler beim Laden der Daten.', 'error');
      el.tbody.innerHTML = `<tr><td colspan="6" class="empty">Netzwerkfehler</td></tr>`;
    }
  } finally {
    setLoading(false);
  }
}

function resetFiltersToFocus() {
  el.filterName.value = '';
  el.filterEvoid.value = '';
  el.filterPostal.value = '';
  el.filterGender.value = '';
  el.filterCity.value = '';
  el.filterCity.dataset.exact = '';
  el.presenceChecks().forEach((input) => {
    input.checked = false;
  });
  setMoreFiltersExpanded(false);
  selectFocusZusatzfach();
  state.sortBeforeHindex = null;
  state.sortKey = 'hindex';
  state.sortDir = 'desc';
  state.page = 1;
  updateSortHeaders();
  refreshView();
}

function setMoreFiltersExpanded(expanded) {
  const open = Boolean(expanded);
  if (el.moreFiltersToggle) el.moreFiltersToggle.setAttribute('aria-expanded', open ? 'true' : 'false');
  if (el.moreFiltersPanel) el.moreFiltersPanel.hidden = !open;
  if (el.moreFiltersHint) el.moreFiltersHint.textContent = open ? 'Zuklappen' : 'Aufklappen';
}

function bindEvents() {
  applyChartExpandedUi();
  try {
    const storedFocus = sessionStorage.getItem('neotarget-product-focus');
    if (PRODUCT_FOCI[storedFocus]) state.productFocus = storedFocus;
  } catch {
    // ignore
  }
  syncProductFocusUi();
  // Delegate from the header so focus chips stay clickable even if the logo plate overlaps.
  const header = document.querySelector('.site-header');
  if (header) {
    header.addEventListener('click', (event) => {
      const btn = event.target && event.target.closest
        ? event.target.closest('[data-product-focus]')
        : null;
      if (!btn || !header.contains(btn)) return;
      event.preventDefault();
      event.stopPropagation();
      setProductFocus(btn.getAttribute('data-product-focus'));
    });
  } else {
    el.productFocusButtons().forEach((btn) => {
      btn.addEventListener('click', () => {
        setProductFocus(btn.getAttribute('data-product-focus'));
      });
    });
  }
  if (el.chartToggle) {
    el.chartToggle.addEventListener('click', () => {
      toggleChartExpanded();
    });
  }

  if (el.moreFiltersToggle) {
    setMoreFiltersExpanded(false);
    el.moreFiltersToggle.addEventListener('click', () => {
      const open = el.moreFiltersToggle.getAttribute('aria-expanded') === 'true';
      setMoreFiltersExpanded(!open);
    });
  }

  const onFilterChange = async () => {
    state.page = 1;
    // FWF presence needs ORCID→Forschungsradar lookup (cached after first resolve).
    if (getSelectedPresenceFilters().includes('fwf')) {
      showBanner('FWF-Förderungen werden geprüft…', 'loading');
      // Scope to current product focus to cut ORCID volume (shared API budget).
      const candidates = state.focusOnly
        ? state.doctors.filter((d) => matchesActiveProductFocus(d))
        : state.doctors;
      await ensureFffPresenceForDoctors(candidates);
      showBanner('');
    }
    refreshView();
  };

  el.presenceChecks().forEach((input) => {
    input.addEventListener('change', onFilterChange);
  });

  ['input', 'change'].forEach((evt) => {
    el.filterName.addEventListener(evt, onFilterChange);
    el.filterEvoid.addEventListener(evt, onFilterChange);
    el.filterPostal.addEventListener(evt, onFilterChange);
    el.filterGender.addEventListener(evt, onFilterChange);
    el.filterCity.addEventListener(evt, () => {
      // Typing switches back to contains-match; chart click sets exact=1.
      el.filterCity.dataset.exact = '';
      onFilterChange();
    });
  });

  el.btnReset.addEventListener('click', resetFiltersToFocus);
  el.btnLogout.addEventListener('click', logout);
  if (el.btnExportXlsx) {
    el.btnExportXlsx.addEventListener('click', exportFilteredXlsx);
  }

  el.pageSize.addEventListener('change', () => {
    state.pageSize = Number(el.pageSize.value) || 50;
    state.page = 1;
    renderTable();
  });

  el.pagePrev.addEventListener('click', () => {
    state.page -= 1;
    renderTable();
  });
  el.pageNext.addEventListener('click', () => {
    state.page += 1;
    renderTable();
  });

  document.querySelectorAll('#doctors-table th[data-sort]').forEach((th) => {
    th.addEventListener('click', () => {
      if (th.hidden) return;
      const key = th.getAttribute('data-sort');
      if (key === 'postal' && !state.fields.postalCode) return;
      if (state.sortKey === key) {
        state.sortDir = state.sortDir === 'asc' ? 'desc' : 'asc';
      } else {
        state.sortKey = key;
        // h-Index defaults to highest first; other columns to A→Z / asc.
        state.sortDir = key === 'hindex' ? 'desc' : 'asc';
      }
      updateSortHeaders();
      refreshView();
    });
  });

  el.tbody.addEventListener('click', (event) => {
    const openBtn = event.target.closest('[data-open-doctor]');
    const row = event.target.closest('tr.doctor-row');
    const evoid = openBtn?.getAttribute('data-open-doctor') || row?.getAttribute('data-evoid');
    if (!evoid) return;
    const doc = findDoctorByEvoid(evoid);
    if (doc) openDoctorDetail(doc);
  });

  el.tbody.addEventListener('keydown', (event) => {
    if (event.key !== 'Enter' && event.key !== ' ') return;
    const row = event.target.closest('tr.doctor-row');
    if (!row) return;
    event.preventDefault();
    const doc = findDoctorByEvoid(row.getAttribute('data-evoid'));
    if (doc) openDoctorDetail(doc);
  });

  Detail.bindChrome({ produktinfoButton: el.btnProduktinfo });
}

initDoctorDetailModule();
bindEvents();
loadDoctors();
