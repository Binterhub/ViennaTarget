'use strict';

/**
 * News · Delta Trace — interval register from today.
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

  const el = {
    tabs: document.getElementById('news-range-tabs'),
    panel: document.getElementById('news-panel'),
    window: document.getElementById('news-window'),
    logout: document.getElementById('btn-logout'),
  };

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

  function setRange(key) {
    const id = RANGES[key] ? key : '1w';
    const bounds = rangeBounds(id);
    if (el.window) {
      el.window.textContent = `Zeitfenster: ${formatDe(bounds.start)} – ${formatDe(bounds.end)} (${bounds.label})`;
    }
    if (!el.tabs) return;
    el.tabs.querySelectorAll('[role="tab"]').forEach((tab) => {
      const active = tab.getAttribute('data-range') === id;
      tab.setAttribute('aria-selected', active ? 'true' : 'false');
      tab.tabIndex = active ? 0 : -1;
      tab.classList.toggle('is-active', active);
      if (active && el.panel) {
        el.panel.setAttribute('aria-labelledby', tab.id);
      }
    });
    try {
      const url = new URL(window.location.href);
      url.searchParams.set('range', id);
      window.history.replaceState({}, '', url.pathname + url.search);
    } catch {
      // ignore
    }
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

  function initialRange() {
    try {
      const q = new URLSearchParams(window.location.search).get('range');
      if (q && RANGES[q]) return q;
    } catch {
      // ignore
    }
    return '1w';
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

  bindTabs();
  setRange(initialRange());
})();
