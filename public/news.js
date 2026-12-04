'use strict';

/**
 * News · Delta Trace — PubMed + Medienpräsenz in the selected window from today.
 * PubMed uses Fokus HCPs with ORCID; Medienpräsenz includes Fokus HCPs without ORCID.
 * Author name opens shared NeoTargetDoctorDetail pane (Nachname bold).
 */
(function () {
  const RANGES = {
    '1w': { label: '1 Woche', days: 7 },
    '2w': { label: '2 Wochen', days: 14 },
    '1m': { label: '1 Monat', months: 1 },
    '2m': { label: '2 Monate', months: 2 },
    '6m': { label: '6 Monate', months: 6 },
    '1y': { label: '1 Jahr', months: 12 },
    '2y': { label: '2 Jahre', months: 24 },
  };

  const PAGE_SIZE = 25;
  const PAGER_THRESHOLD = 100;
  /** Show spinner only if the section is still waiting after this delay. */
  const WAIT_SPINNER_MS = 3000;

  const Detail = window.NeoTargetDoctorDetail;
  if (!Detail) {
    throw new Error('NeoTargetDoctorDetail missing — load /doctor-detail.js before news.js');
  }

  const state = {
    range: '1w',
    pubPage: 1,
    mediaPage: 1,
    pubTotal: 0,
    mediaTotal: 0,
    pubPages: 1,
    mediaPages: 1,
    pubRequestId: 0,
    mediaRequestId: 0,
    pubWaitTimer: null,
    mediaWaitTimer: null,
    openEvoid: null,
    doctorsByEvoid: new Map(),
    doctorsPromise: null,
  };

  const el = {
    tabs: document.getElementById('news-range-tabs'),
    panel: document.getElementById('news-panel'),
    window: document.getElementById('news-window'),
    logout: document.getElementById('btn-logout'),
    pubStatus: document.getElementById('news-pub-status'),
    pubWait: document.getElementById('news-pub-wait'),
    pubList: document.getElementById('news-pub-list'),
    pubPager: document.getElementById('news-pub-pager'),
    pubEmpty: document.getElementById('news-pub-empty'),
    mediaStatus: document.getElementById('news-media-status'),
    mediaWait: document.getElementById('news-media-wait'),
    mediaList: document.getElementById('news-media-list'),
    mediaPager: document.getElementById('news-media-pager'),
    mediaEmpty: document.getElementById('news-media-empty'),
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
    const openKey = text(state.openEvoid);
    document.querySelectorAll('.news-pub-list [data-open-doctor]').forEach((btn) => {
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
      if (state.pubPage > 1) url.searchParams.set('page', String(state.pubPage));
      else url.searchParams.delete('page');
      if (state.mediaPage > 1) url.searchParams.set('mediaPage', String(state.mediaPage));
      else url.searchParams.delete('mediaPage');
      window.history.replaceState({}, '', url.pathname + url.search);
    } catch {
      // ignore
    }
  }

  function setStatus(node, message, { error = false } = {}) {
    if (!node) return;
    if (!message) {
      node.hidden = true;
      node.textContent = '';
      node.classList.remove('is-error');
      return;
    }
    node.hidden = false;
    node.textContent = message;
    node.classList.toggle('is-error', Boolean(error));
  }

  function clearWaitSpinner(which) {
    if (which === 'pub') {
      if (state.pubWaitTimer) {
        clearTimeout(state.pubWaitTimer);
        state.pubWaitTimer = null;
      }
      if (el.pubWait) el.pubWait.hidden = true;
      return;
    }
    if (state.mediaWaitTimer) {
      clearTimeout(state.mediaWaitTimer);
      state.mediaWaitTimer = null;
    }
    if (el.mediaWait) el.mediaWait.hidden = true;
  }

  function armWaitSpinner(which, reqId) {
    clearWaitSpinner(which);
    const waitEl = which === 'pub' ? el.pubWait : el.mediaWait;
    if (!waitEl) return;
    const timerKey = which === 'pub' ? 'pubWaitTimer' : 'mediaWaitTimer';
    const idKey = which === 'pub' ? 'pubRequestId' : 'mediaRequestId';
    state[timerKey] = setTimeout(() => {
      state[timerKey] = null;
      if (state[idKey] !== reqId) return;
      waitEl.hidden = false;
    }, WAIT_SPINNER_MS);
  }

  function renderFeedItems(listEl, items, { secondaryKey = 'journal', showDescription = false } = {}) {
    if (!listEl) return;
    if (!items.length) {
      listEl.hidden = true;
      listEl.innerHTML = '';
      return;
    }
    listEl.hidden = false;
    listEl.innerHTML = items
      .map((item) => {
        const title = escapeHtml(item.title || 'Ohne Titel');
        const href = escapeHtml(item.url || '#');
        const rawDate = text(item && item.datePublished).trim();
        const dateLabel = formatPubDate(rawDate);
        const dateHtml = dateLabel
          ? rawDate
            ? `<time class="news-pub-date" datetime="${escapeHtml(rawDate)}">${escapeHtml(dateLabel)}</time>`
            : `<span class="news-pub-date">${escapeHtml(dateLabel)}</span>`
          : '';
        const secondary = escapeHtml(item[secondaryKey] || '');
        const nameInner = formatAuthorNameHtml(item);
        const evoid = escapeHtml(text(item.evoid).trim());
        const metaBits = [dateHtml, secondary].filter(Boolean).join(' · ');
        const descRaw = showDescription ? text(item && item.description).trim() : '';
        const descHtml = descRaw
          ? `<p class="news-pub-desc">${escapeHtml(descRaw.length > 160 ? `${descRaw.slice(0, 157)}…` : descRaw)}</p>`
          : '';
        const nameHtml = nameInner
          ? evoid
            ? `<button type="button" class="news-pub-author" data-open-doctor="${evoid}">${nameInner}</button>`
            : `<span class="news-pub-author-static">${nameInner}</span>`
          : '';
        return `<li class="news-pub-item">
          <a class="news-pub-title" href="${href}" target="_blank" rel="noopener noreferrer">${title}</a>
          <p class="news-pub-meta-line">${metaBits}</p>
          ${descHtml}
          ${nameHtml ? `<p class="news-pub-person">${nameHtml}</p>` : ''}
        </li>`;
      })
      .join('');
    markOpenAuthor();
  }

  function renderPager(pagerEl, { total, page, pages }) {
    if (!pagerEl) return;
    const show = total >= PAGER_THRESHOLD && pages > 1;
    if (!show) {
      pagerEl.hidden = true;
      pagerEl.innerHTML = '';
      return;
    }
    pagerEl.hidden = false;
    const prevDisabled = page <= 1 ? ' disabled' : '';
    const nextDisabled = page >= pages ? ' disabled' : '';
    pagerEl.innerHTML = `
      <button type="button" class="news-pager-btn" data-page="prev"${prevDisabled}>Zurück</button>
      <span class="news-pager-status">Seite ${page} / ${pages}</span>
      <button type="button" class="news-pager-btn" data-page="next"${nextDisabled}>Weiter</button>
    `;
  }

  async function loadPublications() {
    const reqId = ++state.pubRequestId;
    if (el.pubEmpty) el.pubEmpty.hidden = true;
    if (el.pubList) {
      el.pubList.hidden = true;
      el.pubList.innerHTML = '';
    }
    if (el.pubPager) el.pubPager.hidden = true;
    setStatus(el.pubStatus, 'PubMed-Einträge werden geladen…');
    armWaitSpinner('pub', reqId);

    try {
      const qs = new URLSearchParams({
        range: state.range,
        page: String(state.pubPage),
        pageSize: String(PAGE_SIZE),
      });
      const res = await fetch(`/api/news/publications?${qs}`, {
        headers: { Accept: 'application/json' },
        credentials: 'same-origin',
        cache: 'no-store',
      });
      if (reqId !== state.pubRequestId) return;
      if (res.status === 401) {
        clearWaitSpinner('pub');
        window.location.href = '/login';
        return;
      }
      const data = await res.json();
      if (reqId !== state.pubRequestId) return;
      if (!res.ok || !data || data.success === false) {
        throw new Error((data && data.error) || 'Laden fehlgeschlagen.');
      }

      state.pubTotal = Number(data.total) || 0;
      state.pubPages = Number(data.pages) || 1;
      state.pubPage = Number(data.page) || 1;

      const bounds = rangeBounds(state.range);
      if (el.window) {
        el.window.textContent = `Zeitfenster: ${formatDe(bounds.start)} – ${formatDe(bounds.end)} (${bounds.label})`;
      }

      const items = Array.isArray(data.items) ? data.items : [];
      clearWaitSpinner('pub');
      setStatus(el.pubStatus, '');
      if (!state.pubTotal) {
        if (el.pubEmpty) el.pubEmpty.hidden = false;
        renderFeedItems(el.pubList, []);
      } else {
        if (el.pubEmpty) el.pubEmpty.hidden = true;
        renderFeedItems(el.pubList, items, { secondaryKey: 'journal' });
      }
      renderPager(el.pubPager, {
        total: state.pubTotal,
        page: state.pubPage,
        pages: state.pubPages,
      });
      syncUrl();
    } catch (err) {
      if (reqId !== state.pubRequestId) return;
      clearWaitSpinner('pub');
      setStatus(el.pubStatus, err.message || 'Publikationen konnten nicht geladen werden.', {
        error: true,
      });
      if (el.pubEmpty) el.pubEmpty.hidden = true;
      renderFeedItems(el.pubList, []);
      renderPager(el.pubPager, { total: 0, page: 1, pages: 1 });
    }
  }

  async function loadMedia() {
    const reqId = ++state.mediaRequestId;
    if (el.mediaEmpty) el.mediaEmpty.hidden = true;
    if (el.mediaList) {
      el.mediaList.hidden = true;
      el.mediaList.innerHTML = '';
    }
    if (el.mediaPager) el.mediaPager.hidden = true;
    setStatus(el.mediaStatus, 'Medienpräsenz wird geladen…');
    armWaitSpinner('media', reqId);

    try {
      const qs = new URLSearchParams({
        range: state.range,
        page: String(state.mediaPage),
        pageSize: String(PAGE_SIZE),
      });
      const res = await fetch(`/api/news/media?${qs}`, {
        headers: { Accept: 'application/json' },
        credentials: 'same-origin',
        cache: 'no-store',
      });
      if (reqId !== state.mediaRequestId) return;
      if (res.status === 401) {
        clearWaitSpinner('media');
        window.location.href = '/login';
        return;
      }
      const data = await res.json();
      if (reqId !== state.mediaRequestId) return;
      if (!res.ok || !data || data.success === false) {
        throw new Error((data && data.error) || 'Laden fehlgeschlagen.');
      }

      state.mediaTotal = Number(data.total) || 0;
      state.mediaPages = Number(data.pages) || 1;
      state.mediaPage = Number(data.page) || 1;

      const items = Array.isArray(data.items) ? data.items : [];
      clearWaitSpinner('media');
      setStatus(el.mediaStatus, '');
      if (!state.mediaTotal) {
        if (el.mediaEmpty) el.mediaEmpty.hidden = false;
        renderFeedItems(el.mediaList, []);
      } else {
        if (el.mediaEmpty) el.mediaEmpty.hidden = true;
        renderFeedItems(el.mediaList, items, {
          secondaryKey: 'outlet',
          showDescription: true,
        });
      }
      renderPager(el.mediaPager, {
        total: state.mediaTotal,
        page: state.mediaPage,
        pages: state.mediaPages,
      });
      syncUrl();
    } catch (err) {
      if (reqId !== state.mediaRequestId) return;
      clearWaitSpinner('media');
      setStatus(el.mediaStatus, err.message || 'Medienpräsenz konnte nicht geladen werden.', {
        error: true,
      });
      if (el.mediaEmpty) el.mediaEmpty.hidden = true;
      renderFeedItems(el.mediaList, []);
      renderPager(el.mediaPager, { total: 0, page: 1, pages: 1 });
    }
  }

  function loadFeeds() {
    loadPublications();
    loadMedia();
  }

  function setRange(key, { resetPage = true } = {}) {
    const id = RANGES[key] ? key : '1w';
    state.range = id;
    if (resetPage) {
      state.pubPage = 1;
      state.mediaPage = 1;
    }
    const bounds = rangeBounds(id);
    if (el.window) {
      el.window.textContent = `Zeitfenster: ${formatDe(bounds.start)} – ${formatDe(bounds.end)} (${bounds.label})`;
    }
    syncTabUi(id);
    syncUrl();
    loadFeeds();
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

  function bindPager(pagerEl, which) {
    if (!pagerEl) return;
    pagerEl.addEventListener('click', (event) => {
      const btn = event.target && event.target.closest
        ? event.target.closest('[data-page]')
        : null;
      if (!btn || btn.disabled) return;
      const dir = btn.getAttribute('data-page');
      if (which === 'pub') {
        if (dir === 'prev' && state.pubPage > 1) {
          state.pubPage -= 1;
          loadPublications();
        } else if (dir === 'next' && state.pubPage < state.pubPages) {
          state.pubPage += 1;
          loadPublications();
        }
      } else if (which === 'media') {
        if (dir === 'prev' && state.mediaPage > 1) {
          state.mediaPage -= 1;
          loadMedia();
        } else if (dir === 'next' && state.mediaPage < state.mediaPages) {
          state.mediaPage += 1;
          loadMedia();
        }
      }
    });
  }

  function bindAuthorClicks(listEl, statusEl) {
    if (!listEl) return;
    listEl.addEventListener('click', async (event) => {
      const btn = event.target && event.target.closest
        ? event.target.closest('[data-open-doctor]')
        : null;
      if (!btn || !listEl.contains(btn)) return;
      event.preventDefault();
      const key = btn.getAttribute('data-open-doctor') || '';
      try {
        await ensureDoctorsLoaded();
        const doc = findDoctorByEvoid(key);
        if (!doc) {
          setStatus(statusEl, 'Personendaten für diese Autorin / diesen Autor nicht gefunden.', {
            error: true,
          });
          return;
        }
        await openDoctorDetail(doc);
      } catch (err) {
        setStatus(statusEl, err.message || 'Personendetails konnten nicht geöffnet werden.', {
          error: true,
        });
      }
    });
  }

  function initialState() {
    let range = '1w';
    let pubPage = 1;
    let mediaPage = 1;
    try {
      const qs = new URLSearchParams(window.location.search);
      const qRange = qs.get('range');
      if (qRange && RANGES[qRange]) range = qRange;
      const qPage = Number(qs.get('page'));
      if (Number.isFinite(qPage) && qPage >= 1) pubPage = Math.floor(qPage);
      const qMedia = Number(qs.get('mediaPage'));
      if (Number.isFinite(qMedia) && qMedia >= 1) mediaPage = Math.floor(qMedia);
    } catch {
      // ignore
    }
    return { range, pubPage, mediaPage };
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
  bindPager(el.pubPager, 'pub');
  bindPager(el.mediaPager, 'media');
  bindAuthorClicks(el.pubList, el.pubStatus);
  bindAuthorClicks(el.mediaList, el.mediaStatus);
  ensureDoctorsLoaded().catch(() => {});
  const init = initialState();
  state.pubPage = init.pubPage;
  state.mediaPage = init.mediaPage;
  setRange(init.range, { resetPage: false });
})();
