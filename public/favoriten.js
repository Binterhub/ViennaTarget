'use strict';

const STORAGE_KEY = 'neotarget-favoriten-v1';
const ACTIVE_GROUP_KEY = 'neotarget-favoriten-active-v1';
const PAGE_SIZES = [25, 50, 100];

const PRODUCT_FOCI = {
  poractant: { id: 'poractant', label: 'Fokus: Poractant alfa' },
  tacrolimus: { id: 'tacrolimus', label: 'Fokus: Tacrolimus' },
};
const DEFAULT_PRODUCT_FOCUS = 'tacrolimus';
const FOCUS_ZUSATZFACH_ALIASES = [
  'Neonatologie und Pädiatrische Intensivmedizin',
  'Neonatologie und Pädriatrische Intensivmedizin',
  'Neonatologie und padiatrische Intensivmedizin',
];
const TACROLIMUS_ZUSATZFACH = [
  'Gastroenterologie und Hepatologie',
  'Nephrologie',
];

const state = {
  doctors: [],
  filtered: [],
  productFocus: DEFAULT_PRODUCT_FOCUS,
  groups: [],
  activeGroupId: '',
  checked: new Set(),
  // Favoriten opens on group tiles only — never the full A–Z corpus.
  viewGroupOnly: true,
  sortKey: 'lastname',
  sortDir: 'asc',
  page: 1,
  pageSize: 50,
  loading: false,
  openEvoid: null,
};

