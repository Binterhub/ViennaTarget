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
  productFocus: DEFAULT_PRODUCT_FOCUS,
  sortKey: 'score',
  sortDir: 'desc',
  loading: false,
  openEvoid: null,
};

const el = {
  banner: document.getElementById('banner'),
  focusNote: document.getElementById('focus-note'),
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
  doctorDetail: document.getElementById('doctor-detail'),
  doctorDetailTitle: document.getElementById('doctor-detail-title'),
  doctorDetailSub: document.getElementById('doctor-detail-sub'),
  doctorDetailSpecialties: document.getElementById('doctor-detail-specialties'),
  doctorDetailPhotoWrap: document.getElementById('doctor-detail-photo-wrap'),
  doctorDetailPhoto: document.getElementById('doctor-detail-photo'),
  doctorDetailAge: document.getElementById('doctor-detail-age'),
  doctorDetailFields: document.getElementById('doctor-detail-fields'),
  doctorDetailClose: document.getElementById('doctor-detail-close'),
  productFocusButtons: () =>
    Array.from(document.querySelectorAll('[data-product-focus]')),
  envarsusButtons: () =>
    Array.from(document.querySelectorAll('.btn-envarsus')),
};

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
  if (el.focusNote) {
    el.focusNote.innerHTML = `Aktiv: <strong>${escapeHtml(meta.label)}</strong>`;
  }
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
    syncEnvarsusButtons();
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
    const current = state.brandFilter;
    const options = ['<option value="">Alle Brands</option>'].concat(
      state.brandOptions.map(
        (b) =>
          `<option value="${escapeHtml(brandOptionKey(b))}">${escapeHtml(
            brandOptionLabel(b)
          )}</option>`
      )
    );
    el.brandFilter.innerHTML = options.join('');
    if (current && state.brandOptions.some((b) => brandOptionKey(b) === current)) {
      el.brandFilter.value = current;
      state.brandFilter = current;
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

function syncEnvarsusButtons() {
  const match = findBrandOptionByBrandName('Envarsus');
  const active = Boolean(match && state.brandFilter === brandOptionKey(match));
  el.envarsusButtons().forEach((btn) => {
    btn.classList.toggle('is-active', active);
    btn.setAttribute('aria-pressed', active ? 'true' : 'false');
  });
}

function syncMarkenUrl() {
  try {
    const url = new URL(window.location.href);
    const match = findBrandOptionByBrandName('Envarsus');
    const isEnvarsus = match && state.brandFilter === brandOptionKey(match);
    url.searchParams.delete('ingredient');
    if (isEnvarsus) url.searchParams.set('brand', 'Envarsus');
    else url.searchParams.delete('brand');
    window.history.replaceState({}, '', `${url.pathname}${url.search}${url.hash}`);
  } catch {
    // ignore
  }
}

/** Filter to brandname Envarsus + score descending (top-down). */
function applyEnvarsusBrandFilter({ render = true } = {}) {
  state.productFocus = 'tacrolimus';
  try {
    sessionStorage.setItem('neotarget-product-focus', 'tacrolimus');
  } catch {
    // ignore
  }
  syncProductFocusUi();
  rebuildBrandOptions();
  const match = findBrandOptionByBrandName('Envarsus');
  state.sortKey = 'score';
  state.sortDir = 'desc';
  if (match && el.brandFilter) {
    const key = brandOptionKey(match);
    state.brandFilter = key;
    el.brandFilter.value = key;
  } else if (el.brandFilter) {
    state.brandFilter = '';
    el.brandFilter.value = '';
  }
  syncEnvarsusButtons();
  syncMarkenUrl();
  if (render) renderTable();
}

function applyDefaultBrandFilter() {
  rebuildBrandOptions();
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
  // Prefer ?brand=Envarsus; keep legacy ?ingredient=Tacrolimus → Envarsus brand filter.
  if (
    normalize(brandHint) === 'envarsus' ||
    normalize(ingredientHint) === 'tacrolimus'
  ) {
    applyEnvarsusBrandFilter({ render: false });
    return;
  }
  const meta = activeProductFocusMeta();
  const preferIngredient = normalize(meta.preferIngredient);
  const preferBrand = normalize(meta.preferBrand);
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
  }
  syncEnvarsusButtons();
}

