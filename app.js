/* Sherwood Trip Planner
 * Data lives in a Google Sheet (via a Google Apps Script web app) and is
 * cached in this browser so the page works offline. Changes made while
 * offline are queued and sent the next time a sync succeeds.
 */
(() => {
  'use strict';

  // ---------- helpers ----------
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const store = {
    get(k, d) { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch { return d; } },
    set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* storage unavailable */ } }
  };
  const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  const pad = (n) => String(n).padStart(2, '0');
  const iso = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const parseDate = (s) => {
    const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(s || ''));
    return m ? new Date(+m[1], +m[2] - 1, +m[3]) : null;
  };
  const addDays = (d, n) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };
  const todayDate = () => { const d = new Date(); d.setHours(0, 0, 0, 0); return d; };
  const daysBetween = (a, b) => Math.round((b - a) / 86400000);
  const fmtDate = (s, opts = { day: 'numeric', month: 'short' }) => {
    const d = parseDate(s); return d ? d.toLocaleDateString(undefined, opts) : '';
  };
  const fmtRange = (a, b) => {
    if (!a) return 'No dates yet';
    if (!b || a === b) return fmtDate(a, { day: 'numeric', month: 'short', year: 'numeric' });
    return `${fmtDate(a)} – ${fmtDate(b, { day: 'numeric', month: 'short', year: 'numeric' })}`;
  };
  const num = (v) => { const n = parseFloat(String(v ?? '').replace(',', '.')); return isFinite(n) ? n : 0; };
  const money = (n, cur) => {
    try { return new Intl.NumberFormat(undefined, { style: 'currency', currency: (cur || 'USD').toUpperCase(), maximumFractionDigits: 2 }).format(n); }
    catch { return `${n.toFixed(2)} ${cur || ''}`.trim(); }
  };
  const mapsUrl = (q) => `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(q)}`;
  const truthy = (v) => v === true || v === 'true' || v === 'TRUE' || v === 1 || v === '1';

  // ---------- schema ----------
  const CATEGORIES = ['Food', 'Transport', 'Stay', 'Activities', 'Shopping', 'Other'];
  const CAT_COLORS = { Food: '#D9824B', Transport: '#5E86A8', Stay: '#8A6BB0', Activities: '#5E8A44', Shopping: '#C8553D', Other: '#9A8C6E' };
  const TYPES = { activity: 'Activity', food: 'Food', transport: 'Transport', stay: 'Stay', other: 'Other' };
  const ICONS = {
    activity: 'M12 3l2.5 5 5.5.8-4 3.9.9 5.5L12 15.6 7.1 18.2 8 12.7 4 8.8 9.5 8z',
    food: 'M7 3v8a2 2 0 0 0 2 2v8M11 3v8M7 7h4M17 3c-2 2-2 6 0 8v10',
    transport: 'M2 16l20-6-3-3-6 2-6-5-2 1 4 6-5 2-2-2-2 1zM3 21h18',
    stay: 'M3 20V8l9-5 9 5v12M9 20v-6h6v6',
    other: 'M12 21s7-6 7-11a7 7 0 0 0-14 0c0 5 7 11 7 11zM12 12a2 2 0 1 0 0-4 2 2 0 0 0 0 4',
    trip: 'M12 21s7-6 7-11a7 7 0 0 0-14 0c0 5 7 11 7 11zM12 12a2 2 0 1 0 0-4 2 2 0 0 0 0 4'
  };
  const icon = (k) => `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${ICONS[k] || ICONS.other}"/></svg>`;

  const SCHEMA = {
    trips: {
      noun: 'trip',
      fields: [
        { k: 'name', label: 'Trip name', type: 'text', required: true },
        { k: 'destination', label: 'Destination', type: 'text' },
        { row: [{ k: 'start', label: 'Start date', type: 'date' }, { k: 'end', label: 'End date', type: 'date' }] },
        { row: [{ k: 'budget', label: 'Budget', type: 'number' }, { k: 'currency', label: 'Currency (USD, EUR…)', type: 'text', def: 'USD' }] },
        { k: 'cover', label: 'Cover photo link (optional)', type: 'url' },
        { k: 'mapUrl', label: 'Map link (optional)', type: 'url' }
      ]
    },
    itinerary: {
      noun: 'plan',
      fields: [
        { k: 'title', label: 'What', type: 'text', required: true },
        { row: [{ k: 'date', label: 'Date', type: 'date', required: true }, { k: 'time', label: 'Time', type: 'time' }] },
        { row: [{ k: 'place', label: 'Place', type: 'text' }, { k: 'type', label: 'Type', type: 'select', options: TYPES, def: 'activity' }] },
        { k: 'notes', label: 'Notes / booking info', type: 'textarea' }
      ]
    },
    expenses: {
      noun: 'expense',
      fields: [
        { k: 'title', label: 'What', type: 'text', required: true },
        { row: [{ k: 'amount', label: 'Amount', type: 'number', required: true }, { k: 'category', label: 'Category', type: 'select', options: Object.fromEntries(CATEGORIES.map((c) => [c, c])), def: 'Food' }] },
        { row: [{ k: 'date', label: 'Date', type: 'date' }, { k: 'paidBy', label: 'Paid by', type: 'text' }] }
      ]
    },
    checklist: {
      noun: 'checklist item',
      fields: [
        { k: 'text', label: 'Item', type: 'text', required: true },
        { k: 'done', label: 'Done', type: 'checkbox' }
      ]
    },
    notes: {
      noun: 'note',
      fields: [
        { k: 'title', label: 'Title', type: 'text', required: true },
        { k: 'body', label: 'Note', type: 'textarea' }
      ]
    }
  };
  const TRIP_TABLES = ['itinerary', 'expenses', 'checklist'];
  const TABLES = ['trips', ...TRIP_TABLES, 'notes'];
  const DEFAULT_SETTINGS = { siteName: 'Sherwood', tip: 'Save tickets and booking numbers in the plan notes so they sync to your phone.' };

  // ---------- state ----------
  const cfg = window.SHERWOOD_CONFIG || {};
  let local = store.get('sw-local', { selectedTrip: '', scriptUrl: '', secret: '' });
  const scriptUrl = () => String(local.scriptUrl || cfg.scriptUrl || '').trim();
  const saveLocal = () => store.set('sw-local', local);

  const emptyDb = () => ({ settings: { ...DEFAULT_SETTINGS }, trips: [], itinerary: [], expenses: [], checklist: [], notes: [] });

  function sampleDb() {
    const t = todayDate();
    const s = addDays(t, 12), e = addDays(t, 16);
    const tripId = uid();
    const d = (n) => iso(addDays(s, n));
    return {
      settings: { ...DEFAULT_SETTINGS },
      trips: [{ id: tripId, name: 'Autumn getaway', destination: 'Kyoto, Japan', start: iso(s), end: iso(e), budget: '2500', currency: 'USD', cover: '', mapUrl: '' }],
      itinerary: [
        { id: uid(), tripId, date: d(0), time: '09:40', title: 'Flight to Osaka', place: 'Kansai International Airport', type: 'transport', notes: 'Booking ref: ABC123' },
        { id: uid(), tripId, date: d(0), time: '15:00', title: 'Check in', place: 'Hotel near Kyoto Station', type: 'stay', notes: '' },
        { id: uid(), tripId, date: d(1), time: '08:00', title: 'Bamboo forest walk', place: 'Arashiyama', type: 'activity', notes: 'Go early to beat the crowds' },
        { id: uid(), tripId, date: d(1), time: '12:30', title: 'Lunch', place: 'Nishiki Market', type: 'food', notes: '' }
      ],
      expenses: [
        { id: uid(), tripId, date: iso(t), title: 'Flights', category: 'Transport', amount: '780', paidBy: 'Me' },
        { id: uid(), tripId, date: iso(t), title: 'Hotel (4 nights)', category: 'Stay', amount: '620', paidBy: 'Me' }
      ],
      checklist: [
        { id: uid(), tripId, text: 'Passport', done: true },
        { id: uid(), tripId, text: 'Rail pass', done: false },
        { id: uid(), tripId, text: 'Power adapter', done: false }
      ],
      notes: [
        { id: uid(), title: 'Dream trips', body: 'Iceland ring road\nNorthern lights in Norway' },
        { id: uid(), title: 'Packing tips', body: 'Roll clothes, pack a foldable tote for shopping.' }
      ]
    };
  }

  function normalize(raw) {
    const db = emptyDb();
    if (!raw) return db;
    db.settings = { ...DEFAULT_SETTINGS };
    const st = raw.settings;
    if (Array.isArray(st)) st.forEach((r) => { if (r.key) db.settings[r.key] = r.value; });
    else if (st && typeof st === 'object') Object.assign(db.settings, st);
    TABLES.forEach((t) => {
      db[t] = (Array.isArray(raw[t]) ? raw[t] : []).filter((r) => r && r.id).map((r) => ({ ...r }));
    });
    db.checklist.forEach((r) => { r.done = truthy(r.done); });
    return db;
  }

  let db = store.get('sw-db', null);
  db = db ? normalize(db) : (scriptUrl() ? emptyDb() : sampleDb());
  let queue = store.get('sw-queue', []);
  const saveDb = () => store.set('sw-db', db);
  saveDb();

  let calMonth = null;
  let syncState = { busy: false, error: '', last: null };

  // ---------- mutations ----------
  function enqueue(op) {
    if (scriptUrl()) { queue.push(op); store.set('sw-queue', queue); }
    saveDb();
    render();
    scheduleFlush();
  }
  function upsert(table, row) {
    const list = db[table];
    const i = list.findIndex((r) => r.id === row.id);
    if (i >= 0) list[i] = row; else list.push(row);
    enqueue({ op: 'upsert', table, row });
  }
  function remove(table, id) {
    db[table] = db[table].filter((r) => r.id !== id);
    enqueue({ op: 'delete', table, id });
  }
  function setSetting(key, value) {
    db.settings[key] = value;
    enqueue({ op: 'setting', key, value });
  }

  // ---------- sync ----------
  let flushTimer = null;
  function scheduleFlush() { clearTimeout(flushTimer); flushTimer = setTimeout(() => sync(), 800); }

  async function api(method, payload) {
    const url = scriptUrl();
    let res;
    if (method === 'GET') {
      res = await fetch(`${url}?action=read&key=${encodeURIComponent(local.secret)}&t=${Date.now()}`);
    } else {
      // A plain string body is sent as text/plain, which Apps Script accepts without a CORS preflight.
      res = await fetch(url, { method: 'POST', body: JSON.stringify({ key: local.secret, ...payload }) });
    }
    if (!res.ok) throw new Error(`Server error ${res.status}`);
    const json = await res.json();
    if (!json.ok) throw new Error(json.error || 'Unknown error');
    return json;
  }

  async function sync({ quiet = true } = {}) {
    if (!scriptUrl() || !local.secret || syncState.busy) { renderSync(); return; }
    syncState.busy = true; renderSync();
    try {
      while (queue.length) {
        const ops = queue.slice(0, 50);
        await api('POST', { ops });
        queue = queue.slice(ops.length);
        store.set('sw-queue', queue);
      }
      const { data } = await api('GET');
      if (!queue.length) { db = normalize(data); saveDb(); }
      syncState.error = '';
      syncState.last = new Date();
      if (!quiet) toast('Synced with Google Sheets');
    } catch (err) {
      syncState.error = navigator.onLine === false ? 'Offline – changes saved on this device' : (err.message || 'Sync failed');
      if (!quiet) toast(syncState.error);
    } finally {
      syncState.busy = false;
      render();
    }
  }

  function renderSync() {
    const el = $('#sync-status');
    el.className = 'sync-status';
    if (!scriptUrl()) { el.textContent = 'Local only – set up sync'; return; }
    if (!local.secret) { el.textContent = 'Add your key in Settings'; el.classList.add('err'); return; }
    if (syncState.busy) { el.textContent = 'Syncing…'; el.classList.add('busy'); return; }
    if (syncState.error) { el.textContent = syncState.error; el.classList.add('err'); return; }
    if (queue.length) { el.textContent = `${queue.length} change(s) waiting`; el.classList.add('busy'); return; }
    if (syncState.last) {
      el.textContent = `Synced ${syncState.last.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })}`;
      el.classList.add('ok'); return;
    }
    el.textContent = 'Not synced yet';
  }

  // ---------- derived ----------
  const sortTrips = (list) => [...list].sort((a, b) => String(a.start || '9999').localeCompare(String(b.start || '9999')));
  function tripStatus(t) {
    const today = todayDate();
    const s = parseDate(t.start), e = parseDate(t.end) || s;
    if (!s) return { cls: '', text: 'No dates' };
    if (today < s) { const n = daysBetween(today, s); return { cls: '', text: n === 1 ? 'Tomorrow' : `In ${n} days`, days: n }; }
    if (today <= e) return { cls: 'now', text: `Day ${daysBetween(s, today) + 1} of ${daysBetween(s, e) + 1}` };
    return { cls: 'past', text: 'Done' };
  }
  function currentTrip() {
    let t = db.trips.find((x) => x.id === local.selectedTrip);
    if (!t) {
      const today = iso(todayDate());
      const sorted = sortTrips(db.trips);
      t = sorted.find((x) => (x.end || x.start || '') >= today) || sorted[sorted.length - 1];
    }
    return t || null;
  }
  const forTrip = (table, trip) => (trip ? db[table].filter((r) => r.tripId === trip.id) : []);
  const sortPlans = (list) => [...list].sort((a, b) => `${a.date || ''} ${a.time || '99:99'}`.localeCompare(`${b.date || ''} ${b.time || '99:99'}`));

  // ---------- render ----------
  function render() {
    const trip = currentTrip();
    $$('[data-bind]').forEach((el) => { el.textContent = db.settings[el.dataset.bind] || ''; });
    $$('[data-bind-trip]').forEach((el) => { el.textContent = trip ? `· ${trip[el.dataset.bindTrip] || ''}` : ''; });
    document.title = `${db.settings.siteName || 'Sherwood'} Trip Planner`;
    $('#today').textContent = new Date().toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' });

    const upcoming = sortTrips(db.trips).find((t) => tripStatus(t).days > 0 || tripStatus(t).cls === 'now');
    const sub = $('#hero-sub');
    if (!db.trips.length) sub.textContent = 'Plan your next adventure — start by adding a trip.';
    else if (upcoming && tripStatus(upcoming).cls === 'now') sub.textContent = `You're on ${upcoming.name} right now. Have fun!`;
    else if (upcoming) sub.textContent = `Next adventure: ${upcoming.name} ${tripStatus(upcoming).text.toLowerCase()}.`;
    else sub.textContent = 'All trips are done — time to plan a new one!';

    renderOverview(trip);
    renderTrips(trip);
    renderUpcoming();
    renderItinerary(trip);
    renderExpenses(trip);
    renderTripCard(trip);
    renderChecklist(trip);
    renderPlaces(trip);
    renderNotes();
    renderSync();
  }

  const noTrip = '<div class="empty">Add a trip first, then you can plan it here.</div>';

  function renderOverview(trip) {
    const el = $('#overview-body');
    if (!trip) { el.innerHTML = noTrip; return; }
    const st = tripStatus(trip);
    const spent = forTrip('expenses', trip).reduce((s, x) => s + num(x.amount), 0);
    const plans = forTrip('itinerary', trip).length;
    const s = parseDate(trip.start), e = parseDate(trip.end) || s;
    const nights = s && e ? Math.max(daysBetween(s, e), 0) : 0;

    if (!calMonth) { const base = s && s > todayDate() ? s : todayDate(); calMonth = new Date(base.getFullYear(), base.getMonth(), 1); }
    const first = calMonth;
    const lead = (first.getDay() + 6) % 7;
    const count = new Date(first.getFullYear(), first.getMonth() + 1, 0).getDate();
    const planDays = new Set(db.itinerary.map((p) => p.date));
    const today = iso(todayDate());
    let cells = ['M', 'T', 'W', 'T', 'F', 'S', 'S'].map((w) => `<span class="wd">${w}</span>`).join('');
    for (let i = 0; i < lead; i++) cells += '<span></span>';
    for (let n = 1; n <= count; n++) {
      const ds = `${first.getFullYear()}-${pad(first.getMonth() + 1)}-${pad(n)}`;
      const cls = ['d'];
      if (s && ds >= trip.start && ds <= (trip.end || trip.start)) cls.push('trip');
      if (planDays.has(ds)) cls.push('has');
      if (ds === today) cls.push('today');
      cells += `<span class="${cls.join(' ')}">${n}</span>`;
    }
    const next = sortPlans(db.itinerary).find((p) => p.date >= today);
    const nextTrip = next && db.trips.find((t) => t.id === next.tripId);

    el.innerHTML = `
      <div class="overview">
        <div class="stat-stack">
          <div class="stat"><div class="stat-label">Trip</div><b>${esc(trip.name)}</b><span class="chip ${st.cls}">${esc(st.text)}</span></div>
          <div class="stat"><div class="stat-label">Destination</div><b>${esc(trip.destination || '—')}</b></div>
          <div class="stat"><div class="stat-label">Dates</div><b>${esc(fmtRange(trip.start, trip.end))}</b></div>
          <div class="stat"><div class="stat-label">Length · plans</div><b class="big">${nights ? `${nights} night${nights > 1 ? 's' : ''}` : '—'} · ${plans}</b></div>
          <div class="stat"><div class="stat-label">Spent</div><b>${esc(money(spent, trip.currency))}${num(trip.budget) ? ` <span class="muted small">of ${esc(money(num(trip.budget), trip.currency))}</span>` : ''}</b></div>
        </div>
        <div>
          <div class="cal-head">
            <button type="button" class="icon-btn" data-action="cal" data-dir="-1" aria-label="Previous month">‹</button>
            <span>${esc(first.toLocaleDateString(undefined, { month: 'long', year: 'numeric' }))}</span>
            <button type="button" class="icon-btn" data-action="cal" data-dir="1" aria-label="Next month">›</button>
          </div>
          <div class="cal">${cells}</div>
          <div class="bubble">${next ? `Next up: <b>${esc(next.title)}</b> · ${esc(fmtDate(next.date, { weekday: 'short', day: 'numeric', month: 'short' }))}${next.time ? ` at ${esc(next.time)}` : ''}${nextTrip && nextTrip.id !== trip.id ? ` (${esc(nextTrip.name)})` : ''}` : 'Nothing scheduled yet. Add plans to your itinerary!'}</div>
        </div>
      </div>`;
  }

  function renderTrips(trip) {
    const el = $('#trip-list');
    if (!db.trips.length) { el.innerHTML = '<li class="empty">No trips yet. Tap “+ New trip” to start.</li>'; return; }
    el.innerHTML = sortTrips(db.trips).map((t) => {
      const st = tripStatus(t);
      const spent = forTrip('expenses', t).reduce((s, x) => s + num(x.amount), 0);
      const budget = num(t.budget);
      const pct = budget ? Math.min(100, Math.round((spent / budget) * 100)) : 0;
      return `<li class="trip-row ${trip && t.id === trip.id ? 'selected' : ''}">
        <button type="button" class="trip-pick" data-action="select-trip" data-id="${esc(t.id)}" aria-pressed="${trip && t.id === trip.id}">
          <span class="trip-icon">${icon('trip')}</span>
          <span class="trip-main">
            <span class="trip-top"><b>${esc(t.name)}</b><span class="chip ${st.cls}">${esc(st.text)}</span></span>
            <span class="trip-sub" style="display:block">${esc(t.destination || '')}${t.destination ? ' · ' : ''}${esc(fmtRange(t.start, t.end))}</span>
            ${budget ? `<span class="bar ${spent > budget ? 'over' : ''}" style="display:block" title="${esc(money(spent, t.currency))} of ${esc(money(budget, t.currency))}"><span style="width:${pct}%"></span></span>` : ''}
          </span>
        </button>
        <button type="button" class="icon-btn" data-action="edit" data-table="trips" data-id="${esc(t.id)}" aria-label="Edit ${esc(t.name)}">✎</button>
      </li>`;
    }).join('');
  }

  function renderUpcoming() {
    const el = $('#upcoming');
    const today = iso(todayDate());
    const list = sortPlans(db.itinerary).filter((p) => p.date >= today).slice(0, 6);
    if (!list.length) { el.innerHTML = '<li class="empty">Your upcoming plans from every trip will show here.</li>'; return; }
    el.innerHTML = list.map((p) => {
      const d = parseDate(p.date);
      const t = db.trips.find((x) => x.id === p.tripId);
      return `<li>
        <div class="when">${esc(d.toLocaleDateString(undefined, { month: 'short' }))}<b>${d.getDate()}</b></div>
        <div class="up-main"><b>${esc(p.title)}</b><span>${esc([p.time, p.place, t && t.name].filter(Boolean).join(' · '))}</span></div>
      </li>`;
    }).join('');
  }

  function renderItinerary(trip) {
    const el = $('#itinerary-body');
    if (!trip) { el.innerHTML = noTrip; return; }
    const plans = sortPlans(forTrip('itinerary', trip));
    if (!plans.length) { el.innerHTML = '<div class="empty">No plans yet. Add flights, hotels, activities and meals — they’ll be sorted by day and time.</div>'; return; }
    const s = parseDate(trip.start);
    const groups = {};
    plans.forEach((p) => { (groups[p.date || ''] = groups[p.date || ''] || []).push(p); });
    el.innerHTML = `<div class="days">${Object.keys(groups).map((date) => {
      const d = parseDate(date);
      const dayNo = d && s ? daysBetween(s, d) + 1 : null;
      return `<div>
        <div class="day-head"><b>${dayNo && dayNo > 0 ? `Day ${dayNo}` : 'Unscheduled'}</b><span>${esc(d ? d.toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' }) : '')}</span></div>
        ${groups[date].map((p) => `<button type="button" class="plan" data-action="edit" data-table="itinerary" data-id="${esc(p.id)}">
          <span class="plan-time">${esc(p.time || '—')}</span>
          <span class="row-icon">${icon(p.type)}</span>
          <span class="plan-main"><b>${esc(p.title)}</b>${p.place ? `<span class="plan-place">${esc(p.place)}</span>` : ''}${p.notes ? `<span>${esc(p.notes)}</span>` : ''}</span>
        </button>`).join('')}
      </div>`;
    }).join('')}</div>`;
  }

  function renderExpenses(trip) {
    const el = $('#expenses-body');
    if (!trip) { el.innerHTML = noTrip; return; }
    const list = forTrip('expenses', trip);
    const spent = list.reduce((s, x) => s + num(x.amount), 0);
    const budget = num(trip.budget);
    const cur = trip.currency;
    const s = parseDate(trip.start), e = parseDate(trip.end) || s;
    const days = s && e ? daysBetween(s, e) + 1 : 0;
    const byCat = {};
    list.forEach((x) => { const c = x.category || 'Other'; byCat[c] = (byCat[c] || 0) + num(x.amount); });
    const cats = Object.entries(byCat).sort((a, b) => b[1] - a[1]);
    const max = cats.length ? cats[0][1] : 1;
    const recent = [...list].sort((a, b) => String(b.date || '').localeCompare(String(a.date || ''))).slice(0, 8);
    el.innerHTML = `
      <div class="money-top"><span class="spent">${esc(money(spent, cur))}</span>${budget ? `<span class="muted">of ${esc(money(budget, cur))}</span>` : ''}</div>
      ${budget ? `<div class="bar ${spent > budget ? 'over' : ''}" style="margin-top:8px"><span style="width:${Math.min(100, Math.round((spent / budget) * 100))}%"></span></div>` : ''}
      <div class="money-sub">
        <span>${budget ? (spent > budget ? `Over budget by ${esc(money(spent - budget, cur))}` : `${esc(money(budget - spent, cur))} left`) : 'Set a budget on the trip to track it'}</span>
        ${days ? `<span>${esc(money(spent / days, cur))} / day</span>` : ''}
      </div>
      ${cats.length ? `<div class="cats">${cats.map(([c, v]) => `<div class="cat"><span>${esc(c)}</span><div class="bar"><span style="width:${Math.round((v / max) * 100)}%;background:${CAT_COLORS[c] || CAT_COLORS.Other}"></span></div><b>${esc(money(v, cur))}</b></div>`).join('')}</div>` : ''}
      ${recent.length ? `<ul class="exp-list">${recent.map((x) => `<li><button type="button" class="exp" data-action="edit" data-table="expenses" data-id="${esc(x.id)}">
        <span class="dot" style="background:${CAT_COLORS[x.category] || CAT_COLORS.Other}"></span>
        <span class="exp-main"><b>${esc(x.title)}</b><span>${esc([x.category, fmtDate(x.date), x.paidBy && `paid by ${x.paidBy}`].filter(Boolean).join(' · '))}</span></span>
        <span class="exp-amt">${esc(money(num(x.amount), cur))}</span>
      </button></li>`).join('')}</ul>` : '<div class="empty">No expenses yet.</div>'}
      ${list.length > recent.length ? `<p class="muted small">Showing the latest ${recent.length} of ${list.length}.</p>` : ''}`;
  }

  function renderTripCard(trip) {
    const el = $('#trip-card');
    const head = '<div class="card-head"><h2><img src="assets/leaf.svg" alt="">Trip</h2></div>';
    if (!trip) { el.innerHTML = head + noTrip; return; }
    const coverOk = /^https?:\/\//i.test(trip.cover || '');
    const map = trip.mapUrl && /^https?:\/\//i.test(trip.mapUrl) ? trip.mapUrl : (trip.destination ? mapsUrl(trip.destination) : '');
    el.innerHTML = `${head}
      ${coverOk ? `<img class="cover" src="${esc(trip.cover)}" alt="Cover photo for ${esc(trip.name)}" loading="lazy">` : `
      <svg class="cover-svg" viewBox="0 0 300 170" role="img" aria-label="Illustrated forest path">
        <rect width="300" height="170" fill="#CFE0C0"/>
        <g fill="#4F7A4A"><path d="M10 116 L30 30 L50 116Z"/><path d="M44 110 L66 20 L88 110Z"/><path d="M220 110 L244 22 L268 110Z"/><path d="M256 116 L276 40 L296 116Z"/></g>
        <path d="M0 170 V118 Q150 100 300 118 V170Z" fill="#8DB46F"/>
        <path d="M110 170 Q150 126 190 170Z" fill="#8FC0CC"/>
        <path d="M100 128 Q150 98 200 128" fill="none" stroke="#8A5A2E" stroke-width="6"/>
        <path d="M100 128 v14 M150 112 v20 M200 128 v14" stroke="#6E4A2A" stroke-width="3"/>
        <g fill="#F2C95C"><circle cx="40" cy="150" r="4"/><circle cx="70" cy="156" r="3"/><circle cx="240" cy="152" r="4"/></g>
      </svg>`}
      <div class="trip-card-title">${esc(trip.name)}</div>
      <div class="trip-card-sub">${esc(trip.destination || 'No destination yet')} · ${esc(fmtRange(trip.start, trip.end))}</div>
      <div class="btn-row">
        ${map ? `<a class="pill-btn soft" href="${esc(map)}" target="_blank" rel="noopener">Open map</a>` : ''}
        <button type="button" class="pill-btn outline" data-action="edit-trip">Edit trip</button>
      </div>`;
  }

  function renderChecklist(trip) {
    const el = $('#checklist-body');
    if (!trip) { el.innerHTML = noTrip; return; }
    const items = forTrip('checklist', trip);
    if (!items.length) { el.innerHTML = '<div class="empty">Packing list, bookings to make, documents… add anything to tick off.</div>'; return; }
    const done = items.filter((i) => i.done).length;
    el.innerHTML = `
      <div class="check-progress"><span>${done} / ${items.length} done</span><div class="bar"><span style="width:${Math.round((done / items.length) * 100)}%"></span></div></div>
      <ul class="check-list">${[...items].sort((a, b) => Number(a.done) - Number(b.done)).map((i) => `
        <li class="${i.done ? 'done' : ''}">
          <label><input type="checkbox" data-action="toggle" data-id="${esc(i.id)}" ${i.done ? 'checked' : ''}><span>${esc(i.text)}</span></label>
          <button type="button" class="icon-btn" data-action="edit" data-table="checklist" data-id="${esc(i.id)}" aria-label="Edit ${esc(i.text)}">✎</button>
        </li>`).join('')}</ul>`;
  }

  function renderPlaces(trip) {
    const el = $('#places');
    const places = trip ? [...new Set(sortPlans(forTrip('itinerary', trip)).map((p) => (p.place || '').trim()).filter(Boolean))] : [];
    if (!places.length) { el.innerHTML = '<li class="empty">Places from your itinerary will be listed here with map links.</li>'; return; }
    const area = trip.destination ? `, ${trip.destination}` : '';
    el.innerHTML = places.slice(0, 8).map((p) => `<li><a href="${esc(mapsUrl(p + area))}" target="_blank" rel="noopener"><span>${esc(p)}</span><small>Map ↗</small></a></li>`).join('');
  }

  function renderNotes() {
    const el = $('#note-list');
    if (!db.notes.length) { el.innerHTML = '<div class="empty">Ideas, dream destinations, tips… anything you want to remember.</div>'; return; }
    el.innerHTML = db.notes.map((n) => `<button type="button" class="note" data-action="edit" data-table="notes" data-id="${esc(n.id)}">
      <span class="note-main"><b>${esc(n.title)}</b><span>${esc(n.body)}</span></span>
      <img src="assets/leaf.svg" alt="">
    </button>`).join('');
  }

  // ---------- editor dialog ----------
  const dlg = $('#editor');
  const form = $('#editor-form');
  let editing = null;

  const fieldHtml = (f, val) => {
    const id = `f-${f.k}`;
    const v = val ?? f.def ?? '';
    const req = f.required ? 'required' : '';
    if (f.type === 'checkbox') return `<div class="field check"><input id="${id}" name="${f.k}" type="checkbox" ${truthy(v) ? 'checked' : ''}><label for="${id}">${esc(f.label)}</label></div>`;
    let input;
    if (f.type === 'textarea') input = `<textarea id="${id}" name="${f.k}" ${req}>${esc(v)}</textarea>`;
    else if (f.type === 'select') input = `<select id="${id}" name="${f.k}">${Object.entries(f.options).map(([k, l]) => `<option value="${esc(k)}" ${k === v ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select>`;
    else input = `<input id="${id}" name="${f.k}" type="${f.type}" value="${esc(v)}" ${req} ${f.type === 'number' ? 'step="any" inputmode="decimal"' : ''} ${f.type === 'password' ? 'autocomplete="off"' : ''}>`;
    return `<div class="field"><label for="${id}">${esc(f.label)}</label>${input}</div>`;
  };
  const flatFields = (fields) => fields.flatMap((f) => f.row || [f]);

  function openEditor(table, row, help = '') {
    const schema = table === 'settings' ? SETTINGS_SCHEMA : SCHEMA[table];
    editing = { table, row };
    $('#editor-title').textContent = table === 'settings' ? 'Settings' : `${row ? 'Edit' : 'New'} ${schema.noun}`;
    $('#editor-fields').innerHTML = schema.fields.map((f) => f.row
      ? `<div class="field-row">${f.row.map((x) => fieldHtml(x, row && row[x.k])).join('')}</div>`
      : fieldHtml(f, row && row[f.k])).join('');
    $('#editor-help').innerHTML = help;
    $('#editor-delete').hidden = !row || table === 'settings';
    dlg.showModal();
    const firstInput = $('#editor-fields input, #editor-fields textarea');
    if (firstInput && !row) firstInput.focus();
  }

  const SETTINGS_SCHEMA = {
    fields: [
      { k: 'siteName', label: 'Planner name (shown on the wooden sign)', type: 'text', required: true },
      { k: 'tip', label: 'Travel tip in the sidebar', type: 'textarea' },
      { k: 'scriptUrl', label: 'Google Apps Script web app URL (this device)', type: 'url' },
      { k: 'secret', label: 'Secret key (this device)', type: 'password' }
    ]
  };

  form.addEventListener('submit', (e) => {
    e.preventDefault();
    if (!editing) return;
    const { table, row } = editing;
    const fd = new FormData(form);
    if (table === 'settings') {
      ['siteName', 'tip'].forEach((k) => { const v = String(fd.get(k) || '').trim(); if (v !== (db.settings[k] || '')) setSetting(k, v); });
      const newUrl = String(fd.get('scriptUrl') || '').trim();
      const newSecret = String(fd.get('secret') || '');
      const changed = newUrl !== scriptUrl() || newSecret !== local.secret;
      local.scriptUrl = newUrl === String(cfg.scriptUrl || '').trim() ? '' : newUrl;
      local.secret = newSecret;
      saveLocal();
      dlg.close();
      if (changed && scriptUrl() && local.secret) {
        // Connecting to a sheet for the first time: send any local data that isn't there yet.
        if (!queue.length && !store.get('sw-connected', false)) seedQueueFromLocal();
        store.set('sw-connected', true);
        sync({ quiet: false });
      }
      render();
      return;
    }
    const out = { ...(row || {}), id: row ? row.id : uid() };
    flatFields(SCHEMA[table].fields).forEach((f) => {
      out[f.k] = f.type === 'checkbox' ? fd.has(f.k) : String(fd.get(f.k) ?? '').trim();
    });
    if (out.currency) out.currency = out.currency.toUpperCase();
    if (TRIP_TABLES.includes(table) && !out.tripId) {
      const t = currentTrip();
      out.tripId = t ? t.id : '';
    }
    upsert(table, out);
    if (table === 'trips' && !row) { local.selectedTrip = out.id; saveLocal(); calMonth = null; render(); }
    dlg.close();
    toast(`${row ? 'Saved' : 'Added'} ${SCHEMA[table].noun}`);
  });

  function seedQueueFromLocal() {
    const ask = db.trips.length || db.notes.length;
    if (!ask) return;
    if (!confirm('Copy the trips and notes already on this device into your Google Sheet?\n\nChoose Cancel if this device only has the sample trip or the sheet already has your data.')) return;
    Object.entries(db.settings).forEach(([key, value]) => queue.push({ op: 'setting', key, value }));
    TABLES.forEach((t) => db[t].forEach((row) => queue.push({ op: 'upsert', table: t, row })));
    store.set('sw-queue', queue);
  }

  $('#editor-cancel').addEventListener('click', () => dlg.close());
  $('#editor-delete').addEventListener('click', () => {
    if (!editing || !editing.row) return;
    const { table, row } = editing;
    const label = row.name || row.title || row.text || 'this item';
    const extra = table === 'trips' ? '\n\nIts itinerary, expenses and checklist will be deleted too.' : '';
    if (!confirm(`Delete “${label}”?${extra}`)) return;
    if (table === 'trips') {
      TRIP_TABLES.forEach((t) => db[t].filter((r) => r.tripId === row.id).forEach((r) => remove(t, r.id)));
      if (local.selectedTrip === row.id) { local.selectedTrip = ''; saveLocal(); calMonth = null; }
    }
    remove(table, row.id);
    dlg.close();
    toast('Deleted');
  });

  // ---------- events ----------
  document.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-action]');
    if (!btn || btn.matches('input')) return;
    const { action, table, id } = btn.dataset;
    if (action === 'add') {
      if (TRIP_TABLES.includes(table) && !currentTrip()) { toast('Add a trip first'); openEditor('trips', null); return; }
      openEditor(table, null);
    } else if (action === 'edit') {
      const row = db[table].find((r) => r.id === id);
      if (row) openEditor(table, row);
    } else if (action === 'edit-trip') {
      const t = currentTrip();
      openEditor('trips', t);
    } else if (action === 'select-trip') {
      local.selectedTrip = id; saveLocal(); calMonth = null; render();
    } else if (action === 'cal') {
      calMonth = new Date(calMonth.getFullYear(), calMonth.getMonth() + Number(btn.dataset.dir), 1); render();
    } else if (action === 'settings') {
      openEditor('settings', { ...db.settings, scriptUrl: scriptUrl(), secret: local.secret },
        'The planner name and tip sync to every device. The URL and secret key are saved only on this device — enter them once on each phone or computer.');
    } else if (action === 'sync') {
      if (!scriptUrl() || !local.secret) $('[data-action="settings"]').click();
      else sync({ quiet: false });
    }
  });

  document.addEventListener('change', (e) => {
    const el = e.target;
    if (el.dataset.action === 'toggle') {
      const row = db.checklist.find((r) => r.id === el.dataset.id);
      if (row) upsert('checklist', { ...row, done: el.checked });
    }
  });

  // Highlight the nav item for the section in view.
  const navLinks = $$('#nav a');
  navLinks.forEach((a) => a.addEventListener('click', () => { navLinks.forEach((x) => x.classList.toggle('active', x === a)); }));

  let toastTimer;
  function toast(msg) {
    const t = $('#toast');
    t.textContent = msg; t.classList.add('show');
    clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.remove('show'), 2400);
  }

  // Keep devices in step: sync on load, when the tab regains focus, when back online, and every minute.
  window.addEventListener('focus', () => sync());
  window.addEventListener('online', () => sync());
  document.addEventListener('visibilitychange', () => { if (!document.hidden) sync(); });
  setInterval(() => { if (!document.hidden) sync(); }, 60000);

  render();
  if (scriptUrl() && local.secret) store.set('sw-connected', true);
  sync();
})();
