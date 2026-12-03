'use strict';

/**
 * News · Delta Trace — PubMed publications in the selected window from today.
 * Corpus: Fokus HCPs that already have an ORCID.
 * Author name opens shared NeoTargetDoctorDetail pane.
 */
(function () {
  const RANGES = {
    '1w': { label: '1 Woche', days: 7 },
    '2w': { label: '2 Wochen', days: 14 },
    '1m': { label: '1 Monat', months: 1 },
    '2m': { label: '2 Monate', months: 2 },
    '6m': { label: '6 Monate', months: 6 },
    '1y': { label: '1 Jahr', months: 12 },
  };

  const PAGE_SIZE = 25;
  const PAGER_THRESHOLD = 100;

  const Detail = window.NeoTargetDoctorDetail;
  if (!Detail) {
    throw new Error('NeoTargetDoctorDetail missing — load /doctor-detail.js before news.js');
  }

  const state = {
    range: '1w',
    page: 1,
    total: 0,
    pages: 1,
    loading: false,
    requestId: 0,
    openEvoid: null,
    doctorsByEvoid: new Map(),
    doctorsPromise: null,
  };

  const el = {
    tabs: document.getElementById('news-range-tabs'),
    panel: document.getElementById('news-panel'),
    window: document.getElementById('news-window'),
    logout: document.getElementById('btn-logout'),
    meta: document.getElementById('news-pub-meta'),
    status: document.getElementById('news-pub-status'),
    list: document.getElementById('news-pub-list'),
    pager: document.getElementById('news-pub-pager'),
    empty: document.getElementById('news-pub-empty'),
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

  function escapeHtml(value) {
    return String(value == null ? '' : value)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function text(value) {
    if (value === null || value === undefined) return '';
    return String(value);
  }

  function doctorKey(doc) {
    return text(doc && doc.evoid).trim();
  }

  function formatDe(date) {
    try {
      return date.toLocaleDateString('de-AT', {
        year: 'numeric',
        month: 'long',
        day: 'numeric',
      });
    } catch {
      return date.toISOString().slice(0, 10);
    }
  }

  /** Title + Vorname normal; Nachname bold. Falls back to full name. */
  function formatAuthorNameHtml(item) {
    const family = escapeHtml(text(item && item.lastname).trim());
    const given = escapeHtml(text(item && item.firstname).trim());
    const title = escapeHtml(text(item && item.nameTitle).trim());
    if (family) {
      const lead = [title, given].filter(Boolean).join(' ');
      const bold = `<span class="news-pub-author-family">${family}</span>`;
      return lead ? `${lead} ${bold}` : bold;
    }
    return escapeHtml(text(item && item.name).trim());
  }

  function formatPubDate(iso) {
    const t = Date.parse(iso || '');
    if (!Number.isFinite(t)) return String(iso || '').slice(0, 10);
    try {
      return new Date(t).toLocaleDateString('de-AT', {
        year: 'numeric',
        month: 'short',
        day: 'numeric',
      });
    } catch {
      return String(iso || '').slice(0, 10);
    }
  }

  function startOfDay(d) {
    const x = new Date(d);
    x.setHours(0, 0, 0, 0);
    return x;
  }

  function rangeBounds(key) {
    const meta = RANGES[key] || RANGES['1w'];
    const end = startOfDay(new Date());
    const start = new Date(end);
    if (meta.days) start.setDate(start.getDate() - meta.days);
    else if (meta.months) start.setMonth(start.getMonth() - meta.months);
    return { start, end, label: meta.label };
  }

  function findDoctorByEvoid(evoid) {
    const key = text(evoid).trim();
    if (!key) return null;
    return state.doctorsByEvoid.get(key) || null;
  }

  function markOpenAuthor() {
    if (!el.list) return;
    const openKey = text(state.openEvoid);
    el.list.querySelectorAll('[data-open-doctor]').forEach((btn) => {
      btn.classList.toggle('is-open', Boolean(openKey) && btn.getAttribute('data-open-doctor') === openKey);
    });
  }

  async function ensureDoctorsLoaded() {
    if (state.doctorsByEvoid.size) return;
    if (state.doctorsPromise) return state.doctorsPromise;
    state.doctorsPromise = (async () => {
      const res = await fetch('/api/doctors', {
        headers: { Accept: 'application/json' },
        credentials: 'same-origin',
        cache: 'no-store',
      });
      if (res.status === 401) {
        window.location.href = '/login';
        return;
      }
      const data = await res.json();
      if (!res.ok || !data || data.success === false) {
        throw new Error((data && data.error) || 'Ärztedaten konnten nicht geladen werden.');
      }
      const map = new Map();
      for (const doc of Array.isArray(data.doctors) ? data.doctors : []) {
        const key = doctorKey(doc);
        if (key) map.set(key, doc);
      }
      state.doctorsByEvoid = map;
    })();
    try {
      await state.doctorsPromise;
    } finally {
      state.doctorsPromise = null;
    }
  }

  async function openDoctorDetail(doc) {
    await Detail.open(doc);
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
        markOpenAuthor();
      },
      markOpenRow: markOpenAuthor,
      findDoctor: findDoctorByEvoid,
      mergeDoctorPatch(patch) {
        if (!patch || !patch.evoid) return;
        const key = text(patch.evoid).trim();
        const doc = state.doctorsByEvoid.get(key);
        if (!doc) return;
        if (patch.brands) doc.brands = patch.brands;
      },
    });
    Detail.bindChrome();
  }

  function syncTabUi(id) {
    if (!el.tabs) return;
    el.tabs.querySelectorAll('[role="tab"]').forEach((tab) => {
      const active = tab.getAttribute('data-range') === id;
      tab.setAttribute('aria-selected', active ? 'true' : 'false');
      tab.tabIndex = active ? 0 : -1;
      tab.classList.toggle('is-active', active);
      if (active && el.panel) el.panel.setAttribute('aria-labelledby', tab.id);
    });
  }

  function syncUrl() {
    try {
      const url = new URL(window.location.href);
      url.searchParams.set('range', state.range);
      if (state.page > 1) url.searchParams.set('page', String(state.page));
      else url.searchParams.delete('page');
      window.history.replaceState({}, '', url.pathname + url.search);
    } catch {
      // ignore
    }
  }

  function setStatus(message, { error = false } = {}) {
    if (!el.status) return;
    if (!message) {
      el.status.hidden = true;
      el.status.textContent = '';
      el.status.classList.remove('is-error');
      return;
    }
    el.status.hidden = false;
    el.status.textContent = message;
    el.status.classList.toggle('is-error', Boolean(error));
  }

  function renderItems(items) {
    if (!el.list) return;
    if (!items.length) {
      el.list.hidden = true;
      el.list.innerHTML = '';
      return;
    }
    el.list.hidden = false;
    el.list.innerHTML = items
      .map((item) => {
        const title = escapeHtml(item.title || 'Ohne Titel');
        const href = escapeHtml(item.url || '#');
        const date = escapeHtml(formatPubDate(item.datePublished));
        const journal = escapeHtml(item.journal || '');
        const nameInner = formatAuthorNameHtml(item);
        const evoid = escapeHtml(text(item.evoid).trim());
        const metaBits = [date, journal].filter(Boolean).join(' · ');
        const nameHtml = nameInner
          ? evoid
            ? `<button type="button" class="news-pub-author" data-open-doctor="${evoid}">${nameInner}</button>`
            : `<span class="news-pub-author-static">${nameInner}</span>`
          : '';
        return `<li class="news-pub-item">
          <a class="news-pub-title" href="${href}" target="_blank" rel="noopener noreferrer">${title}</a>
          <p class="news-pub-meta-line">${metaBits}</p>
          ${nameHtml ? `<p class="news-pub-person">${nameHtml}</p>` : ''}
        </li>`;
      })
      .join('');
    markOpenAuthor();
  }

  function renderPager() {
    if (!el.pager) return;
    const show = state.total >= PAGER_THRESHOLD && state.pages > 1;
    if (!show) {
      el.pager.hidden = true;
      el.pager.innerHTML = '';
      return;
    }
    el.pager.hidden = false;
    const prevDisabled = state.page <= 1 ? ' disabled' : '';
    const nextDisabled = state.page >= state.pages ? ' disabled' : '';
    el.pager.innerHTML = `
      <button type="button" class="news-pager-btn" data-page="prev"${prevDisabled}>Zurück</button>
      <span class="news-pager-status">Seite ${state.page} / ${state.pages}</span>
      <button type="button" class="news-pager-btn" data-page="next"${nextDisabled}>Weiter</button>
    `;
  }

  async function loadPublications() {
    const reqId = ++state.requestId;
    state.loading = true;
    if (el.empty) el.empty.hidden = true;
    if (el.list) {
      el.list.hidden = true;
      el.list.innerHTML = '';
    }
    if (el.pager) el.pager.hidden = true;
    setStatus('PubMed-Einträge werden geladen…');
    if (el.meta) el.meta.textContent = '';

    try {
      const qs = new URLSearchParams({
        range: state.range,
        page: String(state.page),
        pageSize: String(PAGE_SIZE),
      });
      const res = await fetch(`/api/news/publications?${qs}`, {
        headers: { Accept: 'application/json' },
        credentials: 'same-origin',
        cache: 'no-store',
      });
      if (reqId !== state.requestId) return;
      if (res.status === 401) {
        window.location.href = '/login';
        return;
      }
      const data = await res.json();
      if (reqId !== state.requestId) return;
      if (!res.ok || !data || data.success === false) {
        throw new Error((data && data.error) || 'Laden fehlgeschlagen.');
      }

      state.total = Number(data.total) || 0;
      state.pages = Number(data.pages) || 1;
      state.page = Number(data.page) || 1;

      const bounds = rangeBounds(state.range);
      if (el.window) {
        el.window.textContent = `Zeitfenster: ${formatDe(bounds.start)} – ${formatDe(bounds.end)} (${bounds.label})`;
      }
      if (el.meta) {
        const corpus = Number(data.corpusSize) || 0;
        el.meta.textContent = state.total
          ? `${state.total.toLocaleString('de-AT')} PubMed-Treffer · ${corpus} ORCID-HCPs`
          : `${corpus} ORCID-HCPs geprüft`;
      }

      const items = Array.isArray(data.items) ? data.items : [];
      if (!state.total) {
        setStatus('');
        if (el.empty) el.empty.hidden = false;
        renderItems([]);
        renderPager();
      } else {
        setStatus('');
        if (el.empty) el.empty.hidden = true;
        renderItems(items);
        renderPager();
      }
      syncUrl();
    } catch (err) {
      if (reqId !== state.requestId) return;
      setStatus(err.message || 'Publikationen konnten nicht geladen werden.', { error: true });
      if (el.empty) el.empty.hidden = true;
      renderItems([]);
      renderPager();
    } finally {
      if (reqId === state.requestId) state.loading = false;
    }
  }

  function setRange(key, { resetPage = true } = {}) {
    const id = RANGES[key] ? key : '1w';
    state.range = id;
    if (resetPage) state.page = 1;
    const bounds = rangeBounds(id);
    if (el.window) {
      el.window.textContent = `Zeitfenster: ${formatDe(bounds.start)} – ${formatDe(bounds.end)} (${bounds.label})`;
    }
    syncTabUi(id);
    syncUrl();
    loadPublications();
  }

  function bindTabs() {
    if (!el.tabs) return;
    el.tabs.addEventListener('click', (event) => {
      const tab = event.target && event.target.closest
        ? event.target.closest('[role="tab"][data-range]')
        : null;
      if (!tab || !el.tabs.contains(tab)) return;
      event.preventDefault();
      setRange(tab.getAttribute('data-range'));
    });
    el.tabs.addEventListener('keydown', (event) => {
      const tabs = [...el.tabs.querySelectorAll('[role="tab"]')];
      const current = document.activeElement;
      const idx = tabs.indexOf(current);
      if (idx < 0) return;
      let next = -1;
      if (event.key === 'ArrowRight' || event.key === 'ArrowDown') next = (idx + 1) % tabs.length;
      else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') {
        next = (idx - 1 + tabs.length) % tabs.length;
      } else if (event.key === 'Home') next = 0;
      else if (event.key === 'End') next = tabs.length - 1;
      if (next < 0) return;
      event.preventDefault();
      tabs[next].focus();
      setRange(tabs[next].getAttribute('data-range'));
    });
  }

  function bindPager() {
    if (!el.pager) return;
    el.pager.addEventListener('click', (event) => {
      const btn = event.target && event.target.closest
        ? event.target.closest('[data-page]')
        : null;
      if (!btn || btn.disabled) return;
      const which = btn.getAttribute('data-page');
      if (which === 'prev' && state.page > 1) {
        state.page -= 1;
        loadPublications();
      } else if (which === 'next' && state.page < state.pages) {
        state.page += 1;
        loadPublications();
      }
    });
  }

  function bindAuthorClicks() {
    if (!el.list) return;
    el.list.addEventListener('click', async (event) => {
      const btn = event.target && event.target.closest
        ? event.target.closest('[data-open-doctor]')
        : null;
      if (!btn || !el.list.contains(btn)) return;
      event.preventDefault();
      const key = btn.getAttribute('data-open-doctor') || '';
      try {
        await ensureDoctorsLoaded();
        const doc = findDoctorByEvoid(key);
        if (!doc) {
          setStatus('Personendaten für diese Autorin / diesen Autor nicht gefunden.', {
            error: true,
          });
          return;
        }
        await openDoctorDetail(doc);
      } catch (err) {
        setStatus(err.message || 'Personendetails konnten nicht geöffnet werden.', {
          error: true,
        });
      }
    });
  }

  function initialState() {
    let range = '1w';
    let page = 1;
    try {
      const qs = new URLSearchParams(window.location.search);
      const qRange = qs.get('range');
      if (qRange && RANGES[qRange]) range = qRange;
      const qPage = Number(qs.get('page'));
      if (Number.isFinite(qPage) && qPage >= 1) page = Math.floor(qPage);
    } catch {
      // ignore
    }
    return { range, page };
  }

  if (el.logout) {
    el.logout.addEventListener('click', async () => {
      try {
        await fetch('/api/logout', { method: 'POST', credentials: 'same-origin' });
      } catch {
        // still redirect
      }
      window.location.href = '/login';
    });
  }

  initDoctorDetailModule();
  bindTabs();
  bindPager();
  bindAuthorClicks();
  // Warm doctor corpus in parallel so author clicks open quickly.
  ensureDoctorsLoaded().catch(() => {});
  const init = initialState();
  state.page = init.page;
  setRange(init.range, { resetPage: false });
})();