const el = {
  banner: document.getElementById('banner'),
  focusNote: document.getElementById('focus-note'),
  loadingPanel: document.getElementById('loading-panel'),
  loadingTitle: document.getElementById('loading-title'),
  loadingElapsed: document.getElementById('loading-elapsed'),
  groupSelect: document.getElementById('favoriten-group-select'),
  groupList: document.getElementById('favoriten-group-list'),
  groupName: document.getElementById('favoriten-group-name'),
  groupMeta: document.getElementById('favoriten-group-meta'),
  btnCreate: document.getElementById('btn-group-create'),
  btnRename: document.getElementById('btn-group-rename'),
  btnDelete: document.getElementById('btn-group-delete'),
  btnSave: document.getElementById('btn-favoriten-save'),
  filterForm: document.getElementById('favoriten-filter-form'),
  filterName: document.getElementById('filter-name'),
  filterEvoid: document.getElementById('filter-evoid'),
  filterCity: document.getElementById('filter-city'),
  filterSpec: document.getElementById('filter-spec'),
  btnReset: document.getElementById('btn-reset'),
  viewGroupOnly: document.getElementById('view-group-only'),
  resultsSummary: document.getElementById('results-summary'),
  pageSize: document.getElementById('page-size'),
  tbody: document.getElementById('favoriten-body'),
  table: document.getElementById('favoriten-table'),
  checkPage: document.getElementById('check-page'),
  pagePrev: document.getElementById('page-prev'),
  pageNext: document.getElementById('page-next'),
  pageInfo: document.getElementById('page-info'),
  btnLogout: document.getElementById('btn-logout'),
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

function uid() {
  if (typeof crypto !== 'undefined' && crypto.randomUUID) return crypto.randomUUID();
  return `g-${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

function showBanner(message, { error = false } = {}) {
  if (!el.banner) return;
  if (!message) {
    el.banner.hidden = true;
    el.banner.textContent = '';
    el.banner.classList.remove('is-error', 'error');
    return;
  }
  el.banner.hidden = false;
  el.banner.textContent = message;
  el.banner.classList.toggle('error', Boolean(error));
  el.banner.classList.toggle('is-error', Boolean(error));
}

function setLoading(on, title, progress) {
  state.loading = Boolean(on);
  // Keep Favoriten groups visible: loading is inline under results, not a full-page veil.
  document.body.classList.toggle('favoriten-loading', Boolean(on));
  if (!el.loadingPanel) return;
  el.loadingPanel.hidden = !state.loading;
  el.loadingPanel.classList.add('loading-panel--inline');
  if (el.loadingTitle && title) el.loadingTitle.textContent = title;
  if (el.loadingElapsed) el.loadingElapsed.textContent = progress || 'Fortschritt: –';
}

function normalizeStoredGroup(g) {
  if (!g || typeof g !== 'object') return null;
  const id = text(g.id).trim();
  const name = text(g.name).trim();
  if (!id || !name) return null;
  return {
    id,
    name,
    evoids: Array.isArray(g.evoids)
      ? [...new Set(g.evoids.map((x) => text(x).trim()).filter(Boolean))]
      : [],
    updatedAt: text(g.updatedAt) || new Date().toISOString(),
  };
}

function loadGroups() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    // Accept { groups: [...] } (canonical) or a bare array.
    const list = Array.isArray(parsed)
      ? parsed
      : parsed && Array.isArray(parsed.groups)
        ? parsed.groups
        : [];
    return list.map(normalizeStoredGroup).filter(Boolean);
  } catch {
    return [];
  }
}

function loadActiveGroupId(groups) {
  try {
    const saved = text(localStorage.getItem(ACTIVE_GROUP_KEY)).trim();
    if (saved && groups.some((g) => g.id === saved)) return saved;
  } catch {
    // ignore
  }
  return groups.length === 1 ? groups[0].id : '';
}

function persistGroups() {
  try {
    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({
        version: 1,
        groups: state.groups,
        updatedAt: new Date().toISOString(),
      })
    );
    if (state.activeGroupId) {
      localStorage.setItem(ACTIVE_GROUP_KEY, state.activeGroupId);
    } else {
      localStorage.removeItem(ACTIVE_GROUP_KEY);
    }
  } catch {
    showBanner('Favoriten konnten nicht gespeichert werden (localStorage).', {
      error: true,
    });
  }
}

/** Paint saved groups from localStorage before any async doctor fetch. */
function hydrateGroupsFromStorage() {
  state.groups = loadGroups();
  // First paint: tiles only — do not auto-open last group or the A–Z directory.
  state.activeGroupId = '';
  state.viewGroupOnly = true;
  if (el.viewGroupOnly) el.viewGroupOnly.checked = true;
  try {
    localStorage.removeItem(ACTIVE_GROUP_KEY);
  } catch {
    // ignore
  }
  syncGroupSelect();
  renderGroupList();
  syncGroupControls();
  syncMembersPanel();
}

/** Show doctor list only after a group is chosen (members or optional corpus browse). */
function syncMembersPanel() {
  const group = activeGroup();
  const show = Boolean(group);
  const filters = document.getElementById('favoriten-filters');
  const results = document.getElementById('favoriten-results');
  if (filters) filters.hidden = !show;
  if (results) results.hidden = !show;
  document.body.classList.toggle('favoriten-has-group', show);
}

function activeGroup() {
  return state.groups.find((g) => g.id === state.activeGroupId) || null;
}

function sortedGroups() {
  return state.groups.slice().sort((a, b) => compareDe(a.name, b.name));
}

function renderGroupList() {
  if (!el.groupList) return;
  const groups = sortedGroups();
  if (!groups.length) {
    el.groupList.innerHTML =
      '<p class="favoriten-group-empty">Noch keine gespeicherten Gruppen. Legen Sie unten eine an.</p>';
    return;
  }
  el.groupList.innerHTML = `<ul class="favoriten-group-cards">${groups
    .map((g) => {
      const active = g.id === state.activeGroupId;
      return `<li>
        <button
          type="button"
          class="favoriten-group-card${active ? ' is-active' : ''}"
          data-group-id="${escapeHtml(g.id)}"
          aria-pressed="${active ? 'true' : 'false'}"
        >
          <span class="favoriten-group-card-name">${escapeHtml(g.name)}</span>
          <span class="favoriten-group-card-meta">${g.evoids.length} Ärzte · ${escapeHtml(formatWhen(g.updatedAt))}</span>
        </button>
      </li>`;
    })
    .join('')}</ul>`;
}

function syncGroupSelect() {
  if (!el.groupSelect) return;
  const current = state.activeGroupId;
  const options = ['<option value="">— Gruppe wählen —</option>'].concat(
    sortedGroups().map(
      (g) =>
        `<option value="${escapeHtml(g.id)}">${escapeHtml(g.name)} (${g.evoids.length})</option>`
    )
  );
  el.groupSelect.innerHTML = options.join('');
  if (current && state.groups.some((g) => g.id === current)) {
    el.groupSelect.value = current;
    state.activeGroupId = current;
  } else {
    el.groupSelect.value = '';
    state.activeGroupId = '';
  }
  renderGroupList();
  syncGroupControls();
}

function selectGroup(groupId, { refilter = true, showMembers = true } = {}) {
  state.activeGroupId = text(groupId).trim();
  state.checked.clear();
  state.page = 1;
  closeDoctorDetail();
  const group = activeGroup();
  if (el.groupName && document.activeElement !== el.groupName) {
    el.groupName.value = group ? group.name : '';
  }

  // Tile / select → always members of that group (never dump full A–Z).
  if (showMembers && group) {
    state.viewGroupOnly = true;
    if (el.viewGroupOnly) el.viewGroupOnly.checked = true;
  } else if (!group) {
    state.viewGroupOnly = true;
    if (el.viewGroupOnly) el.viewGroupOnly.checked = true;
  }

  try {
    if (state.activeGroupId) localStorage.setItem(ACTIVE_GROUP_KEY, state.activeGroupId);
    else localStorage.removeItem(ACTIVE_GROUP_KEY);
  } catch {
    // ignore
  }
  syncGroupSelect();
  syncMembersPanel();
  if (refilter) applyFilters();
  if (group) {
    showBanner(
      `Gruppe „${group.name}“ · ${group.evoids.length} gespeicherte Ärzte.`
    );
    const results = document.getElementById('favoriten-results');
    if (results) {
      try {
        results.scrollIntoView({ behavior: 'smooth', block: 'start' });
      } catch {
        // ignore
      }
    }
  } else {
    showBanner(
      state.groups.length
        ? 'Gruppe wählen, um gespeicherte Ärzte zu sehen.'
        : 'Noch keine Gruppen — legen Sie unten eine an.'
    );
  }
}

function syncGroupControls() {
  const group = activeGroup();
  const hasGroup = Boolean(group);
  if (el.btnRename) el.btnRename.disabled = !hasGroup;
  if (el.btnDelete) el.btnDelete.disabled = !hasGroup;
  if (el.btnSave) el.btnSave.disabled = !hasGroup;
  if (el.groupName && hasGroup && document.activeElement !== el.groupName) {
    el.groupName.value = group.name;
  }
  if (el.groupMeta) {
    if (!group) {
      el.groupMeta.textContent =
        'Keine Gruppe ausgewählt — Kacheln oben anklicken oder unten eine Gruppe anlegen.';
    } else {
      el.groupMeta.textContent = `Aktiv: „${group.name}“ · ${group.evoids.length} gespeicherte Ärzte · zuletzt ${formatWhen(group.updatedAt)}`;
    }
  }
  // Never wipe an in-progress group name while the corpus finishes loading.
  if (el.groupName && !hasGroup && document.activeElement !== el.groupName && !text(el.groupName.value).trim()) {
    // leave empty; do not force-clear user draft when focused or non-empty
  }
}

function formatWhen(iso) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '–';
  return d.toLocaleString('de-AT', {
    dateStyle: 'short',
    timeStyle: 'short',
  });
}

function normalizeAdditiv(value) {
  return text(value)
    .trim()
    .toLocaleLowerCase('de-AT')
    .replace(/\s+/g, ' ');
}

function hasFocusZusatzfach(doc) {
  const raw = text(doc && doc.additionalspecialization);
  if (!raw.trim()) return false;
  const aliases = FOCUS_ZUSATZFACH_ALIASES.map(normalizeAdditiv);
  return raw
    .split(',')
    .map((part) => normalizeAdditiv(part))
    .some((part) => aliases.some((alias) => part === alias || part.includes(alias)));
}

function matchesTacrolimusFocus(doc) {
  const zusatz = text(doc && doc.additionalspecialization);
  const haupt = normalize(doc && doc.specialization);
  const hasZusatz = zusatz
    .split(',')
    .map((part) => normalizeAdditiv(part))
    .some((part) =>
      TACROLIMUS_ZUSATZFACH.map(normalizeAdditiv).some(
        (target) => part === target || part.includes(target)
      )
    );
  const hasHaupt = haupt.includes('viszeralchirurgie');
  return hasZusatz || hasHaupt;
}

function matchesActiveProductFocus(doc) {
  if (state.productFocus === 'tacrolimus') return matchesTacrolimusFocus(doc);
  return hasFocusZusatzfach(doc);
}

function syncProductFocusUi() {
  const meta = PRODUCT_FOCI[state.productFocus] || PRODUCT_FOCI[DEFAULT_PRODUCT_FOCUS];
  el.productFocusButtons().forEach((btn) => {
    const active = btn.getAttribute('data-product-focus') === meta.id;
    btn.classList.toggle('is-active', active);
    btn.setAttribute('aria-pressed', active ? 'true' : 'false');
  });
  if (el.focusNote) {
    el.focusNote.innerHTML = `Aktiv: <strong>${escapeHtml(meta.label)}</strong>`;
  }
  document.title = `EvoEdge – Favoriten · ${meta.label}`;
}

function setProductFocus(focusId) {
  const next = PRODUCT_FOCI[focusId] ? focusId : DEFAULT_PRODUCT_FOCUS;
  state.productFocus = next;
  try {
    sessionStorage.setItem('neotarget-product-focus', next);
  } catch {
    // ignore
  }
  state.page = 1;
  syncProductFocusUi();
  applyFilters();
}

function findDoctorByEvoid(evoid) {
  const key = text(evoid).trim();
  if (!key) return null;
  return (
    state.filtered.find((d) => doctorKey(d) === key) ||
    state.doctors.find((d) => doctorKey(d) === key) ||
    null
  );
}

function doctorByEvoid(evoid) {
  const key = text(evoid).trim();
  if (!key) return null;
  return state.doctors.find((d) => doctorKey(d) === key) || null;
}

function applyFilters() {
  const nameQ = normalize(el.filterName && el.filterName.value);
  const evoidQ = normalize(el.filterEvoid && el.filterEvoid.value);
  const cityQ = normalize(el.filterCity && el.filterCity.value);
  const specQ = normalize(el.filterSpec && el.filterSpec.value);
  const group = activeGroup();

  let rows;
  // Without an active group the Favoriten page stays on tiles — never A–Z.
  if (!group) {
    rows = [];
  } else if (state.viewGroupOnly) {
    // Group members (even if outside current product focus).
    rows = group.evoids.map((id) => {
      const found = doctorByEvoid(id);
      if (found) return found;
      return {
        evoid: id,
        title: '',
        firstname: '',
        lastname: `(EVOID ${id})`,
        specialization: 'Nicht im aktuellen Corpus',
        additionalspecialization: '',
        city: '',
      };
    });
  } else {
    // Explicit corpus browse to mark doctors for Speichern into the active group.
    rows = state.doctors.filter(matchesActiveProductFocus);
  }

  rows = rows.filter((doc) => {
    if (evoidQ && !normalize(doc.evoid).includes(evoidQ)) return false;
    if (cityQ && !normalize(doc.city).includes(cityQ)) return false;
    if (specQ) {
      const haupt = normalize(doc.specialization);
      const zusatz = normalize(doc.additionalspecialization);
      if (!haupt.includes(specQ) && !zusatz.includes(specQ)) return false;
    }
    if (nameQ) {
      const blob = normalize(
        [doc.title, doc.firstname, doc.lastname].filter(Boolean).join(' ')
      );
      if (!blob.includes(nameQ)) return false;
    }
    return true;
  });

  rows.sort((a, b) => {
    let cmp = 0;
    if (state.sortKey === 'evoid') cmp = compareDe(a.evoid, b.evoid);
    else cmp = compareDe(a[state.sortKey], b[state.sortKey]);
    if (cmp === 0) cmp = compareDe(a.lastname, b.lastname);
    if (cmp === 0) cmp = compareDe(a.firstname, b.firstname);
    return state.sortDir === 'asc' ? cmp : -cmp;
  });

  state.filtered = rows;
  const maxPage = Math.max(1, Math.ceil(rows.length / state.pageSize) || 1);
  if (state.page > maxPage) state.page = maxPage;
  renderTable();
  syncGroupControls();
}

function pageSlice() {
  const start = (state.page - 1) * state.pageSize;
  return state.filtered.slice(start, start + state.pageSize);
}

function metaBits(doc) {
  const bits = [];
  const title = text(doc.title).trim();
  const first = text(doc.firstname).trim();
  const haupt = text(doc.specialization).trim();
  const zusatz = text(doc.additionalspecialization).trim();
  const city = text(doc.city).trim();
  if (title) bits.push(`<span class="fav-meta-item" title="Titel">${escapeHtml(title)}</span>`);
  if (first) bits.push(`<span class="fav-meta-item" title="Vorname">${escapeHtml(first)}</span>`);
  if (haupt) bits.push(`<span class="fav-meta-item" title="Hauptfach">${escapeHtml(haupt)}</span>`);
  if (zusatz) bits.push(`<span class="fav-meta-item" title="Zusatzfach">${escapeHtml(zusatz)}</span>`);
  if (city) bits.push(`<span class="fav-meta-item" title="Ort">${escapeHtml(city)}</span>`);
  return bits.join('<span class="fav-meta-sep">·</span>');
}

function renderTable() {
  if (!el.tbody) return;
  const group = activeGroup();
  const groupSet = new Set(group ? group.evoids : []);
  const slice = pageSlice();

  if (el.resultsSummary) {
    const checked = state.checked.size;
    if (!group) {
      el.resultsSummary.textContent = 'Gruppe wählen, um Ärzte zu sehen.';
    } else if (state.viewGroupOnly) {
      el.resultsSummary.textContent = `Gruppe „${group.name}“ · ${state.filtered.length} von ${group.evoids.length} gespeichert · Seite ${state.page}`;
    } else {
      el.resultsSummary.textContent = `Corpus · ${state.filtered.length} Treffer · ${checked} markiert · Speichern → „${group.name}“`;
    }
  }

  if (!slice.length) {
    let emptyMsg = 'Keine Einträge.';
    if (!group) {
      emptyMsg = 'Gruppe anklicken, um gespeicherte Ärzte zu sehen.';
    } else if (state.viewGroupOnly) {
      emptyMsg = group.evoids.length
        ? 'Gespeicherte Ärzte noch nicht im geladenen Corpus — bitte warten oder Fokus wechseln.'
        : `Gruppe „${group.name}“ ist noch leer. „Corpus durchsuchen“ aktivieren, Ärzte markieren und Speichern.`;
    } else {
      emptyMsg = 'Keine Einträge für Filter / Fokus.';
    }
    el.tbody.innerHTML = `<tr><td colspan="3" class="empty">${escapeHtml(emptyMsg)}</td></tr>`;
  } else {
    const openKey = text(state.openEvoid);
    el.tbody.innerHTML = slice
      .map((doc) => {
        const key = doctorKey(doc);
        const checked = state.checked.has(key);
        const inGroup = groupSet.has(key);
        const openClass = openKey && key === openKey ? ' is-open' : '';
        const removeBtn = inGroup
          ? `<button type="button" class="btn btn-secondary btn-compact btn-remove-fav" data-remove-evoid="${escapeHtml(key)}" title="Aus Gruppe entfernen">Entfernen</button>`
          : '<span class="fav-not-in-group">–</span>';
        const lastname = escapeHtml(text(doc.lastname).trim() || '–');
        const meta = metaBits(doc);
        return `<tr class="doctor-row${inGroup ? ' is-in-group' : ''}${openClass}" tabindex="0" data-evoid="${escapeHtml(key)}" title="Details anzeigen">
          <td class="col-check"><input type="checkbox" class="fav-check" data-evoid="${escapeHtml(key)}" ${checked ? 'checked' : ''} aria-label="Favorit markieren" /></td>
          <td class="col-person cell-lastname">
            <button type="button" class="lastname-link fav-lastname" data-open-doctor="${escapeHtml(key)}">${lastname}</button>
            <div class="fav-meta">${meta || '<span class="fav-meta-item">–</span>'}</div>
          </td>
          <td class="col-remove">${removeBtn}</td>
        </tr>`;
      })
      .join('');
  }

  if (el.checkPage) {
    const keys = slice.map(doctorKey).filter(Boolean);
    el.checkPage.checked = keys.length > 0 && keys.every((k) => state.checked.has(k));
    el.checkPage.indeterminate =
      keys.some((k) => state.checked.has(k)) && !el.checkPage.checked;
  }

  const maxPage = Math.max(1, Math.ceil(state.filtered.length / state.pageSize) || 1);
  if (el.pageInfo) el.pageInfo.textContent = `Seite ${state.page} / ${maxPage}`;
  if (el.pagePrev) el.pagePrev.disabled = state.page <= 1;
  if (el.pageNext) el.pageNext.disabled = state.page >= maxPage;

  if (el.table) {
    el.table.querySelectorAll('th[data-sort]').forEach((th) => {
      const key = th.getAttribute('data-sort');
      const active = key === state.sortKey;
      th.setAttribute(
        'aria-sort',
        active ? (state.sortDir === 'asc' ? 'ascending' : 'descending') : 'none'
      );
      th.classList.toggle('is-sorted', active);
    });
  }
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

function closeDoctorDetail() {
  if (!el.doctorDetail) return;
  el.doctorDetail.hidden = true;
  state.openEvoid = null;
  setDetailLayoutOpen(false);
  markOpenDoctorRow();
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

async function refreshDoctorRelated(doc) {
  const key = doctorKey(doc);
  if (!key) return doc;
  try {
    const rows = await fetchRelatedBatch([key]);
    const row = rows.find((r) => doctorKey(r) === key);
    if (row) {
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
        'birthyear',
        'brands',
      ].forEach((field) => {
        if (row[field] != null && row[field] !== '') doc[field] = row[field];
      });
      // Keep list copy in sync for re-open.
      const idx = state.doctors.findIndex((d) => doctorKey(d) === key);
      if (idx >= 0) state.doctors[idx] = { ...state.doctors[idx], ...doc };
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
      rows.push(`<div><dt>${escapeHtml(label)}</dt><dd>${escapeHtml(display)}</dd></div>`);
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

function createGroup() {
  const name = text(el.groupName && el.groupName.value).trim();
  if (!name) {
    showBanner('Bitte einen Gruppennamen eingeben.', { error: true });
    el.groupName && el.groupName.focus();
    return;
  }
  if (state.groups.some((g) => normalize(g.name) === normalize(name))) {
    showBanner('Eine Gruppe mit diesem Namen existiert bereits.', { error: true });
    return;
  }
  const group = {
    id: uid(),
    name,
    evoids: [],
    updatedAt: new Date().toISOString(),
  };
  state.groups.push(group);
  persistGroups();
  selectGroup(group.id, { showMembers: true });
  if (el.groupName) el.groupName.value = name;
  showBanner(`Gruppe „${name}“ angelegt — noch leer. Corpus durchsuchen, um Ärzte hinzuzufügen.`);
}

function renameGroup() {
  const group = activeGroup();
  if (!group) return;
  const name = text(el.groupName && el.groupName.value).trim();
  if (!name) {
    showBanner('Bitte einen neuen Gruppennamen eingeben.', { error: true });
    return;
  }
  if (
    state.groups.some(
      (g) => g.id !== group.id && normalize(g.name) === normalize(name)
    )
  ) {
    showBanner('Eine andere Gruppe heißt bereits so.', { error: true });
    return;
  }
  group.name = name;
  group.updatedAt = new Date().toISOString();
  persistGroups();
  syncGroupSelect();
  showBanner(`Gruppe umbenannt in „${name}“.`);
  applyFilters();
}

function deleteGroup() {
  const group = activeGroup();
  if (!group) return;
  const ok = window.confirm(
    `Gruppe „${group.name}“ mit ${group.evoids.length} Ärzten wirklich löschen?`
  );
  if (!ok) return;
  state.groups = state.groups.filter((g) => g.id !== group.id);
  if (el.groupName) el.groupName.value = '';
  persistGroups();
  selectGroup('', { showMembers: false });
  showBanner(`Gruppe „${group.name}“ gelöscht.`);
}

function saveCheckedToGroup() {
  const group = activeGroup();
  if (!group) {
    showBanner('Bitte zuerst eine Gruppe wählen oder anlegen.', { error: true });
    return;
  }
  if (!state.checked.size) {
    showBanner('Keine Ärzte markiert.', { error: true });
    return;
  }
  const before = new Set(group.evoids);
  let added = 0;
  for (const id of state.checked) {
    if (!before.has(id)) {
      before.add(id);
      added += 1;
    }
  }
  group.evoids = [...before];
  group.updatedAt = new Date().toISOString();
  persistGroups();
  syncGroupSelect();
  showBanner(
    added
      ? `${added} Arzt/Ärzte zu „${group.name}“ hinzugefügt (${group.evoids.length} gesamt).`
      : `Alle markierten Ärzte waren bereits in „${group.name}“.`
  );
  state.viewGroupOnly = true;
  if (el.viewGroupOnly) el.viewGroupOnly.checked = true;
  state.checked.clear();
  state.page = 1;
  applyFilters();
}

function removeDoctorFromGroup(evoid) {
  const group = activeGroup();
  if (!group) return;
  const key = text(evoid).trim();
  if (!key) return;
  const next = group.evoids.filter((id) => id !== key);
  if (next.length === group.evoids.length) return;
  group.evoids = next;
  group.updatedAt = new Date().toISOString();
  state.checked.delete(key);
  persistGroups();
  syncGroupSelect();
  showBanner(`Arzt ${key} aus „${group.name}“ entfernt.`);
  applyFilters();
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

async function loadPage() {
  // Groups already painted synchronously; stay on tiles until a group is opened.
  if (state.groups.length) {
    showBanner(
      `${state.groups.length} gespeicherte Gruppe(n). Klicken Sie eine Kachel, um Ärzte zu öffnen.`
    );
  } else {
    showBanner('Noch keine Favoriten-Gruppen. Legen Sie unten eine an.');
  }
  setLoading(true, 'Ärztedaten werden geladen…', 'Corpus');
  try {
    const doctors = await fetchDoctors();
    // Keep full doctor rows so the detail pane matches the main Ärzte list.
    state.doctors = Array.isArray(doctors) ? doctors : [];
    setLoading(false);
    applyFilters();
    syncMembersPanel();
    if (!activeGroup()) {
      showBanner(
        state.groups.length
          ? `${state.groups.length} Gruppe(n) · Corpus bereit. Klicken Sie eine Gruppe.`
          : 'Corpus bereit. Legen Sie eine Gruppe an, um Favoriten zu speichern.'
      );
    }
  } catch (err) {
    setLoading(false);
    state.doctors = [];
    state.filtered = [];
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

  if (el.groupSelect) {
    el.groupSelect.addEventListener('change', () => {
      selectGroup(el.groupSelect.value || '');
    });
  }
  if (el.groupList) {
    el.groupList.addEventListener('click', (event) => {
      const target = event.target;
      if (!target || !target.closest) return;
      const btn = target.closest('button.favoriten-group-card');
      if (!btn || !el.groupList.contains(btn)) return;
      event.preventDefault();
      event.stopPropagation();
      const id = btn.getAttribute('data-group-id') || '';
      if (!id) return;
      selectGroup(id, { showMembers: true });
    });
  }

  if (el.btnCreate) el.btnCreate.addEventListener('click', () => createGroup());
  if (el.btnRename) el.btnRename.addEventListener('click', () => renameGroup());
  if (el.btnDelete) el.btnDelete.addEventListener('click', () => deleteGroup());
  if (el.btnSave) el.btnSave.addEventListener('click', () => saveCheckedToGroup());

  if (el.groupName) {
    el.groupName.addEventListener('keydown', (event) => {
      if (event.key !== 'Enter') return;
      event.preventDefault();
      if (activeGroup()) renameGroup();
      else createGroup();
    });
  }

  const onFilter = () => {
    state.page = 1;
    applyFilters();
  };
  ['filterName', 'filterEvoid', 'filterCity', 'filterSpec'].forEach((key) => {
    if (el[key]) el[key].addEventListener('input', onFilter);
  });
  if (el.btnReset) {
    el.btnReset.addEventListener('click', () => {
      if (el.filterName) el.filterName.value = '';
      if (el.filterEvoid) el.filterEvoid.value = '';
      if (el.filterCity) el.filterCity.value = '';
      if (el.filterSpec) el.filterSpec.value = '';
      state.page = 1;
      applyFilters();
    });
  }
  if (el.viewGroupOnly) {
    el.viewGroupOnly.addEventListener('change', () => {
      // Checked = members only; unchecked = corpus browse to add into active group.
      state.viewGroupOnly = Boolean(el.viewGroupOnly.checked);
      state.page = 1;
      state.checked.clear();
      if (!activeGroup()) {
        state.viewGroupOnly = true;
        el.viewGroupOnly.checked = true;
        showBanner('Bitte zuerst eine Gruppe wählen.', { error: true });
      }
      applyFilters();
    });
  }

  if (el.pageSize) {
    el.pageSize.addEventListener('change', () => {
      const n = Number(el.pageSize.value);
      state.pageSize = PAGE_SIZES.includes(n) ? n : 50;
      state.page = 1;
      applyFilters();
    });
  }
  if (el.pagePrev) {
    el.pagePrev.addEventListener('click', () => {
      if (state.page > 1) {
        state.page -= 1;
        renderTable();
      }
    });
  }
  if (el.pageNext) {
    el.pageNext.addEventListener('click', () => {
      const maxPage = Math.max(1, Math.ceil(state.filtered.length / state.pageSize) || 1);
      if (state.page < maxPage) {
        state.page += 1;
        renderTable();
      }
    });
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
          state.sortDir = 'asc';
        }
        applyFilters();
      });
    });
  }

  if (el.checkPage) {
    el.checkPage.addEventListener('change', () => {
      const keys = pageSlice().map(doctorKey).filter(Boolean);
      if (el.checkPage.checked) keys.forEach((k) => state.checked.add(k));
      else keys.forEach((k) => state.checked.delete(k));
      renderTable();
    });
  }

  if (el.tbody) {
    el.tbody.addEventListener('change', (event) => {
      const input =
        event.target && event.target.closest
          ? event.target.closest('input.fav-check')
          : null;
      if (!input) return;
      const key = input.getAttribute('data-evoid');
      if (!key) return;
      if (input.checked) state.checked.add(key);
      else state.checked.delete(key);
      renderTable();
    });
    el.tbody.addEventListener('click', (event) => {
      const target = event.target;
      if (!target || !target.closest) return;
      if (target.closest('input.fav-check') || target.closest('.col-check')) return;
      const removeBtn = target.closest('button.btn-remove-fav');
      if (removeBtn) {
        event.preventDefault();
        event.stopPropagation();
        removeDoctorFromGroup(removeBtn.getAttribute('data-remove-evoid'));
        return;
      }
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
      const row =
        event.target && event.target.closest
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
// Synchronous first paint of saved groups (localStorage), then async corpus.
hydrateGroupsFromStorage();
loadPage();