function buildRows() {
  const rows = [];
  for (const doc of state.doctors) {
    if (!matchesActiveProductFocus(doc)) continue;
    const brands = normalizeBrandEntries(doc.brands);
    if (!brands.length) continue;
    for (const brand of brands) {
      if (state.brandFilter && brandOptionKey(brand) !== state.brandFilter) continue;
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

function setDetailLayoutOpen(open) {
  document.body.classList.toggle('detail-open', Boolean(open));
}

function markOpenDoctorRow() {
  if (!el.tbody) return;
  const openKey = text(state.openEvoid);
  el.tbody.querySelectorAll('tr.doctor-row').forEach((row) => {
    row.classList.toggle('is-open', Boolean(openKey) && row.getAttribute('data-evoid') === openKey);
  });
}

function birthYearFromDoc(doc) {
  const raw = text(doc && doc.birthyear).trim();
  if (!raw) return null;
  const year = Number.parseInt(raw, 10);
  const current = new Date().getFullYear();
  if (!Number.isFinite(year) || year < 1900 || year > current) return null;
  return year;
}

function ageFromBirthYear(doc) {
  const year = birthYearFromDoc(doc);
  if (year == null) return null;
  const age = new Date().getFullYear() - year;
  if (age < 0 || age > 120) return null;
  return age;
}

function syncDetailPhotoWrap(photoVisible) {
  if (!el.doctorDetailPhotoWrap) return;
  el.doctorDetailPhotoWrap.hidden = !photoVisible;
  if (photoVisible) el.doctorDetailPhotoWrap.removeAttribute('hidden');
  else el.doctorDetailPhotoWrap.setAttribute('hidden', '');
}

function renderBrandsBlock(doc) {
  const brands = normalizeBrandEntries(doc && doc.brands)
    .slice()
    .sort((a, b) => b.score - a.score || compareDe(a.brandname, b.brandname));
  if (!brands.length) return '';
  const lines = brands
    .map((b) => {
      const name = escapeHtml(b.brandname || '–');
      const ingredient = escapeHtml(b.activeingredient || '–');
      const score = escapeHtml(String(b.score));
      return `<li class="detail-brand-item"><span class="detail-brand-name">${name}</span><span class="detail-brand-sep"> · </span><span class="detail-brand-ingredient">${ingredient}</span><span class="detail-brand-sep"> · </span><span class="detail-brand-score">Score ${score}</span></li>`;
    })
    .join('');
  return `<div class="detail-brands-block"><h3 class="detail-brands-title">Marken</h3><ul class="detail-brands-list">${lines}</ul></div>`;
}

function closeDoctorDetail() {
  if (!el.doctorDetail) return;
  el.doctorDetail.hidden = true;
  state.openEvoid = null;
  setDetailLayoutOpen(false);
  markOpenDoctorRow();
}

async function refreshDoctorRelated(doc) {
  const key = doctorKey(doc);
  if (!key) return doc;
  try {
    const rows = await fetchRelatedBatch([key]);
    const row = rows.find((r) => doctorKey(r) === key);
    if (row) {
      doc.brands = normalizeBrandEntries(row.brands);
      // Keep other useful related fields for the detail body.
      [
        'orcid',
        'openalexid',
        'homepage',
        'linkedin',
        'researchgate',
        'facebook',
        'x',
        'hindex',
        'externalphoto',
        'workstation',
      ].forEach((field) => {
        if (row[field] != null && row[field] !== '') doc[field] = row[field];
      });
    }
  } catch {
    // keep existing doc
  }
  return doc;
}

function openDoctorDetail(doc) {
  if (!el.doctorDetail || !doc) return;
  const run = async () => {
    const wasHidden = el.doctorDetail.hidden;
    await refreshDoctorRelated(doc);

    const academicTitle = text(doc.title).trim();
    const givenName = text(doc.firstname).trim();
    const familyName = text(doc.lastname).trim();
    const personName = [givenName, familyName].filter(Boolean).join(' ');
    const displayName = [academicTitle, personName].filter(Boolean).join(' ') || 'Person';

    if (el.doctorDetailTitle) {
      el.doctorDetailTitle.replaceChildren();
      if (academicTitle && personName) {
        const titleSpan = document.createElement('span');
        titleSpan.className = 'doctor-detail-academic-title';
        titleSpan.textContent = academicTitle;
        const nameSpan = document.createElement('span');
        nameSpan.className = 'doctor-detail-person-name';
        nameSpan.textContent = personName;
        el.doctorDetailTitle.append(titleSpan, document.createTextNode(' '), nameSpan);
      } else {
        el.doctorDetailTitle.textContent = displayName;
      }
    }

    const city = text(doc.city).trim();
    if (el.doctorDetailSub) {
      el.doctorDetailSub.textContent = city;
      el.doctorDetailSub.hidden = !city;
    }
    if (el.doctorDetailSpecialties) {
      const haupt = text(doc.specialization).trim();
      const zusatz = text(doc.additionalspecialization).trim();
      const specialtyLines = [];
      if (haupt) {
        specialtyLines.push(
          `<p class="doctor-detail-specialty" title="Hauptfach">${escapeHtml(haupt)}</p>`
        );
      }
      if (zusatz) {
        specialtyLines.push(
          `<p class="doctor-detail-specialty" title="Additivfach">${escapeHtml(zusatz)}</p>`
        );
      }
      el.doctorDetailSpecialties.innerHTML = specialtyLines.join('');
      el.doctorDetailSpecialties.hidden = specialtyLines.length === 0;
    }

    const photoUrl = text(doc.externalphoto).trim();
    let photoVisible = false;
    if (photoUrl && el.doctorDetailPhoto) {
      el.doctorDetailPhoto.hidden = false;
      photoVisible = true;
      el.doctorDetailPhoto.href = photoUrl;
      el.doctorDetailPhoto.innerHTML = `<img src="${escapeHtml(photoUrl)}" alt="Foto von ${escapeHtml(displayName)}" loading="lazy" referrerpolicy="no-referrer" />`;
      const img = el.doctorDetailPhoto.querySelector('img');
      if (img) {
        const hideBrokenPhoto = () => {
          el.doctorDetailPhoto.hidden = true;
          el.doctorDetailPhoto.removeAttribute('href');
          el.doctorDetailPhoto.innerHTML = '';
          syncDetailPhotoWrap(false);
        };
        img.addEventListener('error', hideBrokenPhoto, { once: true });
        if (img.complete && img.naturalWidth === 0) hideBrokenPhoto();
      }
    } else if (el.doctorDetailPhoto) {
      el.doctorDetailPhoto.hidden = true;
      el.doctorDetailPhoto.removeAttribute('href');
      el.doctorDetailPhoto.innerHTML = '';
    }

    const birthYear = birthYearFromDoc(doc);
    const ageYears = ageFromBirthYear(doc);
    if (el.doctorDetailAge) {
      if (ageYears != null && birthYear != null) {
        const yearTip = `Geburtsjahr: ${birthYear}`;
        el.doctorDetailAge.hidden = false;
        el.doctorDetailAge.removeAttribute('hidden');
        el.doctorDetailAge.textContent = String(ageYears);
        el.doctorDetailAge.setAttribute('aria-label', `Alter ${ageYears} Jahre, ${yearTip}`);
        el.doctorDetailAge.classList.add('has-source-tip');
        el.doctorDetailAge.setAttribute('data-tip', yearTip);
        el.doctorDetailAge.removeAttribute('title');
      } else {
        el.doctorDetailAge.hidden = true;
        el.doctorDetailAge.setAttribute('hidden', '');
        el.doctorDetailAge.textContent = '';
        el.doctorDetailAge.classList.remove('has-source-tip');
        el.doctorDetailAge.removeAttribute('aria-label');
        el.doctorDetailAge.removeAttribute('data-tip');
        el.doctorDetailAge.removeAttribute('title');
      }
    }
    syncDetailPhotoWrap(photoVisible);

    const rows = [];
    const pushField = (label, value) => {
      const display = text(value).trim();
      if (!display) return;
      rows.push(
        `<div><dt>${escapeHtml(label)}</dt><dd>${escapeHtml(display)}</dd></div>`
      );
    };
    pushField('EVO-ID', doc.evoid);
    pushField('DIENSTORT', doc.workstation);
    pushField('h-Index', doc.hindex);
    const linkFields = [
      ['ORCID', doc.orcid],
      ['OpenAlex', doc.openalexid],
      ['Homepage', doc.homepage],
      ['LinkedIn', doc.linkedin],
      ['ResearchGate', doc.researchgate],
    ];
    for (const [label, value] of linkFields) {
      const href = text(value).trim();
      if (!href) continue;
      const safe = /^https?:\/\//i.test(href) ? href : '';
      if (safe) {
        rows.push(
          `<div><dt>${escapeHtml(label)}</dt><dd><a href="${escapeHtml(safe)}" target="_blank" rel="noopener noreferrer">${escapeHtml(href)}</a></dd></div>`
        );
      } else {
        pushField(label, href);
      }
    }

    const brandsBlock = renderBrandsBlock(doc);
    if (brandsBlock) rows.push(brandsBlock);

    if (el.doctorDetailFields) {
      el.doctorDetailFields.innerHTML =
        rows.join('') ||
        '<div><dt>–</dt><dd class="doctor-detail-empty">Keine Felder</dd></div>';
    }

    state.openEvoid = doctorKey(doc);
    el.doctorDetail.hidden = false;
    setDetailLayoutOpen(true);
    markOpenDoctorRow();
    if (wasHidden && el.doctorDetailClose) el.doctorDetailClose.focus();
  };
  run();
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
    Ort: text(r.city),
    Hauptfach: text(r.specialization),
    Zusatzfach: text(r.additionalspecialization),
    Brand: text(r.brandname),
    Wirkstoff: text(r.activeingredient),
    Score: Number.isFinite(Number(r.score)) ? Number(r.score) : text(r.score),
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
  syncEnvarsusButtons();
  if (el.btnExportXlsx) el.btnExportXlsx.disabled = state.rows.length === 0;
  if (el.resultsSummary) {
    const brandLabel =
      state.brandOptions.find((b) => brandOptionKey(b) === state.brandFilter) || null;
    const brandText = brandLabel ? brandOptionLabel(brandLabel) : 'alle Brands';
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
      const openClass = openKey && r.evoid === openKey ? ' is-open' : '';
      return `<tr class="doctor-row${openClass}" tabindex="0" data-evoid="${escapeHtml(r.evoid)}" title="Details anzeigen">
        <td>${escapeHtml(r.title || '–')}</td>
        <td>${escapeHtml(r.firstname || '–')}</td>
        <td>${escapeHtml(r.lastname || '–')}</td>
        <td>${escapeHtml(r.city || '–')}</td>
        <td class="cell-spec">${escapeHtml(r.specialization || '–')}</td>
        <td class="cell-spec">${escapeHtml(r.additionalspecialization || '–')}</td>
        <td class="cell-score">${escapeHtml(String(r.score))}</td>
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

async function enrichAllBrands(doctors) {
  const byId = new Map(doctors.map((d) => [doctorKey(d), d]));
  const ids = [...byId.keys()].filter(Boolean);
  // Prefer brands already present (mock / related payloads).
  let already = 0;
  for (const doc of doctors) {
    if (normalizeBrandEntries(doc.brands).length) already += 1;
  }
  const need = ids.filter((id) => !normalizeBrandEntries(byId.get(id).brands).length);
  if (!need.length) {
    setLoading(false);
    return doctors;
  }

  setLoading(true, 'Marken-Scores werden geladen…', `Fortschritt: 0 / ${need.length}`);
  let done = 0;
  for (let i = 0; i < need.length; i += RELATED_BATCH) {
    const chunk = need.slice(i, i + RELATED_BATCH);
    const rows = await fetchRelatedBatch(chunk);
    for (const row of rows) {
      const key = doctorKey(row);
      const doc = byId.get(key);
      if (!doc) continue;
      doc.brands = normalizeBrandEntries(row.brands);
    }
    done += chunk.length;
    setLoading(
      true,
      'Marken-Scores werden geladen…',
      `Fortschritt: ${Math.min(done, need.length)} / ${need.length}` +
        (already ? ` · ${already} bereits vorhanden` : '')
    );
  }
  setLoading(false);
  return [...byId.values()];
}

async function loadPage() {
  showBanner('');
  setLoading(true, 'Ärztedaten werden geladen…', 'Fortschritt: Corpus');
  try {
    const doctors = await fetchDoctors();
    state.doctors = await enrichAllBrands(doctors);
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
  syncProductFocusUi();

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
      syncEnvarsusButtons();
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
      const row = event.target && event.target.closest
        ? event.target.closest('tr.doctor-row')
        : null;
      if (!row) return;
      const doc = findDoctorByEvoid(row.getAttribute('data-evoid'));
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

  if (el.doctorDetailClose) {
    el.doctorDetailClose.addEventListener('click', () => closeDoctorDetail());
  }
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && state.openEvoid) closeDoctorDetail();
  });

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
