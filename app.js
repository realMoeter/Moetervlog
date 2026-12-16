'use strict';
/* =====================================================================
   Moetervlog – data collection for behavioural experiments
   ---------------------------------------------------------------------
   How this file is organised (search for the numbers):
     1. DATA        – how everything is stored on the phone
     2. HELPERS     – small tools (dates, escaping, pop-ups, long-press)
     3. SCREENS     – Projects list · ID list of a project · ID detail
     4. DIALOGS     – new project, new ID, add status, filters, menus
     5. EXPORT      – CSV files, sharing, backup / restore
     6. START       – router (which screen to show) + start-up

   Data model (all saved as one JSON object in the browser's storage):
     projects : { id, name, features:[…], traits:[…], filter:{…}, closedAt, closeLog:[…], createdAt, updatedAt }
                traits = this project's list of properties (colour mark, sex …)
     animals  : { id, code, kind?, fromUnit?, origin, motherId, fatherId, collectedOn, deathOn, dates:{name:date} }
                kind:'unit' = a cocoon, nest, brood … (a group you can't tell apart); fromUnit = the unit an ID hatched from
                → one entry per real individual, SHARED by all projects (origin, collecting date, death,
                  and your own date fields like "hatching date" – their names are in db.dateFields)
     members  : { projectId, animalId, group, assembledOn, traits:{name:value}, joinedAt }
                → "this ID takes part in this project" + everything that belongs to the project:
                  group, assembling date and the PROPERTIES (since version 11 per project).
                  When an ID is added to another project, its properties can be taken over
                  (preview with checkboxes); after that both projects are independent.
                  Every property change is logged as an entry (kind:'trait') in that project.
     events   : { id, projectId, animalId, feature, value, date, time, note }
                → every status you add, always with a date
   ===================================================================== */

// ---------------------------------------------------------------------
// 1. DATA
// ---------------------------------------------------------------------
const APP_VERSION = 34;   // shown in Settings – raise together with the number in sw.js
const STORE_KEY = 'moetervlog-data-v1';
const SETTINGS_KEY = 'moetervlog-settings-v1';
const DEFAULT_FEATURES = ['weight', 'molt', 'egg sac', 'feeding', 'behaviour', 'death'];
const DEFAULT_TRAITS = ['colour mark', 'sex'];

let db = loadData();
let settings = loadSettings();

function emptyDb() {
  return { version: 2, projects: [], animals: [], members: [], events: [] };
}
function loadData() {
  try {
    const d = JSON.parse(localStorage.getItem(STORE_KEY));
    if (d && Array.isArray(d.projects)) return Object.assign(emptyDb(), d);
  } catch (e) { console.error(e); }
  return emptyDb();
}
function loadSettings() {
  try { return Object.assign({ sep: ',', lastBackup: null }, JSON.parse(localStorage.getItem(SETTINGS_KEY) || '{}')); }
  catch (e) { return { sep: ',', lastBackup: null }; }
}
function save() {
  // remember since when there are changes that are not in a backup (for the reminder)
  const hasData = db.projects.length + db.animals.length + db.events.length > 0;
  const since = hasData ? (settings.dirtySince || new Date().toISOString()) : null;
  if (since !== settings.dirtySince) { settings.dirtySince = since; saveSettings(); }
  try { localStorage.setItem(STORE_KEY, JSON.stringify(db)); }
  catch (e) { alert('Could not save! Storage may be full. Please make a backup.\n\n' + e.message); }
}
/** One-time repair (version 5): an older version emptied all properties when "Edit details" was saved.
    For every property whose LAST history entry is "(removed)", the previous value is restored
    and these wrong "(removed)" entries are deleted. */
function repairWipedTraits() {
  if (db.repairedTraits) return;
  const wrong = new Set();
  let restored = 0;
  db.animals.forEach(a => (db.traits || []).forEach(t => {
    if ((a.traits || {})[t]) return;
    const evs = db.events.filter(e => e.kind === 'trait' && e.animalId === a.id && e.feature === t).sort(byNewest);
    if (!evs.length || evs[0].value !== '(removed)') return;
    const m = /^changed from (.*)$/.exec(evs[0].note || '');
    if (!m) return;
    a.traits = Object.assign({}, a.traits, { [t]: m[1] });
    restored++;
    // drop the "(removed)" entries of this change in all projects (same moment)
    db.events.forEach(e => { if (e.kind === 'trait' && e.animalId === a.id && e.feature === t && e.value === '(removed)' && e.createdAt === evs[0].createdAt) wrong.add(e.id); });
  }));
  db.events = db.events.filter(e => !wrong.has(e.id));
  db.repairedTraits = true;
  save();
  if (restored) setTimeout(() => toast(`Restored ${restored} propert${restored === 1 ? 'y' : 'ies'} that an older version had emptied`), 600);
}

/** Data version 1 → 2 (app version 11): properties move from the animal into each project.
    Every project gets the old property list, every ID in a project a copy of its values.
    Nothing is lost. Runs once (also after restoring an old backup). */
function migrateData() {
  if ((db.version || 1) >= 2) return;
  repairWipedTraits();
  const list = (db.traits && db.traits.length ? db.traits : DEFAULT_TRAITS).slice();
  db.projects.forEach(p => { if (!p.traits) p.traits = list.slice(); });
  db.members.forEach(m => {
    const a = animal(m.animalId);
    if (a && a.traits && Object.keys(a.traits).length) m.traits = Object.assign({}, a.traits);
  });
  db.animals.forEach(a => delete a.traits);
  delete db.traits;
  db.version = 2;
  save();
}

function saveSettings() { localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings)); }

// Lookups
const project = id => db.projects.find(p => p.id === id);
const animal = id => db.animals.find(a => a.id === id);
const animalByCode = code => db.animals.find(a => same(a.code, code));
const membership = (pid, aid) => db.members.find(m => m.projectId === pid && m.animalId === aid);
const membersOf = pid => db.members.filter(m => m.projectId === pid);
const codeOf = id => (animal(id) || {}).code || '';
const statusOf = a => (a && a.deathOn ? 'dead' : 'alive');      // every ID starts alive
/* ----- Dates of an ID -----
   built in: collecting date (shared by all projects), assembling date (this project), death (fixed – alive / dead hangs on it)
   your own: e.g. hatching date (names in db.dateFields, values in animal.dates, shared by all projects)
   Each project chooses which dates it SHOWS (p.dates = list of keys) – hidden dates keep their values. */
const dateFields = () => (db.dateFields = db.dateFields || []);
const datesOf = a => (a && a.dates) || {};
function setDate(a, name, value) {
  a.dates = a.dates || {};
  if (value) a.dates[name] = value; else delete a.dates[name];
}
const BUILTIN_DATES = { collectedOn: 'collecting date', assembledOn: 'assembling date', deathOn: 'death' };
const dateLabel = k => k.startsWith('d:') ? k.slice(2) : ((db.dateLabels || {})[k] || BUILTIN_DATES[k]);
const allDateKeys = () => ['collectedOn', 'assembledOn', ...dateFields().map(n => 'd:' + n)];
const dateShared = k => k !== 'assembledOn';
/** the dates this project shows, in order (death is always shown, at the end, and not in this list) */
function shownDates(pid) {
  const p = project(pid);
  if (!p) return ['collectedOn', 'assembledOn'];
  if (!p.dates) p.dates = allDateKeys();          // projects from before version 33: show everything
  const valid = allDateKeys();
  return p.dates.filter(k => valid.includes(k));
}
function getDateVal(a, m, k) {
  if (k === 'collectedOn' || k === 'deathOn') return (a && a[k]) || '';
  if (k === 'assembledOn') return (m && m.assembledOn) || '';
  return datesOf(a)[k.slice(2)] || '';
}
function setDateVal(a, m, k, v) {
  if (k === 'collectedOn' || k === 'deathOn') a[k] = v;
  else if (k === 'assembledOn') { if (m) m.assembledOn = v; }
  else setDate(a, k.slice(2), v);
}
/* ----- Units (cocoon, nest, brood …) -----
   A unit is an ID like any other (statuses, group, properties), but stands for several animals.
   "Hatch" creates new IDs from it: they get fromUnit = the unit, and a status "hatched" is added to the unit. */
const isUnit = a => !!(a && a.kind === 'unit');
const HATCH_FEATURE = 'hatched';
const unitKids = id => db.animals.filter(x => x.fromUnit === id).sort((x, y) => x.code.localeCompare(y.code, undefined, { numeric: true }));
/** first hatching of a unit (any project) → date, or '' */
const hatchedOn = id => db.events.filter(e => e.animalId === id && e.kind !== 'trait' && same(e.feature, HATCH_FEATURE)).map(e => e.date).sort()[0] || '';
const kindOf = a => isUnit(a) ? 'unit' : 'individual';
const isDeathFeature = f => ['death', 'dead', 'died'].includes(String(f || '').trim().toLowerCase());
const byNewest = (a, b) => (b.date + (b.time || '') + b.createdAt).localeCompare(a.date + (a.time || '') + a.createdAt);
const eventsOf = (pid, aid) => db.events.filter(e => e.projectId === pid && e.animalId === aid).sort(byNewest);

function touch(pid) { const p = project(pid); if (p) p.updatedAt = new Date().toISOString(); }

function addFeature(p, f) {
  f = String(f || '').trim();
  if (f && !p.features.some(x => same(x, f))) p.features.push(f);
}

/* ----- Properties (traits) – belong to the project, stored in the membership ----- */
const projTraits = pid => { const p = project(pid); return p ? (p.traits = p.traits || []) : []; };
const traitsOf = m => (m && m.traits) || {};
/** suggestions: values used for this property in any project (helps to keep spelling consistent) */
const traitValues = name => sortNat(uniq(db.members.map(m => traitsOf(m)[name])));
const traitSummary = (pid, m) => projTraits(pid).map(t => traitsOf(m)[t]).filter(Boolean).join(' · ');

function addTrait(pid, name) {
  name = String(name || '').trim();
  const list = projTraits(pid);
  const existing = list.find(t => same(t, name));
  if (existing) return existing;
  if (name) list.push(name);
  return name;
}

/** Change a property of an ID in ONE project. If the value really changes,
    a history entry is added in that project. */
function setTrait(pid, aid, name, value, date = todayStr(), note = null) {
  const m = membership(pid, aid);
  if (!m) return false;
  value = String(value || '').trim();
  const old = traitsOf(m)[name] || '';
  if (old === value) return false;
  m.traits = Object.assign({}, m.traits, { [name]: value });
  if (!value) delete m.traits[name];
  db.events.push({
    id: uid(), kind: 'trait', projectId: pid, animalId: aid, createdAt: new Date().toISOString(),
    feature: name, value: value || '(removed)', date, time: nowTime(),
    note: note || (old ? `changed from ${old}` : 'set'),
  });
  return true;
}

/** All events of one project, grouped by animal (newest first). */
function eventIndex(pid) {
  const idx = {};
  db.events.filter(e => e.projectId === pid).sort(byNewest)
    .forEach(e => (idx[e.animalId] = idx[e.animalId] || []).push(e));
  return idx;
}

/** Mother/father are no longer standard fields (since v6). Older data may still contain them:
    then they are still shown, filterable and exported. */
const hasParents = () => db.animals.some(a => a.motherId || a.fatherId);

/** Remove animals that belong to no project and are nobody's parent. */
function cleanupOrphans() {
  const used = new Set(db.members.map(m => m.animalId));
  db.animals.forEach(a => { if (a.motherId) used.add(a.motherId); if (a.fatherId) used.add(a.fatherId); });
  db.animals = db.animals.filter(a => used.has(a.id));
}

// ---------------------------------------------------------------------
// 2. HELPERS
// ---------------------------------------------------------------------
const $ = s => document.querySelector(s);
const uid = () => (crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2));
const same = (a, b) => String(a || '').trim().toLowerCase() === String(b || '').trim().toLowerCase();
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const uniq = arr => [...new Map(arr.filter(x => String(x || '').trim()).map(x => [String(x).trim().toLowerCase(), String(x).trim()])).values()];
const sortNat = arr => arr.sort((a, b) => String(a).localeCompare(String(b), undefined, { numeric: true }));
function localNow() { const d = new Date(); d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); return d.toISOString(); }
const todayStr = () => localNow().slice(0, 10);
const nowTime = () => localNow().slice(11, 16);
function fmtDate(d) { return d || '–'; }
function daysSince(iso) { return iso ? Math.floor((Date.now() - new Date(iso).getTime()) / 86400000) : Infinity; }

// Icons (simple line drawings)
const svg = d => `<svg class="i" viewBox="0 0 24 24" aria-hidden="true">${d}</svg>`;
const I = {
  back: svg('<path d="M15 18l-6-6 6-6"/>'),
  more: svg('<circle cx="12" cy="5" r="1.2"/><circle cx="12" cy="12" r="1.2"/><circle cx="12" cy="19" r="1.2"/>'),
  share: svg('<path d="M12 3v12M7 8l5-5 5 5M5 14v5a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-5"/>'),
  filter: svg('<path d="M3 6h18M6 12h12M10 18h4"/>'),
  plus: svg('<path d="M12 5v14M5 12h14"/>'),
  check: svg('<path d="M5 12l5 5L20 7"/>'),
  help: svg('<circle cx="12" cy="12" r="9.5"/><path d="M9.3 9.2a2.8 2.8 0 0 1 5.4 1c0 1.9-2.7 2.5-2.7 4"/><circle cx="12" cy="17.4" r=".6" fill="currentColor"/>'),
  chart: svg('<path d="M4 20V10M10 20V4M16 20v-7M21 20H3"/>'),
  logo: svg('<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="4.5"/><path d="M12 3v18M3 12h18M5.6 5.6l12.8 12.8M18.4 5.6L5.6 18.4"/>'),
};

let toastTimer;
function toast(msg) {
  const t = $('#toast'), dlg = $('#dlg');
  // an open window lies above everything else – so the message has to go into the window layer
  const home = dlg.open ? dlg : document.body;
  if (t.parentElement !== home) home.appendChild(t);
  t.textContent = msg; t.classList.add('show');
  clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.remove('show'), 2600);
}

/**
 * Generic pop-up window.
 *   body   : HTML of the content
 *   okText : text of the main button (null = no main button)
 *   onOk(formData, form) : called when the main button is pressed; return false to keep it open
 *   onOpen(form)         : called right after opening (to attach extra events)
 */
/** The place for the strip of IDs above the window. Created here if index.html is older
    and does not have it yet – so an update never breaks the dialogs. */
function stripBox() {
  let box = $('#dlgStrip');
  if (!box) {
    box = document.createElement('div');
    box.id = 'dlgStrip';
    $('#dlg').insertBefore(box, $('#dlgForm'));
  }
  return box;
}

function modal({ title, body, okText = 'Save', danger = false, onOk, onOpen }) {
  const dlg = $('#dlg'), f = $('#dlgForm');
  f.innerHTML = `
    <h2>${esc(title)}</h2>
    <div class="dlg-body">${body}</div>
    <div class="dlg-actions">
      <button type="button" class="btn ghost" data-cancel>${okText ? 'Cancel' : 'Close'}</button>
      ${okText ? `<button type="submit" class="btn ${danger ? 'danger' : 'primary'}">${esc(okText)}</button>` : ''}
    </div>`;
  // reset what the previous dialog left behind (strip, handlers, slide animation)
  stripBox().innerHTML = '';
  f.oninput = null; dlg.ontouchstart = null; dlg.ontouchend = null; dlg.onkeydown = null;
  f.classList.remove('slide-next', 'slide-prev');
  if (!stripNav) removeGhost();
  f.onsubmit = e => {
    e.preventDefault();
    const r = onOk ? onOk(new FormData(f), f) : true;
    if (r !== false && dlg.open) dlg.close();
  };
  f.querySelector('[data-cancel]').onclick = () => dlg.close();
  if (dlg.open && !stripNav) dlg.close();   // switching IDs in the strip: the window stays open
  if (!dlg.open) dlg.showModal();
  if (onOpen) onOpen(f);
}
function closeModal() { const d = $('#dlg'); removeGhost(); if (d.open) d.close(); }
/** the copy of the previous window that the next one slides over */
function removeGhost() { const g = $('#dlgGhost'); if (g) g.remove(); }

function confirmBox(title, text, okText, fn) {
  modal({ title, body: `<p>${text}</p>`, okText, danger: true, onOk: () => { fn(); } });
}

function menu(title, items) {
  modal({
    title, okText: null,
    body: `<div class="menu">${items.map((it, i) =>
      `<button type="button" class="menu-item ${it.danger ? 'danger' : ''}" data-mi="${i}">${esc(it.label)}${it.sub ? `<small>${esc(it.sub)}</small>` : ''}</button>`).join('')}</div>`,
    onOpen: f => f.querySelectorAll('[data-mi]').forEach(b => b.onclick = () => { closeModal(); items[b.dataset.mi].fn(); }),
  });
}

/** Tap = onTap, hold ~0.5 s = onLong (used for multi-select). */
function onPress(el, onTap, onLong) {
  let timer = null, long = false, x = 0, y = 0;
  const stop = () => { clearTimeout(timer); timer = null; };
  el.addEventListener('pointerdown', e => {
    long = false; x = e.clientX; y = e.clientY;
    timer = setTimeout(() => { long = true; timer = null; if (navigator.vibrate) navigator.vibrate(25); onLong(); }, 480);
  });
  el.addEventListener('pointermove', e => { if (timer && (Math.abs(e.clientX - x) > 10 || Math.abs(e.clientY - y) > 10)) stop(); });
  ['pointerup', 'pointercancel', 'pointerleave'].forEach(ev => el.addEventListener(ev, stop));
  el.addEventListener('click', e => { if (long) { e.preventDefault(); long = false; return; } onTap(); });
  el.addEventListener('contextmenu', e => e.preventDefault());
}

/** which page is shown – Mawg explains this page when you tap "?" */
function currentPage() {
  const [, p, pid, a] = (location.hash || '#/').slice(1).split('/');
  return p === 'p' && pid ? (a === 'a' ? 'animal' : a === 'stats' ? 'stats' : 'project') : 'start';
}

/** step = { prev, next, pos } on the ID page: ‹ title › with "3 / 4" underneath */
function setTop({ back, title, actions = [], step = null }) {
  const top = $('#topbar');
  if (window.Mawg) actions = [{ icon: I.help, label: 'Help', fn: () => window.Mawg.help(currentPage()) }, ...actions];
  const heading = step
    ? `<div class="tb-title tb-step-wrap">
        <button type="button" class="tb-step" id="prevId" aria-label="Previous ID" ${step.prev ? '' : 'disabled'}>‹</button>
        <div class="tb-step-mid"><h1>${esc(title)}</h1><small>${esc(step.pos)}</small></div>
        <button type="button" class="tb-step" id="nextId" aria-label="Next ID" ${step.next ? '' : 'disabled'}>›</button>
      </div>`
    : `<h1>${esc(title)}</h1>`;
  top.innerHTML = `
    ${back ? `<a class="tb-btn" href="${back}" aria-label="Back">${I.back}</a>` : `<span class="tb-logo">${I.logo}</span>`}
    ${heading}
    <div class="tb-actions">${actions.map((a, i) =>
      `<button class="tb-btn" data-i="${i}" aria-label="${esc(a.label)}" title="${esc(a.label)}">${a.icon}</button>`).join('')}</div>`;
  top.querySelectorAll('[data-i]').forEach(b => b.onclick = () => actions[b.dataset.i].fn());
}

function datalist(id, values) {
  return `<datalist id="${id}">${values.map(v => `<option value="${esc(v)}">`).join('')}</datalist>`;
}
const groupsOf = pid => sortNat(uniq(membersOf(pid).map(m => m.group)));
const allCodes = () => sortNat(db.animals.map(a => a.code));
const origins = () => sortNat(uniq(db.animals.map(a => a.origin)));
const valuesFor = (pid, feature) => uniq(db.events.filter(e => e.projectId === pid && same(e.feature, feature)).sort(byNewest).map(e => e.value)).slice(0, 30);

// ---------------------------------------------------------------------
// 3. SCREENS
// ---------------------------------------------------------------------
const app = () => $('#app');

/* ----- 3a. Projects (start screen) ----- */
function renderProjects() {
  document.body.classList.remove('selecting');
  setTop({ title: 'Moetervlog', actions: [{ icon: I.more, label: 'Settings & backup', fn: settingsDialog }] });
  const list = db.projects.filter(p => !p.closedAt).sort((a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || ''));
  const closed = db.projects.filter(p => p.closedAt).sort((a, b) => b.closedAt.localeCompare(a.closedAt));
  const card = p => {
    const ms = membersOf(p.id);
    const alive = ms.filter(m => statusOf(animal(m.animalId)) === 'alive').length;
    return `<li><a class="card ${p.closedAt ? 'closed' : ''}" href="#/p/${p.id}" data-pid="${p.id}">
      <span class="card-title">${esc(p.name)}</span>
      <span class="card-meta">${ms.length} IDs · ${alive} alive${p.closedAt ? ` · closed ${esc(p.closedAt)}` : ''}</span></a></li>`;
  };
  // reminder: when changes are 5 days old and still not in a backup (a fresh start does not trigger it)
  if (!('dirtySince' in settings)) { settings.dirtySince = db.animals.length + db.events.length ? (settings.lastBackup || new Date().toISOString()) : null; saveSettings(); }
  const needBackup = !!settings.dirtySince && daysSince(settings.dirtySince) >= 5;

  app().innerHTML = `
    <section class="wrap">
      ${needBackup ? `<div class="banner">${window.Mawg ? `<span class="mawg-mini">${window.Mawg.svg(46)}</span>` : ''}${window.Mawg
        ? `<span class="mawg-says">Woof! Time for a backup – ${settings.lastBackup ? `your last one was ${daysSince(settings.lastBackup)} days ago` : 'you have not made one yet'}. Your data lives only on this phone.</span>`
        : `<span>${settings.lastBackup ? `last backup ${daysSince(settings.lastBackup)} days ago.` : 'no backup yet.'} your data lives only on this device.</span>`}<button class="btn sm primary" id="bkBtn">back up</button></div>` : ''}
      <p class="eyebrow">Experiments</p>
      ${list.length ? `<ul class="cards">${list.map(card).join('')}</ul>`
      : (closed.length ? '<p class="muted">No running projects.</p>'
        : `<div class="empty">${window.Mawg ? `<span class="mawg-empty">${window.Mawg.svg(120)}</span>` : ''}<p><b>no projects yet.</b></p><p class="muted">create your first experiment to start collecting data.</p></div>`)}
      ${closed.length ? `<p class="eyebrow" style="margin-top:28px">Closed</p><ul class="cards">${closed.map(card).join('')}</ul>` : ''}
    </section>
    <button class="fab" id="fab">${I.plus}<span>New project</span></button>`;
  $('#fab').onclick = newProjectDialog;
  if ($('#bkBtn')) $('#bkBtn').onclick = backupNow;
  // tap = open the project (normal link) · hold = project menu
  app().querySelectorAll('.card[data-pid]').forEach(el => onPress(el, () => {}, () => projectMenu(el.dataset.pid)));
}

/* ----- 3b. One project: group view ("petri dishes") or ID list ----- */
let ui = { pid: null, selecting: false, selected: new Set(), search: '', openGroup: null, keepSel: false };

/* What the tiles can be grouped by. Value stored in project.groupBy */
function groupByOptions(pid) {
  return [['group', 'group'], ...projTraits(pid).map(t => ['t:' + t, t]), ['origin', 'origin'], ...(hasParents() ? [['mother', 'mother']] : []), ['status', 'alive / dead']];
}
function groupKey(x, by) {
  if (by === 'group') return x.m.group || '';
  if (by.startsWith('t:')) return traitsOf(x.m)[by.slice(2)] || '';
  if (by === 'origin') return x.a.origin || '';
  if (by === 'mother') return codeOf(x.a.motherId);
  if (by === 'status') return statusOf(x.a);
  return '';
}
function groupTitle(by, key) {
  if (!key) return by === 'group' ? 'no group' : 'not set';
  return by === 'group' ? `group ${key}` : key;
}
// a group key inside the URL: "" (no group) is written as "_none_"
const keyToUrl = k => encodeURIComponent(k === '' ? '_none_' : k);
const urlToKey = u => { const k = decodeURIComponent(u); return k === '_none_' ? '' : k; };

/* Colour marks → dot colours (English + German colour words) */
const COLOUR_WORDS = {
  red: '#d33a2c', rot: '#d33a2c', blue: '#2f6fd6', blau: '#2f6fd6', green: '#2e9e4f', 'grün': '#2e9e4f', gruen: '#2e9e4f',
  yellow: '#f2c230', gelb: '#f2c230', orange: '#f08a24', pink: '#ec6fae', rosa: '#ec6fae',
  purple: '#8a4fc4', lila: '#8a4fc4', violet: '#8a4fc4', violett: '#8a4fc4',
  white: '#ffffff', 'weiß': '#ffffff', weiss: '#ffffff', black: '#1d1d1d', schwarz: '#1d1d1d',
  brown: '#8a5a32', braun: '#8a5a32', grey: '#9a9a9a', gray: '#9a9a9a', grau: '#9a9a9a',
  silver: '#c8ccd0', silber: '#c8ccd0', gold: '#d4a62a', turquoise: '#2bb3b1', 'türkis': '#2bb3b1', tuerkis: '#2bb3b1',
};
const colourTrait = pid => projTraits(pid).find(t => /colou?r|farb/i.test(t));
function markColours(v) {
  return String(v || '').toLowerCase().split(/[^a-zäöüß]+/).map(w => COLOUR_WORDS[w]).filter(Boolean).slice(0, 4);
}
function dotStyle(cols) {
  if (!cols.length) return '';
  if (cols.length === 1) return `background:${cols[0]}`;
  const s = 100 / cols.length;
  return `background:conic-gradient(${cols.map((c, i) => `${c} ${i * s}% ${(i + 1) * s}%`).join(',')})`;
}

function renderProject(pid, group = null) {
  const p = project(pid);
  if (!p) return go('#/');
  ensureFilter(p);
  p.view = p.view || 'groups';
  p.groupBy = groupByOptions(pid).some(o => o[0] === p.groupBy) ? p.groupBy : 'group';
  if (ui.pid !== pid) ui = { pid, selecting: false, selected: new Set(), search: '', openGroup: null, keepSel: false };
  if (ui.openGroup !== group) {
    if (!ui.keepSel) { ui.selecting = false; ui.selected.clear(); }
    ui.openGroup = group;
  }
  ui.keepSel = false;
  const inGroup = group !== null;

  setTop({
    back: inGroup ? `#/p/${pid}` : '#/',
    title: inGroup ? `${groupTitle(p.groupBy, group)} · ${p.name}` : p.name,
    actions: [
      ...(window.Stats ? [{ icon: I.chart, label: 'Statistics', fn: () => go(`#/p/${pid}/stats`) }] : []),
      { icon: I.share, label: 'Export CSV', fn: () => exportDialog(pid) },
      { icon: I.more, label: 'Project menu', fn: () => projectMenu(pid) },
    ],
  });
  app().innerHTML = `
    <section class="wrap">
      ${p.closedAt ? `<div class="notice"><span>Closed on <b>${esc(p.closedAt)}</b> – you can still edit and export.</span><button class="btn sm" id="reopenBtn">Reopen</button></div>` : ''}
      <div class="toolbar">
        <input type="search" id="search" placeholder="Search ID…" value="${esc(ui.search)}" autocomplete="off">
        <button class="btn" id="filterBtn">${I.filter}<span>Filter</span><span class="badge" id="fbadge"></span></button>
      </div>
      ${inGroup ? '' : `
      <div class="viewbar">
        <div class="seg">
          <button type="button" data-v="groups" aria-pressed="${p.view === 'groups'}">Groups</button>
          <button type="button" data-v="list" aria-pressed="${p.view === 'list'}">List</button>
        </div>
        ${p.view === 'groups' ? `<label class="by">by <select id="groupBy">${groupByOptions(pid).map(([v, l]) =>
          `<option value="${esc(v)}" ${v === p.groupBy ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select></label>` : ''}
      </div>`}
      <div class="chips" id="chips"></div>
      <p class="summary" id="summary"></p>
      <div id="body"></div>
    </section>
    <div class="selbar" id="selbar"></div>
    <button class="fab" id="fab">${I.plus}<span>New ID</span></button>`;

  $('#search').oninput = e => { ui.search = e.target.value; renderList(pid); };
  $('#filterBtn').onclick = () => filterDialog(pid);
  if ($('#reopenBtn')) $('#reopenBtn').onclick = () => reopenProject(pid);
  $('#fab').onclick = () => {
    const by = p.groupBy, preset = {};
    if (inGroup && by === 'group') preset.group = group;
    if (inGroup && by.startsWith('t:')) preset.traits = { [by.slice(2)]: group };
    newIdDialog(pid, preset);
  };
  app().querySelectorAll('[data-v]').forEach(b => b.onclick = () => { p.view = b.dataset.v; save(); renderProject(pid, group); });
  if ($('#groupBy')) $('#groupBy').onchange = e => { p.groupBy = e.target.value; save(); renderList(pid); };
  renderList(pid);
}

/** IDs of a project after search + filters (+ opened group). Each item: { m: membership, a: animal, ev: events (newest first) } */
function visibleMembers(pid, { ignoreFilters = false, skipFilter = false } = {}) {
  const p = project(pid);
  ensureFilter(p);
  const q = ignoreFilters ? '' : ui.search.trim().toLowerCase();
  const og = (!ignoreFilters && ui.pid === pid) ? ui.openGroup : null;
  const idx = eventIndex(pid);
  return membersOf(pid)
    .map(m => ({ m, a: animal(m.animalId), ev: idx[m.animalId] || [] }))
    .filter(x => x.a)
    .filter(x => !q || x.a.code.toLowerCase().includes(q))   // search finds IDs only
    .filter(x => ignoreFilters || skipFilter || matchFilter(x, p.filter))
    .filter(x => og === null || groupKey(x, p.groupBy) === og)
    .sort((x, y) => x.a.code.localeCompare(y.a.code, undefined, { numeric: true }));
}

/** Redraws filter chips, summary and the body (tiles or list). */
function renderList(pid) {
  const p = project(pid);
  if (!$('#body')) return;
  const rows = visibleMembers(pid);
  const total = membersOf(pid).length;
  const alive = rows.filter(x => statusOf(x.a) === 'alive').length;
  const fchips = filterChips(p);
  const showGroups = p.view === 'groups' && ui.openGroup === null;

  $('#fbadge').textContent = fchips.length || '';
  $('#chips').innerHTML = fchips.map((c, i) => `<button class="chip" data-rm="${i}">${esc(c.label)} <b>×</b></button>`).join('');
  $('#chips').querySelectorAll('[data-rm]').forEach(b => b.onclick = () => { fchips[+b.dataset.rm].clear(); save(); renderList(pid); });

  if (!total) {
    $('#summary').textContent = '';
    $('#body').innerHTML = `<div class="empty">${window.Mawg ? `<span class="mawg-empty">${window.Mawg.svg(110)}</span>` : ''}<p><b>no ids in this project yet.</b></p><p class="muted">tap “new id”.</p></div>`;
    document.body.classList.remove('selecting');
    return;
  }
  if (showGroups) renderGroups(pid, rows);
  else renderRows(pid, rows);
  const nGroups = showGroups ? new Set(rows.map(x => groupKey(x, p.groupBy))).size : 0;
  const base = ui.openGroup !== null ? visibleMembers(pid, { skipFilter: true }).length : total;   // inside a group: IDs of that group
  const what = rows.length === base ? `${rows.length} IDs` : `Showing ${rows.length} of ${base} IDs`;
  $('#summary').textContent = `${what} · ${alive} alive${showGroups ? ` · ${nGroups} ${nGroups === 1 ? 'tile' : 'tiles'}` : ''}`;
}

/* Tiles: one per group, one dot per ID */
function renderGroups(pid, rows) {
  const p = project(pid), by = p.groupBy;
  document.body.classList.remove('selecting');
  const ct = colourTrait(pid);
  if (p.dots === 'colour' && !ct) p.dots = 'status';
  const colourMode = p.dots === 'colour';

  const buckets = new Map();
  rows.forEach(x => { const k = groupKey(x, by); if (!buckets.has(k)) buckets.set(k, []); buckets.get(k).push(x); });
  const keys = [...buckets.keys()].sort((a, b) => (a === '') - (b === '') || a.localeCompare(b, undefined, { numeric: true }));

  $('#body').innerHTML = `
    <div class="legend">
      ${colourMode ? '<span>dots = colour mark</span><span><i class="dot c dead" style="background:#ccc"></i> dead</span>'
        : '<span><i class="dot alive"></i> alive</span><span><i class="dot dead"></i> dead</span>'}
      ${rows.some(x => isUnit(x.a)) ? '<span><i class="dot alive unit"></i> unit</span>' : ''}
      ${ct ? `<button type="button" class="btn sm ghost" id="dotMode">${colourMode ? 'Show alive / dead' : 'Show colour marks'}</button>` : ''}
    </div>
    ${keys.length ? `<div class="dishes">${keys.map(k => {
      const xs = buckets.get(k);
      const al = xs.filter(x => statusOf(x.a) === 'alive').length;
      const dots = xs.slice().sort((x, y) => (statusOf(x.a) === 'dead') - (statusOf(y.a) === 'dead')).map(x => {
        const st = statusOf(x.a);
        const cols = colourMode ? markColours(traitsOf(x.m)[ct]) : [];
        const cls = (colourMode ? `dot c ${st} ${cols.length ? '' : 'nocol'}` : `dot ${st}`) + (isUnit(x.a) ? ' unit' : '');
        return `<i class="${cls}" style="${dotStyle(cols)}" title="${esc(x.a.code)}"></i>`;
      }).join('');
      return `<button type="button" class="dish ${al ? '' : 'alldead'}" data-k="${esc(k)}">
        <span class="dish-head"><span class="dish-title">${esc(groupTitle(by, k))}</span>
        <span class="dish-count"><b>${al}</b>/${xs.length} alive</span></span>
        <span class="dots">${dots}</span></button>`;
    }).join('')}</div>` : `<div class="empty"><p class="muted">No ID matches the search / filters.</p></div>`}
    <p class="hint" style="margin-top:12px">Tap a tile to open its list · hold a tile to select all its living IDs.</p>`;

  if ($('#dotMode')) $('#dotMode').onclick = () => { p.dots = colourMode ? 'status' : 'colour'; save(); renderList(pid); };
  $('#body').querySelectorAll('.dish').forEach(el => {
    const k = el.dataset.k;
    onPress(el,
      () => go(`#/p/${pid}/g/${keyToUrl(k)}`),
      () => {
        const ids = buckets.get(k).filter(x => statusOf(x.a) === 'alive').map(x => x.a.id);
        ui.selecting = ids.length > 0; ui.selected = new Set(ids); ui.keepSel = true;
        go(`#/p/${pid}/g/${keyToUrl(k)}`);
        toast(`${ids.length} living ID${ids.length === 1 ? '' : 's'} selected`);
      });
  });
}

/* Plain list of IDs (with multi-select) */
function renderRows(pid, rows) {
  $('#body').innerHTML = rows.length
    ? `<ul class="idlist" id="list">${rows.map(({ m, a, ev }) => {
      const last = ev.find(e => e.kind !== 'trait');   // latest real status (property changes are shown separately)
      const hd = isUnit(a) ? hatchedOn(a.id) : '';
      const sub = [isUnit(a) ? (hd ? `unit · hatched ${hd} → ${unitKids(a.id).length} IDs` : 'unit') : '', traitSummary(pid, m), m.group ? `group ${m.group}` : '', last ? `${last.feature}${last.value ? ': ' + last.value : ''} (${last.date})` : 'no entries'].filter(Boolean).join(' · ');
      return `<li class="idrow ${ui.selected.has(a.id) ? 'sel' : ''} ${statusOf(a)}" data-id="${a.id}">
        <span class="check">${I.check}</span>
        <span class="idmain"><span class="idcode">${esc(a.code)}</span><span class="idsub">${esc(sub)}</span></span>
        <span class="pill ${statusOf(a)}">${statusOf(a)}</span></li>`;
    }).join('')}</ul><p class="hint" style="margin-top:12px">Tip: hold an ID to select several.</p>`
    : `<div class="empty"><p class="muted">No ID matches the search / filters.</p></div>`;

  $('#body').querySelectorAll('.idrow').forEach(li => {
    const id = li.dataset.id;
    onPress(li,
      () => { if (ui.selecting) toggleSel(pid, id); else go(`#/p/${pid}/a/${id}`); },
      () => { ui.selecting = true; toggleSel(pid, id); });
  });

  // Selection bar (appears after holding an ID)
  document.body.classList.toggle('selecting', ui.selecting);
  const allSel = rows.length && rows.every(x => ui.selected.has(x.a.id));
  $('#selbar').innerHTML = `
    <span class="count">${ui.selected.size} selected</span>
    <button class="btn sm" data-a="all">${allSel ? 'None' : 'All'}</button>
    <button class="btn sm" data-a="set">Set…</button>
    <button class="btn sm primary" data-a="status">+ Status</button>
    <button class="btn sm ghost" data-a="x" aria-label="Stop selecting">✕</button>`;
  $('#selbar').querySelectorAll('[data-a]').forEach(b => b.onclick = () => {
    const a = b.dataset.a;
    if (a === 'x') { ui.selecting = false; ui.selected.clear(); renderList(pid); }
    if (a === 'all') { allSel ? ui.selected.clear() : rows.forEach(x => ui.selected.add(x.a.id)); renderList(pid); }
    if (a === 'status') { if (ui.selected.size) addStatusDialog(pid, [...ui.selected]); else toast('Select at least one ID'); }
    if (a === 'set') {
      if (!ui.selected.size) return toast('Select at least one ID');
      const ids = [...ui.selected];
      menu(`Set for ${ids.length} ID${ids.length > 1 ? 's' : ''}`, [
        { label: 'group', fn: () => setGroupDialog(pid, ids) },
        ...projTraits(pid).map(t => ({ label: t, sub: 'Property', fn: () => setTraitDialog(pid, ids, t) })),
      ]);
    }
  });
}

function toggleSel(pid, id) {
  ui.selected.has(id) ? ui.selected.delete(id) : ui.selected.add(id);
  renderList(pid);
}

/* ----- 3c. Detail page of one ID ----- */
function renderAnimal(pid, aid) {
  const p = project(pid), a = animal(aid);
  if (!p || !a) return go(p ? `#/p/${pid}` : '#/');
  document.body.classList.remove('selecting');
  const m = membership(pid, aid);
  const ev = eventsOf(pid, aid);
  const kids = db.animals.filter(x => x.motherId === aid || x.fatherId === aid)
    .sort((x, y) => x.code.localeCompare(y.code, undefined, { numeric: true }));
  const others = db.members.filter(x => x.animalId === aid && x.projectId !== pid).map(x => project(x.projectId)).filter(Boolean);
  const link = id => id ? `<a href="#/p/${pid}/a/${id}">${esc(codeOf(id))}</a>` : '–';
  const st = statusOf(a);
  const unit = isUnit(a), hd = unit ? hatchedOn(aid) : '', hk = unit ? unitKids(aid) : [];

  // back: to the list you came from (e.g. the opened group), not to the tiles
  const backTo = ui.pid === pid && ui.openGroup !== null ? `#/p/${pid}/g/${keyToUrl(ui.openGroup)}` : `#/p/${pid}`;
  // 6) the IDs of that view – to go to the previous / next ID right here
  const seq = m ? stripIds(pid, aid) : [aid], pos = seq.indexOf(aid);
  const prev = seq[pos - 1], next = seq[pos + 1];
  setTop({ back: backTo, title: a.code, actions: [{ icon: I.more, label: 'ID menu', fn: () => animalMenu(pid, aid) }],
    step: seq.length > 1 ? { prev, next, pos: `${pos + 1} / ${seq.length}` } : null });
  app().innerHTML = `
    <section class="wrap ${pageSlide ? 'page-' + pageSlide : ''}">
      ${!m ? `<div class="notice"><span>This ID is not part of <b>${esc(p.name)}</b>.</span><button class="btn sm primary" id="joinBtn">Add to project</button></div>` : ''}
      <div class="hero"><span class="pill ${st}">${st}${a.deathOn ? ' since ' + esc(a.deathOn) : ''}</span>${m && m.group ? `<span class="tag">group ${esc(m.group)}</span>` : ''}${unit ? `<span class="tag unit">unit</span>` : ''}${hd ? `<span class="tag">hatched ${esc(hd)} → ${hk.length} IDs</span>` : ''}</div>
      <dl class="facts">
        <dt>Group</dt><dd>${esc(m && m.group || '–')}</dd>
        ${m ? projTraits(pid).map(t => `<dt>${esc(t)}</dt><dd>${esc(traitsOf(m)[t] || '–')}</dd>`).join('') : ''}
        <dt>Origin</dt><dd>${esc(a.origin || '–')}</dd>
        ${a.fromUnit ? `<dt>From unit</dt><dd>${link(a.fromUnit)}</dd>` : ''}
        ${a.motherId ? `<dt>Mother</dt><dd>${link(a.motherId)}</dd>` : ''}
        ${a.fatherId ? `<dt>Father</dt><dd>${link(a.fatherId)}</dd>` : ''}
        ${shownDates(pid).map(k => `<dt>${esc(dateLabel(k))}</dt><dd>${fmtDate(getDateVal(a, m, k))}</dd>`).join('')}
        <dt>${esc(dateLabel('deathOn'))}</dt><dd>${fmtDate(a.deathOn)}</dd>
      </dl>
      ${unit && m ? `<button class="btn wide primary" id="hatchBtn">Hatch → create IDs</button>` : ''}
      <button class="btn wide" id="editBtn">Edit details</button>
      ${hk.length ? `<h3>Hatched from this unit (${hk.length})</h3><div class="chips">${hk.map(k => `<a class="chip" href="#/p/${pid}/a/${k.id}">${esc(k.code)}</a>`).join('')}</div>` : ''}
      ${kids.length ? `<h3>Offspring (${kids.length})</h3><div class="chips">${kids.map(k => `<a class="chip" href="#/p/${pid}/a/${k.id}">${esc(k.code)}</a>`).join('')}</div>` : ''}
      ${others.length ? `<h3>Also in</h3><div class="chips">${others.map(q => `<a class="chip" href="#/p/${q.id}/a/${aid}">${esc(q.name)}</a>`).join('')}</div>` : ''}
      <h3>Status history in this project</h3>
      ${ev.length ? `<ul class="timeline">${ev.map(e => `
        <li data-ev="${e.id}">
          <div class="tl-head"><span><span class="tl-feature">${esc(e.feature)}</span>${e.value ? ': ' + esc(e.value) : ''}</span>
          <span class="tl-date">${esc(e.date)}${e.time ? ' ' + esc(e.time) : ''}</span></div>
          ${e.note ? `<div class="tl-note">${esc(e.note)}</div>` : ''}
        </li>`).join('')}</ul>` : `<p class="muted">No entries yet.</p>`}
    </section>
    ${m ? `<button class="fab" id="fab">${I.plus}<span>Add status</span></button>` : ''}`;

  pageSlide = null;
  const goId = (id, dir) => { if (!id) return; pageSlide = dir > 0 ? 'next' : 'prev'; location.replace(`#/p/${pid}/a/${id}`); };
  if ($('#prevId')) { $('#prevId').onclick = () => goId(prev, -1); $('#nextId').onclick = () => goId(next, 1); }
  // swipe left / right on the page, arrow keys on a computer
  let x0 = null, y0 = 0;
  app().ontouchstart = e => { x0 = e.target.closest('input, textarea, select, .chips') ? null : e.touches[0].clientX; y0 = e.touches[0].clientY; };
  app().ontouchend = e => {
    if (x0 === null) return;
    const dx = e.changedTouches[0].clientX - x0, dy = e.changedTouches[0].clientY - y0; x0 = null;
    if (Math.abs(dx) > 70 && Math.abs(dx) > Math.abs(dy) * 1.6) goId(dx < 0 ? next : prev, dx < 0 ? 1 : -1);
  };
  idPageKeys = e => {
    if ((e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') || $('#dlg').open || (e.target.closest && e.target.closest('input, textarea, select'))) return;
    e.preventDefault(); goId(e.key === 'ArrowRight' ? next : prev, e.key === 'ArrowRight' ? 1 : -1);
  };
  $('#editBtn').onclick = () => editAnimalDialog(pid, aid);
  if ($('#hatchBtn')) $('#hatchBtn').onclick = () => hatchDialog(pid, aid);
  if ($('#fab')) $('#fab').onclick = () => addStatusDialog(pid, [aid]);
  if ($('#joinBtn')) $('#joinBtn').onclick = () => joinWithPreview(pid, aid);
  app().querySelectorAll('[data-ev]').forEach(li => li.onclick = () => editEventDialog(pid, li.dataset.ev));
}

// ---------------------------------------------------------------------
// 4. DIALOGS
// ---------------------------------------------------------------------

/* ----- Projects ----- */
function newProjectDialog() {
  modal({
    title: 'new project', okText: 'Create',
    body: `<label>Project name<input name="name" required autocomplete="off" placeholder="e.g. Ergandros sex ratio 2026"></label>`,
    onOk: fd => {
      const name = fd.get('name').trim();
      const now = new Date().toISOString();
      const p = { id: uid(), name, features: DEFAULT_FEATURES.slice(), traits: DEFAULT_TRAITS.slice(), filter: emptyFilter(), view: 'groups', groupBy: 'group', dates: ['collectedOn', 'assembledOn'], createdAt: now, updatedAt: now };
      db.projects.push(p); save(); go(`#/p/${p.id}`);
    },
  });
}

function projectMenu(pid) {
  const p = project(pid);
  menu(p.name, [
    { label: 'Add an existing ID', sub: 'An ID from another project – you choose which properties to take over', fn: () => addExistingDialog(pid) },
    { label: 'Status types', sub: 'Suggestions shown when adding a status', fn: () => featuresDialog(pid) },
    { label: 'ID details', sub: 'Properties like colour mark or sex, and dates like the hatching date', fn: () => idDetailsDialog(pid) },
    p.closedAt
      ? { label: 'Reopen project', sub: `Closed on ${p.closedAt} – moves back to the running projects`, fn: () => reopenProject(pid) }
      : { label: 'Close project', sub: 'Moves it to “Closed” on the start screen – still editable', fn: () => closeProjectDialog(pid) },
    { label: 'Export CSV', sub: 'Share by mail, to Google Drive or download', fn: () => exportDialog(pid) },
    { label: 'Rename project', fn: () => modal({
      title: 'rename project', body: `<label>Name<input name="name" required value="${esc(p.name)}"></label>`,
      onOk: fd => { p.name = fd.get('name').trim(); touch(pid); save(); render(); },
    }) },
    { label: 'Delete project', danger: true, fn: () => confirmBox('delete project?',
      `“<b>${esc(p.name)}</b>” and all its status entries will be deleted. IDs that are also in other projects stay there. Consider exporting first.`,
      'Delete', () => {
        db.projects = db.projects.filter(x => x.id !== pid);
        db.members = db.members.filter(m => m.projectId !== pid);
        db.events = db.events.filter(e => e.projectId !== pid);
        cleanupOrphans(); save(); go('#/');
      }) },
  ]);
}

function featuresDialog(pid) {
  const p = project(pid);
  modal({
    title: 'status types', okText: 'Add',
    body: `<p class="muted" style="margin:0">These appear as quick buttons when you add a status. “data type” sets what kind of value it has: number (number keyboard, decimal comma becomes a point), yes / no, or a category with fixed values. “death” is special: it marks the ID as dead.</p>
      <div>${p.features.map((f, i) => { const t = featureType(pid, f); return `<div class="frow">
        <button type="button" class="ftype" data-ed="${i}"><b>${esc(f)}</b><small>${esc(TYPE_LABELS[t.type] || t.type)}${t.unit ? ' · ' + esc(t.unit) : ''}${t.type === 'factor' && (t.levels || []).length ? ' · ' + esc(t.levels.join(', ')) : ''}</small></button>
        <button type="button" class="btn sm" data-ed="${i}">Data type</button>
        <button type="button" class="btn sm ghost" data-rm="${i}">Remove</button></div>`; }).join('')}</div>
      <label>New status type<input name="f" autocomplete="off" placeholder="e.g. web size"></label>`,
    onOpen: f => {
      f.querySelectorAll('[data-rm]').forEach(b => b.onclick = () => {
        const name = p.features[+b.dataset.rm];
        p.features.splice(+b.dataset.rm, 1);
        if (p.featureTypes) Object.keys(p.featureTypes).forEach(k => { if (same(k, name)) delete p.featureTypes[k]; });
        save(); featuresDialog(pid);
      });
      f.querySelectorAll('[data-ed]').forEach(b => b.onclick = () => featureTypeDialog(pid, p.features[+b.dataset.ed]));
    },
    onOk: fd => {
      const v = fd.get('f').trim();
      if (!v) return true;
      addFeature(p, v); save(); featureTypeDialog(pid, v); return false;   // new type: choose its data type right away
    },
  });
}

/** choose the data type of one status type */
function featureTypeDialog(pid, name) {
  const p = project(pid), t = featureType(pid, name);
  const found = valuesFor(pid, name);   // values already used – suggestions for the categories
  modal({
    title: `data type · ${name}`, okText: 'Save',
    body: `
      <label>data type<select name="type">${Object.entries(TYPE_LABELS).map(([k, l]) => `<option value="${k}" ${k === t.type ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
      <label class="check-line" data-show="number"><input type="checkbox" name="integer" ${t.integer ? 'checked' : ''}> whole numbers only (integer)</label>
      <label data-show="number">unit<input name="unit" autocomplete="off" value="${esc(t.unit || '')}" placeholder="e.g. mg, mm"></label>
      <label data-show="factor">categories (one per line)<textarea name="levels" rows="5" placeholder="aggressive&#10;passive&#10;hiding">${esc((t.levels && t.levels.length ? t.levels : found).join('\n'))}</textarea></label>
      <p class="hint" data-show="factor">${found.length ? 'Pre-filled with the values you already used.' : ''} “other …” in the list lets you type a value that is not listed.</p>
      <p class="hint" data-show="auto">The app guesses from your entries, like before.</p>
      <p class="hint" data-show="event">No value field – the entry only records that it happened, with its date (like death). Tip: if you check every animal regularly, use “yes / no” – then the “no”s are recorded too, which matters for the analysis.</p>
      <p class="hint" data-show="yesno">For checks, e.g. molt: enter only the animals where it happened (“yes” is pre-selected) – at the end, “finish check” sets all others in the view to “no”.</p>
      <p class="hint">Only the input changes – entries you already made stay as they are.</p>`,
    onOpen: f => {
      const sync = () => f.querySelectorAll('[data-show]').forEach(el => { el.hidden = el.dataset.show !== f.type.value; });
      f.type.onchange = sync; sync();
    },
    onOk: fd => {
      const type = fd.get('type');
      const conf = { type };
      if (type === 'number') { conf.integer = !!fd.get('integer'); conf.unit = fd.get('unit').trim(); }
      if (type === 'factor') conf.levels = uniq(fd.get('levels').split(/[\n,;]+/));
      p.featureTypes = p.featureTypes || {};
      Object.keys(p.featureTypes).forEach(k => { if (same(k, name)) delete p.featureTypes[k]; });
      if (type !== 'auto' || isDeathFeature(name)) p.featureTypes[name] = conf;   // death: keep "not set" if chosen explicitly
      touch(pid); save();
      setTimeout(() => featuresDialog(pid));
    },
  });
}

/* ----- IDs ----- */
function joinProject(pid, aid, group = '', assembledOn = '') {
  if (!membership(pid, aid)) db.members.push({ projectId: pid, animalId: aid, group, assembledOn, joinedAt: new Date().toISOString() });
  touch(pid);
}

/** Find a parent by its ID code; if it does not exist yet, create it (as a new ID without project). */
function resolveParent(code) {
  code = String(code || '').trim();
  if (!code) return null;
  let a = animalByCode(code);
  if (!a) { a = { id: uid(), code, createdAt: new Date().toISOString() }; db.animals.push(a); }
  return a.id;
}

function idFields(pid, d = {}) {
  return `
    <label>Group<input name="group" list="dl-groups" autocomplete="off" value="${esc(d.group || '')}"></label>
    ${d.noTraits ? '' : traitFields(pid, d.traits || {})}
    <label>Origin (site / colony / lab line)<input name="origin" list="dl-origins" autocomplete="off" value="${esc(d.origin || '')}"></label>
    ${shownDates(pid).length ? `<div class="row2">
      ${shownDates(pid).map(k => `<label>${esc(dateLabel(k))}<input type="date" name="dt|${esc(k)}" value="${esc(getDateVal(d.a, d.m, k))}"></label>`).join('')}
    </div>` : ''}
    ${datalist('dl-groups', groupsOf(pid))}${datalist('dl-origins', origins())}`;
}

/** Inputs for all properties (name="trait-0", "trait-1" …) */
function traitFields(pid, values) {
  const list = projTraits(pid);
  if (!list.length) return '';
  return list.map((t, i) => `
    <label>${esc(t)}<input name="trait-${i}" list="dl-trait-${i}" autocomplete="off" value="${esc(values[t] || '')}"></label>
    ${datalist(`dl-trait-${i}`, traitValues(t))}`).join('');
}
/** Read the shown date inputs back: [[key, value], …] – hidden dates are not touched */
const readDates = (pid, fd) => shownDates(pid).map(k => [k, fd.get('dt|' + k) || '']);
/** Read the property inputs back: [[name, value], …] */
const readTraits = (pid, fd) => projTraits(pid).map((t, i) => [t, (fd.get(`trait-${i}`) || '').trim()]);

/* ----- Automatic IDs -----
   4 characters from digits + capital letters, WITHOUT look-alikes
   (0/O, 1/I/L, 5/S, 2/Z, 8/B are left out → easy to read on a vial).
   25 characters → 25^4 = 390 625 possible IDs.
   Never repeats: checked against ALL IDs in ALL projects (incl. parents). */
const AUTO_CHARS = '34679ACDEFGHJKMNPQRTUVWXY';
const AUTO_LEN = 4;

function randomCode() {
  const r = new Uint32Array(AUTO_LEN);
  crypto.getRandomValues(r);
  return Array.from(r, x => AUTO_CHARS[x % AUTO_CHARS.length]).join('');
}
/** n new, unique automatic IDs */
function autoCodes(n = 1, exclude = []) {
  const taken = new Set([...db.animals.map(a => a.code.trim().toUpperCase()), ...exclude]);
  const out = [];
  let tries = 0;
  while (out.length < n && tries++ < n * 1000) {
    const c = randomCode();
    if (!taken.has(c)) { taken.add(c); out.push(c); }
  }
  return out;
}

function newIdDialog(pid, preset = {}) {
  let auto = autoCodes(1)[0];   // pre-filled suggestion
  const p = project(pid);
  let kind = preset.kind || p.lastKind || 'individual';   // remembers what you created last in this project
  modal({
    title: 'new id', okText: 'Create',
    body: `
      <div class="seg kind-seg" role="group" aria-label="individual or unit">
        <button type="button" data-kind="individual" aria-pressed="${kind === 'individual'}">Individual</button>
        <button type="button" data-kind="unit" aria-pressed="${kind === 'unit'}">Unit</button>
      </div>
      <p class="hint" id="kindHint"></p>
      <div class="row2">
        <label><span>ID <span class="req">*</span></span>
          <span class="id-input">
            <input name="code" required autocomplete="off" value="${auto}">
            <button type="button" class="btn" id="reroll" title="New automatic ID" aria-label="New automatic ID">↻</button>
          </span></label>
        <label>How many?<input name="count" type="number" min="1" max="500" value="1" inputmode="numeric"></label>
      </div>
      <p class="hint" id="codeHint"></p>
      ${idFields(pid, Object.assign({}, preset))}`,
    onOpen: f => {
      const isAuto = () => { const c = f.code.value.trim(); return !c || c === auto; };
      const hint = () => {
        const code = f.code.value.trim(), n = +f.count.value || 1;
        let t = '';
        if (n > 1 && isAuto()) t = `Creates ${n} new automatic IDs (4 characters, unique).`;
        else if (isAuto()) t = 'Automatic ID – unique across all projects. Type your own ID to replace it.';
        else if (n > 1) t = `Creates ${n} IDs: <span class="code">${esc(seriesCodes(code || 'ID', n).slice(0, 3).join(', '))} …</span>`;
        else if (code) {
          const a = animalByCode(code);
          if (a && membership(pid, a.id)) t = '⚠ This ID is already in this project.';
          else if (a) t = 'This ID exists in another project – it will be added here, and you can choose which properties to take over.';
        }
        f.querySelector('#codeHint').innerHTML = t;
      };
      f.code.oninput = hint; f.count.oninput = hint;
      const kindUi = () => {
        f.querySelectorAll('[data-kind]').forEach(b => b.setAttribute('aria-pressed', b.dataset.kind === kind));
        f.querySelector('#kindHint').textContent = kind === 'unit'
          ? 'A unit stands for several animals you can’t tell apart – e.g. a cocoon, nest or brood. Later: “Hatch → create IDs” on its page.'
          : 'One animal you can recognise.';
      };
      f.querySelectorAll('[data-kind]').forEach(b => b.onclick = () => { kind = b.dataset.kind; kindUi(); });
      kindUi();
      f.querySelector('#reroll').onclick = () => { auto = autoCodes(1)[0]; f.code.value = auto; hint(); };
      hint();
    },
    onOk: fd => {
      const code = fd.get('code').trim();
      const n = Math.max(1, Math.min(500, +fd.get('count') || 1));
      const useAuto = !code || code === auto;
      const codes = useAuto
        ? (n > 1 ? [auto, ...autoCodes(n - 1, [auto])] : [auto])
        : (n > 1 ? seriesCodes(code, n) : [code]);
      const group = fd.get('group').trim(), assembledOn = fd.get('dt|assembledOn') || '';
      const entered = Object.fromEntries(readTraits(pid, fd).filter(([, v]) => v));
      let created = 0, skipped = 0;
      const linked = [];
      codes.forEach(c => {
        let a = animalByCode(c);
        if (a && membership(pid, a.id)) { skipped++; return; }
        if (!a) { a = { id: uid(), code: c, createdAt: new Date().toISOString() }; if (kind === 'unit') a.kind = 'unit'; db.animals.push(a); created++; }
        else linked.push(a);
        // shared fields: only fill what is still empty for existing IDs
        a.origin = a.origin || fd.get('origin').trim();
        // shared dates: only fill what is still empty for existing IDs (assembling date: joinProject below)
        readDates(pid, fd).forEach(([k, v]) => { if (v && dateShared(k) && !getDateVal(a, null, k)) setDateVal(a, null, k, v); });
        if (linked.includes(a)) return;            // existing IDs: properties via take-over below
        joinProject(pid, a.id, group, assembledOn);
        Object.entries(entered).forEach(([t, v]) => setTrait(pid, a.id, t, v));
      });
      // IDs from other projects: one → preview with checkboxes, several → take over everything
      linked.forEach(a => { if (linked.length > 1) joinWithPreview(pid, a.id, { group, assembledOn, entered, auto: true }); });
      p.lastKind = kind;
      save(); render();
      const msg = [created && `${created} ${kind === 'unit' ? 'unit' + (created === 1 ? '' : 's') : ''} created`.replace('  ', ' '), linked.length > 1 && `${linked.length} added from other projects (properties taken over)`, skipped && `${skipped} already here`].filter(Boolean).join(', ');
      if (msg) toast(msg);
      if (linked.length === 1) setTimeout(() => joinWithPreview(pid, linked[0].id, { group, assembledOn, entered }));
      if (skipped && !created && !linked.length) return false;
    },
  });
}

/** The other project an ID was in most recently (newest entry there, or when it joined). */
function latestOtherMembership(pid, aid) {
  const last = m => [m.joinedAt || '', (project(m.projectId) || {}).createdAt || '',
    ...db.events.filter(e => e.projectId === m.projectId && e.animalId === aid).map(e => e.createdAt || '')].sort().pop();
  return db.members.filter(m => m.animalId === aid && m.projectId !== pid && project(m.projectId))
    .sort((x, y) => last(y).localeCompare(last(x)))[0] || null;
}

/**
 * Add an existing ID to a project and take over its properties from its latest other project.
 * Shows a preview with checkboxes (unless auto). Values typed in "New ID" (entered) win.
 * Each taken-over property gets a history entry "taken over from <project>".
 */
function joinWithPreview(pid, aid, { group = '', assembledOn = '', entered = {}, auto = false } = {}) {
  const a = animal(aid), src = latestOtherMembership(pid, aid);
  const srcName = src ? project(src.projectId).name : '';
  const srcTraits = traitsOf(src);
  const list = projTraits(pid);
  const rows = uniq([...Object.keys(srcTraits).filter(t => srcTraits[t]), ...Object.keys(entered)])
    .map(t => ({ t, v: entered[t] || srcTraits[t], entered: !!entered[t], isNew: !list.some(x => same(x, t)) }));

  const finish = chosen => {
    joinProject(pid, aid, group, assembledOn);
    chosen.forEach(r => setTrait(pid, aid, addTrait(pid, r.t), r.v, todayStr(), r.entered ? 'set' : `taken over from ${srcName}`));
    touch(pid); save();
    if (!auto) { render(); toast(`${a.code} added${chosen.length ? ` · ${chosen.length} propert${chosen.length === 1 ? 'y' : 'ies'}` : ''}`); }
  };
  if (auto || !rows.length) return finish(rows);

  modal({
    title: `add ${a.code} to ${project(pid).name}`, okText: 'Add',
    body: `<p style="margin:0">Take over these properties${src ? ` from <b>${esc(srcName)}</b>` : ''}:</p>
      <div class="takeover">${rows.map((r, i) => `
        <label class="check-line"><input type="checkbox" name="r${i}" checked>
          <span><b>${esc(r.t)}:</b> ${esc(r.v)}${r.entered ? ' <small class="muted">(entered now)</small>' : ''}${r.isNew ? ' <small class="muted">(new in this project)</small>' : ''}</span></label>`).join('')}</div>
      <p class="hint">Untick what should not be taken over. Afterwards the projects are independent: changes here do not change <b>${esc(srcName || 'the other project')}</b>.</p>`,
    onOk: fd => finish(rows.filter((r, i) => fd.get('r' + i))),
  });
}

/** "F", 12 → F01 … F12 */
function seriesCodes(prefix, n) {
  const w = Math.max(2, String(n).length);
  return Array.from({ length: n }, (_, i) => prefix + String(i + 1).padStart(w, '0'));
}

/* ----- Hatch: a unit (cocoon, nest …) → new IDs -----
   The new IDs: fromUnit = the unit, same origin, optionally the unit's group and properties,
   and the hatching date in your date field "hatching date" (created and shown if needed).
   The unit gets a status "hatched" (value = number of new IDs). You can hatch again later (more IDs). */
function hatchDialog(pid, uid_) {
  const u = animal(uid_), um = membership(pid, uid_);
  const props = Object.entries(traitsOf(um)).filter(([, v]) => v);
  const hatchField = dateFields().find(n => /hatch|schlupf|schlüpf/i.test(n)) || 'hatching date';
  const prefix = u.code + '-';
  // continue numbering: K01-01 … K01-23, next time K01-24 …
  const used = db.animals.map(a => a.code).filter(c => c.toUpperCase().startsWith(prefix.toUpperCase())).map(c => parseInt(c.slice(prefix.length), 10)).filter(Number.isFinite);
  const start = used.length ? Math.max(...used) + 1 : 1;
  const codesFor = (how, n) => {
    if (how === 'auto') return autoCodes(n);
    const w = Math.max(2, String(start + n - 1).length);
    return Array.from({ length: n }, (_, i) => prefix + String(start + i).padStart(w, '0'));
  };
  modal({
    title: `hatch ${u.code}`, okText: 'Create IDs',
    body: `
      <div class="row2">
        <label>Hatching date<input type="date" name="date" required value="${todayStr()}"></label>
        <label>How many IDs?<input name="n" type="number" min="1" max="500" required inputmode="numeric" placeholder="e.g. 20"></label>
      </div>
      <label>ID codes
        <select name="how">
          <option value="series">${esc(prefix)}${String(start).padStart(2, '0')}, ${esc(prefix)}${String(start + 1).padStart(2, '0')} … (from the unit)</option>
          <option value="auto">automatic (4 characters)</option>
        </select></label>
      <p class="hint" id="hatchHint"></p>
      ${um.group ? `<label class="check-line"><input type="checkbox" name="g" checked> Same group (<b>${esc(um.group)}</b>)</label>` : ''}
      ${props.length ? `<label class="check-line"><input type="checkbox" name="pr" checked> Take over properties: ${props.map(([t, v]) => `${esc(t)} <b>${esc(v)}</b>`).join(', ')}</label>` : ''}
      <p class="hint">Each new ID links to <b>${esc(u.code)}</b> (“from unit”, own column in the CSV) and gets the date as “${esc(hatchField)}”. <b>${esc(u.code)}</b> gets the status “${HATCH_FEATURE}”. You can hatch again later if more come.</p>`,
    onOpen: f => {
      const hint = () => {
        const n = Math.max(0, Math.min(500, +f.n.value || 0));
        f.querySelector('#hatchHint').innerHTML = n ? `Creates ${n} IDs: <span class="code">${esc(codesFor(f.how.value, Math.min(n, 3)).join(', '))}${n > 3 ? ' …' : ''}</span>` : '';
      };
      f.n.oninput = hint; f.how.onchange = hint; hint();
    },
    onOk: fd => {
      const n = Math.max(1, Math.min(500, +fd.get('n') || 0)), date = fd.get('date') || todayStr();
      const codes = codesFor(fd.get('how'), n);
      if (codes.some(c => animalByCode(c))) { toast('Some of these IDs exist already – choose automatic IDs'); return false; }
      const key = addDateField(pid, hatchField);
      const group = fd.get('g') ? um.group : '';
      codes.forEach(c => {
        const a = { id: uid(), code: c, fromUnit: u.id, origin: u.origin || '', createdAt: new Date().toISOString() };
        db.animals.push(a);
        setDateVal(a, null, key, date);
        joinProject(pid, a.id, group, '');
        if (fd.get('pr')) props.forEach(([t, v]) => setTrait(pid, a.id, t, v, date, `from unit ${u.code}`));
      });
      db.events.push({ id: uid(), projectId: pid, animalId: u.id, feature: HATCH_FEATURE, value: String(n), date, time: nowTime(),
        note: `${codes[0]}${n > 1 ? ' – ' + codes[n - 1] : ''}`, createdAt: new Date().toISOString() });
      touch(pid); save(); render();
      toast(`${n} ID${n === 1 ? '' : 's'} created from ${u.code}`);
    },
  });
}

function addExistingDialog(pid) {
  const candidates = db.animals.filter(a => !membership(pid, a.id));
  if (!candidates.length) return toast('There are no IDs outside this project yet');
  modal({
    title: 'add existing id', okText: 'Add',
    body: `<label>ID<input name="code" required list="dl-ex" autocomplete="off"></label>
      <label>Group in this project<input name="group" list="dl-groups" autocomplete="off"></label>
      ${datalist('dl-ex', sortNat(candidates.map(a => a.code)))}${datalist('dl-groups', groupsOf(pid))}`,
    onOk: fd => {
      const a = animalByCode(fd.get('code'));
      if (!a) { toast('Unknown ID'); return false; }
      const group = fd.get('group').trim();
      setTimeout(() => joinWithPreview(pid, a.id, { group }));
    },
  });
}

function editAnimalDialog(pid, aid, seq = null) {
  const a = animal(aid), mem = membership(pid, aid), m = mem || {};
  if (mem && !seq) seq = stripIds(pid, aid);
  const strip = mem && seq.length > 1;
  let dirty = false;
  const saveFrom = fd => {
    a.origin = fd.get('origin').trim();
    a.deathOn = fd.get('deathOn');
    readDates(pid, fd).forEach(([k, v]) => { if (k !== 'assembledOn') setDateVal(a, mem, k, v); });
    const nd = (fd.get('newDateName') || '').trim();
    if (nd) setDateVal(a, mem, addDateField(pid, nd), fd.get('newDateValue'));
    if (mem) {
      const tDate = fd.get('traitDate') || todayStr();
      readTraits(pid, fd).forEach(([t, v]) => setTrait(pid, aid, t, v, tDate));
      const nt = fd.get('newTrait').trim();
      if (nt) setTrait(pid, aid, addTrait(pid, nt), fd.get('newTraitValue'), tDate);
      mem.group = fd.get('group').trim();
      if (shownDates(pid).includes('assembledOn')) mem.assembledOn = fd.get('dt|assembledOn') || '';
    }
    touch(pid); cleanupOrphans(); save();
  };
  modal({
    title: `edit ${a.code}`,
    body: `${idFields(pid, { group: m.group, traits: traitsOf(mem), noTraits: !mem, origin: a.origin, a, m: mem })}
      <label>${esc(dateLabel('deathOn'))} (empty = alive)<input type="date" name="deathOn" value="${esc(a.deathOn || '')}"></label>
      <fieldset><legend>Add your own date</legend>
        <div class="row2">
          <label>Name<input name="newDateName" autocomplete="off" placeholder="e.g. hatching date" list="dl-datefields"></label>
          <label>Date<input type="date" name="newDateValue"></label>
        </div>
        ${datalist('dl-datefields', ['hatching date', 'moulting to adult', 'egg sac laid'].filter(x => !dateFields().some(n => same(n, x))))}
      </fieldset>
      ${mem ? `<fieldset><legend>Add a new property</legend>
        <div class="row2">
          <label>Name<input name="newTrait" autocomplete="off" placeholder="e.g. morph"></label>
          <label>Value<input name="newTraitValue" autocomplete="off"></label>
        </div>
      </fieldset>
      <label>Date of property changes<input type="date" name="traitDate" value="${todayStr()}"></label>` : ''}
      <p class="hint">Group, assembling date and properties belong to this project. Origin and the other dates are shared by all projects of this ID. Which dates you see: ⋮ → ID details. Property changes are written into this project's history.</p>`,
    onOpen: f => {
      if (!strip) return;
      f.oninput = () => { dirty = true; };
      wireStrip(f, pid, seq, aid,
        () => { if (dirty) { saveFrom(new FormData(f)); toast(`Saved ${a.code}`); } },
        next => editAnimalDialog(pid, next, seq));
    },
    onOk: fd => { saveFrom(fd); render(); toast('Saved'); },
  });
}

function animalMenu(pid, aid) {
  const a = animal(aid);
  const inOthers = db.members.some(m => m.animalId === aid && m.projectId !== pid);
  menu(a.code, [
    { label: 'Rename ID', fn: () => modal({
      title: 'rename id', body: `<label>ID<input name="code" required value="${esc(a.code)}"></label>`,
      onOk: fd => {
        const c = fd.get('code').trim(); const other = animalByCode(c);
        if (other && other.id !== aid) { toast('This ID already exists'); return false; }
        a.code = c; save(); render();
      },
    }) },
    ...(membership(pid, aid) ? [{ label: 'Remove from this project', sub: inOthers ? 'Stays in its other projects' : 'Also deletes its entries in this project', danger: true,
      fn: () => confirmBox('remove from project?', `<b>${esc(a.code)}</b> and its status entries in this project will be removed.`, 'Remove', () => {
        db.members = db.members.filter(m => !(m.projectId === pid && m.animalId === aid));
        db.events = db.events.filter(e => !(e.projectId === pid && e.animalId === aid));
        cleanupOrphans(); save(); go(`#/p/${pid}`);
      }) }] : []),
    { label: 'Delete ID everywhere', danger: true, sub: 'From all projects, with all entries',
      fn: () => confirmBox('delete id everywhere?', `<b>${esc(a.code)}</b> will be deleted from all projects. Parent links to it are removed.`, 'Delete', () => {
        db.animals = db.animals.filter(x => x.id !== aid);
        db.members = db.members.filter(m => m.animalId !== aid);
        db.events = db.events.filter(e => e.animalId !== aid);
        db.animals.forEach(x => { if (x.motherId === aid) x.motherId = null; if (x.fatherId === aid) x.fatherId = null; });
        save(); go(`#/p/${pid}`);
      }) },
  ]);
}

function setGroupDialog(pid, aids) {
  modal({
    title: `set group for ${aids.length} id${aids.length > 1 ? 's' : ''}`, okText: 'Set',
    body: `<label>Group<input name="group" list="dl-groups" autocomplete="off"></label>${datalist('dl-groups', groupsOf(pid))}`,
    onOk: fd => {
      aids.forEach(id => { const m = membership(pid, id); if (m) m.group = fd.get('group').trim(); });
      touch(pid); save(); ui.selecting = false; ui.selected.clear(); render(); toast('Group set');
    },
  });
}

function setTraitDialog(pid, aids, t) {
  modal({
    title: `${t} for ${aids.length} id${aids.length > 1 ? 's' : ''}`, okText: 'Set',
    body: `<label>${esc(t)}<input name="v" list="dl-tv" autocomplete="off"></label>
      <label>Date<input type="date" name="date" value="${todayStr()}"></label>
      <p class="hint">Empty value removes the property.</p>${datalist('dl-tv', traitValues(t))}`,
    onOk: fd => {
      let n = 0;
      aids.forEach(id => { if (setTrait(pid, id, t, fd.get('v'), fd.get('date'))) n++; });
      touch(pid); save(); ui.selecting = false; ui.selected.clear(); render(); toast(`${t} changed for ${n} ID${n === 1 ? '' : 's'}`);
    },
  });
}

/** ID details of ONE project: its properties (colour mark, sex …) and which dates it shows. */
function idDetailsDialog(pid) {
  const p = project(pid), list = projTraits(pid);
  const ms = () => membersOf(pid);
  const shown = shownDates(pid), keys = [...shown, ...allDateKeys().filter(k => !shown.includes(k))];
  const again = () => setTimeout(() => idDetailsDialog(pid));
  const row = (label, buttons, extra = '') => `<div class="frow"><span>${label}${extra}</span><span>${buttons}</span></div>`;
  modal({
    title: `id details · ${p.name}`, okText: 'Add',
    body: `
      <fieldset><legend>Properties</legend>
        <p class="muted" style="margin:0">Lasting details in this project, e.g. colour mark or sex. Every change is logged in the history. Other projects have their own properties.</p>
        <div>${list.map((t, i) => row(esc(t), `
          <button type="button" class="btn sm ghost" data-ren="${i}">Rename</button>
          <button type="button" class="btn sm ghost" data-rm="${i}">Remove</button>`)).join('') || '<p class="muted">No properties yet.</p>'}</div>
        <label>New property<input name="t" autocomplete="off" placeholder="e.g. morph"></label>
      </fieldset>
      <fieldset><legend>Dates</legend>
        <p class="muted" style="margin:0">Tick the dates this project shows. Hidden dates keep their values. Dates marked <b>all projects</b> belong to the ID itself.</p>
        <div>${keys.map((k, i) => row(`<label class="check-line" style="margin:0"><input type="checkbox" data-show="${i}" ${shown.includes(k) ? 'checked' : ''}> ${esc(dateLabel(k))}</label>`, `
          <button type="button" class="btn sm ghost" data-dren="${i}">Rename</button>
          ${k.startsWith('d:') ? `<button type="button" class="btn sm ghost" data-drm="${i}">Remove</button>` : ''}`,
          `<small class="muted" style="display:block;padding-left:34px">${dateShared(k) ? 'all projects' : 'this project'}</small>`)).join('')}
          ${row(`<span style="padding-left:34px">${esc(dateLabel('deathOn'))}</span>`, `<button type="button" class="btn sm ghost" data-dren="death">Rename</button>`, '<small class="muted" style="display:block;padding-left:34px">always shown</small>')}</div>
        <label>New date<input name="d" autocomplete="off" placeholder="e.g. hatching date" list="dl-df"></label>
        ${datalist('dl-df', ['hatching date', 'moulting to adult', 'egg sac laid'].filter(x => !dateFields().some(n => same(n, x))))}
      </fieldset>`,
    onOpen: f => {
      // properties
      f.querySelectorAll('[data-rm]').forEach(b => b.onclick = () => {
        const t = list[+b.dataset.rm];
        confirmBox(`remove “${t}”?`, `The current “${esc(t)}” values of the IDs in this project are removed. Entries already in the history stay.`, 'Remove', () => {
          p.traits = list.filter(x => x !== t);
          ms().forEach(m => { if (m.traits) delete m.traits[t]; });
          ensureFilter(p); delete p.filter.traits[t]; if (p.groupBy === 't:' + t) p.groupBy = 'group';
          save(); render(); idDetailsDialog(pid);
        });
      });
      f.querySelectorAll('[data-ren]').forEach(b => b.onclick = () => {
        const old = list[+b.dataset.ren];
        modal({
          title: 'rename property', body: `<label>Name<input name="n" required value="${esc(old)}"></label>`,
          onOk: fd => {
            const n = fd.get('n').trim();
            if (list.some(x => x !== old && same(x, n))) { toast('This property already exists'); return false; }
            list[list.indexOf(old)] = n;
            ms().forEach(m => { if (m.traits && old in m.traits) { m.traits[n] = m.traits[old]; delete m.traits[old]; } });
            db.events.forEach(e => { if (e.projectId === pid && e.kind === 'trait' && e.feature === old) e.feature = n; });
            ensureFilter(p);
            if (p.filter.traits[old]) { p.filter.traits[n] = p.filter.traits[old]; delete p.filter.traits[old]; }
            if (p.groupBy === 't:' + old) p.groupBy = 't:' + n;
            save(); render(); again();
          },
        });
      });
      // dates: show / hide in this project (takes effect at once)
      f.querySelectorAll('[data-show]').forEach(c => c.onchange = () => {
        const k = keys[+c.dataset.show];
        p.dates = c.checked ? [...shownDates(pid), k] : shownDates(pid).filter(x => x !== k);
        touch(pid); save(); render();
      });
      f.querySelectorAll('[data-dren]').forEach(b => b.onclick = () => {
        const k = b.dataset.dren === 'death' ? 'deathOn' : keys[+b.dataset.dren], old = dateLabel(k);
        modal({
          title: 'rename date', body: `<label>Name<input name="n" required value="${esc(old)}"></label>
            <p class="hint">${dateShared(k) ? 'The new name is used in all projects. ' : ''}The CSV column gets the new name too – adjust your R script if it uses the old one.</p>`,
          onOk: fd => {
            const n = fd.get('n').trim();
            if ([...allDateKeys(), 'deathOn'].some(x => x !== k && same(dateLabel(x), n))) { toast('This date already exists'); return false; }
            if (k.startsWith('d:')) {
              const o = k.slice(2), nk = 'd:' + n;
              db.dateFields[dateFields().indexOf(o)] = n;
              db.animals.forEach(a => { if (a.dates && o in a.dates) { a.dates[n] = a.dates[o]; delete a.dates[o]; } });
              db.projects.forEach(q => { if (q.dates) q.dates = q.dates.map(x => x === k ? nk : x); });
            } else (db.dateLabels = db.dateLabels || {})[k] = n;
            save(); render(); again();
          },
        });
      });
      f.querySelectorAll('[data-drm]').forEach(b => b.onclick = () => {
        const k = keys[+b.dataset.drm], n = k.slice(2), used = db.animals.filter(a => datesOf(a)[n]).length;
        confirmBox(`remove “${n}” everywhere?`, `${used ? `<b>${used}</b> ID${used === 1 ? ' has' : 's have'} a “${esc(n)}” date. These dates are deleted – in <b>all</b> projects.` : 'No ID has this date yet.'} To hide it only here, untick it instead.`, 'Remove', () => {
          db.dateFields = dateFields().filter(x => x !== n);
          db.animals.forEach(a => { if (a.dates) delete a.dates[n]; });
          db.projects.forEach(q => { if (q.dates) q.dates = q.dates.filter(x => x !== k); });
          save(); render(); idDetailsDialog(pid);
        });
      });
    },
    onOk: fd => {
      const t = fd.get('t').trim(), d = fd.get('d').trim();
      if (!t && !d) return true;
      if (t) addTrait(pid, t);
      if (d) addDateField(pid, d);
      save(); render(); again();
    },
  });
}

/** add an own date (or find it) and show it in this project → its key "d:<name>" */
function addDateField(pid, name) {
  let have = dateFields().find(n => same(n, name));
  if (!have) { dateFields().push(name); have = name; }
  const k = 'd:' + have, p = project(pid);
  if (p && !shownDates(pid).includes(k)) p.dates = [...shownDates(pid), k];
  return k;
}

/* ----- Close / reopen a project (only a mark on the start screen, nothing is locked) ----- */
function closeProjectDialog(pid) {
  const p = project(pid);
  modal({
    title: 'close project?', okText: 'Close project',
    body: `<p style="margin:0">“<b>${esc(p.name)}</b>” moves to <b>closed</b> on the start screen. You can still open, edit and export it, and reopen it at any time.</p>
      <label>Closing date<input type="date" name="d" required value="${todayStr()}"></label>`,
    onOk: fd => {
      p.closedAt = fd.get('d');
      (p.closeLog = p.closeLog || []).push({ closed: p.closedAt });
      save(); go('#/'); toast('Project closed');
    },
  });
}
function reopenProject(pid) {
  const p = project(pid);
  (p.closeLog = p.closeLog || []).push({ reopened: todayStr() });
  p.closedAt = null;
  touch(pid); save(); render(); toast('Project reopened');
}

/* ----- Status entries ----- */
function statusFields(pid, d) {
  const p = project(pid);
  return `
    <div class="chips" id="quick">${p.features.map(f => `<button type="button" class="chip" data-f="${esc(f)}">${esc(f)}</button>`).join('')}</div>
    <label><span>Status / feature <span class="req">*</span></span><input name="feature" required list="dl-features" autocomplete="off" value="${esc(d.feature || '')}" placeholder="e.g. molt"></label>
    <label>Value<input name="value" list="dl-values" autocomplete="off" value="${esc(d.value || '')}" placeholder="e.g. yes · 23.4 · aggressive"></label>
    <div class="row2">
      <label>Date<input type="date" name="date" required value="${esc(d.date || todayStr())}"></label>
      <label>Time<input type="time" name="time" value="${esc(d.time == null ? nowTime() : d.time)}"></label>
    </div>
    <label>Note<textarea name="note" rows="2">${esc(d.note || '')}</textarea></label>
    <p class="hint" id="deathHint"></p>
    ${datalist('dl-features', p.features)}<datalist id="dl-values"></datalist>`;
}
function wireStatusFields(pid, f) {
  const update = () => {
    f.querySelector('#dl-values').innerHTML = valuesFor(pid, f.feature.value).map(v => `<option value="${esc(v)}">`).join('');
    f.querySelector('#deathHint').textContent = isDeathFeature(f.feature.value) ? '“death” marks the ID as dead on this date (shared by all its projects).' : '';
  };
  f.feature.oninput = update;
  f.querySelectorAll('#quick [data-f]').forEach(b => b.onclick = () => { f.feature.value = b.dataset.f; update(); f.value.focus(); });
  update();
}

/* ----- Data types of status types -----
   project.featureTypes = { "weight": { type: 'number', integer: false, unit: 'mg' },
                            "molt":   { type: 'yesno' },
                            "behaviour": { type: 'factor', levels: ['aggressive', 'passive'] } }
   type: auto (not set – the app guesses, like before) · number · yesno · factor · text
         · event (no value – only THAT and WHEN it happened, e.g. death; death is "event" unless set otherwise)
   Only the input changes (number keyboard, yes/no, list); entries are stored as before. */
const TYPE_LABELS = { auto: 'not set (auto)', number: 'number (numeric)', yesno: 'yes / no – for checks (logical)', factor: 'category (factor)', text: 'text (character)', event: 'happened – no value (event)' };
function featureType(pid, feature) {
  const t = (project(pid) || {}).featureTypes || {};
  const k = Object.keys(t).find(x => same(x, feature));
  if (k) return t[k];
  return isDeathFeature(feature) ? { type: 'event' } : { type: 'auto' };   // death needs no value
}
const isNumber = v => /^[-+]?(\d+\.?\d*|\.\d+)(e[-+]?\d+)?$/i.test(String(v).trim());
/** "23,4" → "23.4" for number types (decimal comma from German keyboards) */
function normalizeValue(pid, feature, value) {
  value = String(value || '').trim();
  if (featureType(pid, feature).type !== 'number') return value;
  const n = value.replace(/\s+/g, '').replace(',', '.');
  return isNumber(n) ? n : value;   // text (e.g. "lost leg") stays exactly as typed
}
/** a short warning if the value does not fit the type – shown, but saving is still possible */
function valueWarning(pid, feature, value) {
  const t = featureType(pid, feature), v = normalizeValue(pid, feature, value);
  if (!v || t.type !== 'number') return '';
  if (!isNumber(v)) return 'not a number – it will be saved as text';
  if (t.integer && !/^[-+]?\d+$/.test(v)) return 'not a whole number';
  return '';
}
/** the value field of one status line, depending on the data type of its status */
function valueCell(pid, feature, value = '', i = 0) {
  const t = featureType(pid, feature), unit = t.unit ? ` (${esc(t.unit)})` : '';
  if (t.type === 'event') return `<span>value</span><span class="evcell">✓ happened on this date</span><input type="hidden" name="value" value="">`;
  if (t.type === 'number') return `<span>value${unit}</span>
    <input name="value" inputmode="decimal" autocomplete="off" value="${esc(value)}" placeholder="${t.integer ? 'e.g. 3' : 'e.g. 23.4'}"><small class="vwarn"></small>`;
  if (t.type === 'yesno' || (t.type === 'factor' && (t.levels || []).length)) {
    const opts = t.type === 'yesno' ? ['yes', 'no'] : t.levels;
    const known = !value || opts.some(o => same(o, value));
    if (!known) return `<span>value</span><input name="value" autocomplete="off" value="${esc(value)}">`;
    if (t.type === 'yesno') {   // "yes" is pre-selected – you only change it to "no"
      const v = value || 'yes';
      return `<span>value</span><select name="value">${opts.map(o => `<option ${same(o, v) ? 'selected' : ''}>${esc(o)}</option>`).join('')}</select>`;
    }
    return `<span>value</span><select name="value"><option value=""></option>${opts.map(o => `<option ${same(o, value) ? 'selected' : ''}>${esc(o)}</option>`).join('')}<option value="__other">other …</option></select>`;
  }
  return `<span>value</span><input name="value" list="dl-v${i}" autocomplete="off" value="${esc(value)}" placeholder="e.g. 23.4">`;
}

/* ----- Several status lines in "add status" -----
   Each line = status + value. Date, time and note are shared. With the strip, the status
   types of all lines are kept for the next ID (only the values are empty again). */
let rowSeq = 0;
function statusRow(pid, feature = '', carried = false) {
  const i = ++rowSeq;
  return `<div class="srow" data-i="${i}" data-vtype="${featureType(pid, feature).type}"${carried ? ' data-carried="1"' : ''}>
    <label><span>status <span class="req">*</span></span><input name="feature" list="dl-features" autocomplete="off" value="${esc(feature)}" placeholder="e.g. molt"></label>
    <label class="vcell">${valueCell(pid, feature, '', i)}</label>
    <button type="button" class="srow-x" aria-label="Remove this line">×</button>
    <datalist id="dl-v${i}"></datalist>
  </div>`;
}
function statusRowsFields(pid, carry) {
  const p = project(pid);
  const feats = carry.features && carry.features.length ? carry.features : [''];
  return `
    <div class="chips" id="quick">${p.features.map(f => `<button type="button" class="chip" data-f="${esc(f)}">${esc(f)}</button>`).join('')}</div>
    <div id="srows">${feats.map(ft => statusRow(pid, ft, !!ft)).join('')}</div>
    <button type="button" class="btn sm" id="addRow">+ another status</button>
    <button type="button" class="btn sm" id="finishCheck" hidden>✓ finish check: all others = no</button>
    <div class="row2">
      <label>date<input type="date" name="date" required value="${esc(carry.date || todayStr())}"></label>
      <label>time<input type="time" name="time" value="${esc(carry.time == null ? nowTime() : carry.time)}"></label>
    </div>
    <label>note<textarea name="note" rows="2"></textarea></label>
    <p class="hint" id="deathHint"></p>
    ${datalist('dl-features', p.features)}`;
}
function wireStatusRows(pid, f) {
  const rows = () => [...f.querySelectorAll('.srow')];
  const update = () => {
    rows().forEach(r => {
      const ft = r.querySelector('[name=feature]').value;
      const dl = r.querySelector('datalist');
      if (dl) dl.innerHTML = valuesFor(pid, ft).map(v => `<option value="${esc(v)}">`).join('');
    });
    f.querySelector('#deathHint').textContent = rows().some(r => isDeathFeature(r.querySelector('[name=feature]').value))
      ? '“death” marks the ID as dead on this date (shared by all its projects).' : '';
  };
  const use = r => {   // a carried line counts once you touch it – touching it is an input, too
    if (r.dataset.carried !== '1') return;
    delete r.dataset.carried;
    if (f.oninput) f.oninput({ target: r });
  };
  /** wire the value field (it is rebuilt when the status – and so the data type – changes) */
  const wireValue = r => {
    const v = r.querySelector('[name=value]');
    v.addEventListener('input', () => {
      use(r);
      const w = r.querySelector('.vwarn');
      if (w) w.textContent = valueWarning(pid, r.querySelector('[name=feature]').value, v.value);
    });
    if (v.tagName === 'SELECT') v.addEventListener('change', () => {
      use(r);
      if (v.value === '__other') {   // category not in the list yet: type it
        r.querySelector('.vcell').innerHTML = '<span>value</span><input name="value" autocomplete="off" placeholder="new category">';
        wireValue(r); r.querySelector('[name=value]').focus();
      }
    });
  };
  const retype = r => {
    const ft = r.querySelector('[name=feature]').value, type = featureType(pid, ft).type;
    if (r.dataset.vtype === type) return;
    const old = r.querySelector('[name=value]').value;
    r.dataset.vtype = type;
    r.querySelector('.vcell').innerHTML = valueCell(pid, ft, old === '__other' ? '' : old, r.dataset.i);
    wireValue(r);
  };
  const wireRow = r => {
    r.querySelector('[name=feature]').addEventListener('input', () => { use(r); retype(r); update(); });
    r.querySelector('[name=feature]').addEventListener('focus', () => use(r));
    wireValue(r);
    r.querySelector('.srow-x').onclick = () => {
      if (rows().length > 1) r.remove(); else { r.querySelectorAll('input, select').forEach(i => { i.value = ''; }); retype(r); }
      f.oninput && f.oninput({ target: r });
      update();
    };
  };
  const addRow = (feature = '') => {
    f.querySelector('#srows').insertAdjacentHTML('beforeend', statusRow(pid, feature));
    const r = rows().pop(); wireRow(r); update(); return r;
  };
  rows().forEach(wireRow);
  f.querySelector('#addRow').onclick = () => addRow().querySelector('[name=feature]').focus();
  // quick buttons: fill the first empty line, or add a new line
  f.querySelectorAll('#quick [data-f]').forEach(b => b.onclick = () => {
    let r = rows().find(x => !x.querySelector('[name=feature]').value.trim());
    if (!r) r = addRow();
    r.querySelector('[name=feature]').value = b.dataset.f;
    delete r.dataset.carried;
    retype(r); update();
    r.querySelector('[name=value]').focus();
  });
  update();
}

/** Entries of one ID on one day ("✓ today: weight 23.4 · molt yes") – so you see what is already there */
const entriesOn = (pid, aid, day) => db.events.filter(e => e.projectId === pid && e.animalId === aid && e.kind !== 'trait' && e.date === day)
  .sort((a, b) => ((a.time || '') + a.createdAt).localeCompare((b.time || '') + b.createdAt));
function savedOn(pid, aid, day) {
  const evs = entriesOn(pid, aid, day);
  if (!evs.length) return '';
  return `<p class="saved-round">✓ ${day === todayStr() ? 'today' : 'on ' + esc(day)}: ${evs.map(e => `<b>${esc(e.feature)}</b>${e.value ? ' <b>' + esc(e.value) + '</b>' : ''}`).join(' · ')}</p>`;
}
/** Map id → number of entries on that day (only IDs that have some) */
const idsWithEntriesOn = (pid, ids, day) => new Map(ids.map(id => [id, entriesOn(pid, id, day).length]).filter(([, n]) => n));

/* ----- Strip of IDs in the edit dialogs -----
   When you add a status or edit the details of ONE ID, a strip at the top shows all IDs
   of the view you came from (opened group, filters, search – same order as the list).
   Tap an ID, use ‹ ›, or swipe left/right outside the input fields to go to the next ID.
   Whatever you typed is saved automatically before switching. */
let afterNav = null;     // dialog to open again once the next ID's page is shown
let pageSlide = null;    // 'next' | 'prev' – the ID page slides in from that side
let idPageKeys = null;   // arrow keys on the ID page (computer)
document.addEventListener('keydown', e => { if (idPageKeys && currentPage() === 'animal') idPageKeys(e); });
let stripNav = null;     // { dir: 1 | -1, scroll } while switching – for the animation and to keep the strip's position

/** The IDs of the current view, as a fixed list for one round of editing. */
function stripIds(pid, aid) {
  const ids = (ui.pid === pid ? visibleMembers(pid) : visibleMembers(pid, { ignoreFilters: true })).map(x => x.a.id);
  return ids.includes(aid) ? ids : [aid, ...ids];
}
function stripHtml(seq, cur) {
  return `
    <button type="button" class="strip-arrow" data-step="-1" aria-label="Previous ID">‹</button>
    <div class="strip-scroll">${seq.map(id => {
      const a = animal(id);
      const n = seq.done ? seq.done.get(id) : 0;   // number of entries on the chosen day
      return a ? `<button type="button" class="strip-id ${id === cur ? 'cur' : ''} ${statusOf(a)}" data-go="${id}">${esc(a.code)}${n ? `<i class="tick" aria-label="${n} entries on this day">${n}</i>` : ''}</button>` : '';
    }).join('')}</div>
    <button type="button" class="strip-arrow" data-step="1" aria-label="Next ID">›</button>`;
}
/**
 * Shows the strip above the window and wires it. leave() is called before switching:
 * it saves if needed and returns false to stay (e.g. something required is missing).
 * open(nextId) opens the dialog again for the next ID.
 */
function wireStrip(f, pid, seq, cur, leave, open) {
  const box = stripBox(), dlg = $('#dlg');
  box.innerHTML = stripHtml(seq, cur);
  const sc = box.querySelector('.strip-scroll');
  const goTo = (id, dir, byKey = false) => {
    if (!id || id === cur) return;
    if (leave() === false) return;
    stripNav = { dir: dir || (seq.indexOf(id) > seq.indexOf(cur) ? 1 : -1), scroll: sc.scrollLeft, byKey };
    // keep a picture of the current window in place – the next one slides over it
    removeGhost();
    const r = f.getBoundingClientRect(), ghost = f.cloneNode(true);
    ghost.id = 'dlgGhost'; ghost.removeAttribute('class'); ghost.inert = true;
    Object.assign(ghost.style, { position: 'fixed', left: r.left + 'px', top: r.top + 'px', width: r.width + 'px', height: r.height + 'px', margin: 0 });
    dlg.appendChild(ghost);
    afterNav = () => open(id);
    location.replace(`#/p/${pid}/a/${id}`);   // replace: the back button does not walk through every ID
  };
  const step = (d, byKey) => { const i = seq.indexOf(cur) + d; if (i >= 0 && i < seq.length) goTo(seq[i], d, byKey); };
  box.querySelectorAll('[data-go]').forEach(b => b.onclick = () => goTo(b.dataset.go));
  box.querySelectorAll('[data-step]').forEach(b => {
    const d = +b.dataset.step, i = seq.indexOf(cur) + d;
    b.disabled = i < 0 || i >= seq.length;
    b.onclick = () => step(d);
  });

  // keep the strip where it was and glide to the current ID (instead of jumping back to the start)
  const curBtn = box.querySelector('.strip-id.cur');
  const target = curBtn ? curBtn.offsetLeft - (sc.clientWidth - curBtn.offsetWidth) / 2 : 0;
  if (stripNav) {
    sc.scrollLeft = stripNav.scroll;
    requestAnimationFrame(() => sc.scrollTo({ left: target, behavior: 'smooth' }));
    void f.offsetWidth;   // restart the animation
    f.classList.add(stripNav.dir > 0 ? 'slide-next' : 'slide-prev');
    const ghost = $('#dlgGhost');
    if (ghost) ghost.classList.add('ghost-under');
    const done = () => { removeGhost(); f.classList.remove('slide-next', 'slide-prev'); dlg.scrollLeft = 0; };
    f.addEventListener('animationend', done, { once: true });
    setTimeout(done, 600);   // in case the animation does not run
    // switched with the keyboard: cursor straight into the first value field → type, Alt+→, type …
    if (stripNav.byKey) {
      const first = f.querySelector('.srow [name=value]') || f.querySelector('input:not([type=hidden]):not([type=checkbox])');
      if (first) first.focus();
    }
    stripNav = null;
  } else sc.scrollLeft = target;

  // swipe left / right anywhere on the window or the free space (not on the strip itself, which scrolls)
  let x0 = null, y0 = 0;
  dlg.ontouchstart = e => {
    x0 = e.target.closest('.strip-scroll, select') ? null : e.touches[0].clientX;
    y0 = e.touches[0].clientY;
  };
  dlg.ontouchend = e => {
    if (x0 === null) return;
    const dx = e.changedTouches[0].clientX - x0, dy = e.changedTouches[0].clientY - y0;
    x0 = null;
    if (Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy) * 1.5) step(dx < 0 ? 1 : -1);
  };

  // keyboard (computer): ← / → when you are not typing in a field, Alt + ← / → always
  dlg.onkeydown = e => {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    const typing = e.target.closest && e.target.closest('input, textarea, select');
    if (typing && !e.altKey) return;   // in a field the arrows move the cursor
    e.preventDefault();
    step(e.key === 'ArrowRight' ? 1 : -1, true);
  };
}

/** carry = status type, date and time taken over from the previous ID; seq = strip of IDs */
function addStatusDialog(pid, aids, carry = {}, seq = null) {
  const single = aids.length === 1;
  if (single && !seq) seq = stripIds(pid, aids[0]);
  const day = carry.date || todayStr();
  if (single) seq.done = idsWithEntriesOn(pid, seq, day);   // number badge in the strip
  const label = single ? codeOf(aids[0]) : `${aids.length} IDs`;
  const read = (fd, f) => {
    const fs = fd.getAll('feature').map(x => x.trim()), vs = fd.getAll('value').map(x => x.trim());
    const carried = f ? [...f.querySelectorAll('.srow')].map(r => r.dataset.carried === '1') : [];
    return {
      // a line taken over from the previous ID only counts once you touch it (type a value, choose, or tap its status)
      lines: fs.map((feature, i) => { const value = vs[i] === '__other' ? '' : normalizeValue(pid, feature, vs[i]); return { feature, value, skip: !!carried[i] }; }),
      onlyCarried: carried.length > 0 && carried.every(c => c),
      features: fs.filter(Boolean),
      date: fd.get('date'), time: fd.get('time'), note: fd.get('note').trim(),
    };
  };
  /** returns an error text, or '' if the entry can be saved */
  const problem = d => {
    if (d.lines.some(l => !l.feature && l.value)) return 'A value has no status – please add the status';
    if (d.onlyCarried) return 'Type a value – or tap a faded status to save it without value';
    if (!d.lines.some(l => l.feature && !l.skip)) return 'Please enter a status';
    if (!d.date) return 'Please enter a date';
    return '';
  };
  const store = d => {
    const lines = d.lines.filter(l => l.feature && !l.skip);
    aids.forEach(aid => lines.forEach(l => {
      if (isDeathFeature(l.feature)) animal(aid).deathOn = d.date;
      db.events.push({ id: uid(), projectId: pid, animalId: aid, createdAt: new Date().toISOString(),
        feature: l.feature, value: l.value, date: d.date, time: d.time, note: d.note });
    }));
    lines.forEach(l => addFeature(project(pid), l.feature));
    touch(pid); save();
    return lines.length;
  };
  const saved = n => toast(n > 1 ? `${n} entries saved for ${label}` : `Saved for ${label}`);

  /* "finish check": you entered only the animals where something happened (e.g. molt: yes) –
     this sets all other living IDs of the view to "no" for the same day, so the data shows
     "checked, nothing happened" instead of a gap. Only for yes / no status types. */
  const wireFinishCheck = f => {
    const btn = f.querySelector('#finishCheck');
    const hasYesNo = project(pid).features.some(ft => featureType(pid, ft).type === 'yesno');
    if (!hasYesNo) return;
    btn.hidden = false;
    btn.onclick = () => {
      const d = read(new FormData(f), f);
      const feats = uniq(d.features.filter(ft => featureType(pid, ft).type === 'yesno'));
      if (!feats.length) return toast('Add a yes / no status (e.g. molt) first – then finish the check');
      if (dirty && d.lines.some(l => l.feature && !l.skip)) {   // save this ID first
        const err = problem(d);
        if (err) return toast(err);
        saved(store(d)); dirty = false;
      }
      const day = d.date;
      const alive = id => { const a = animal(id); return a && !(a.deathOn && a.deathOn <= day); };
      const plan = feats.map(ft => ({ ft, ids: seq.filter(id => alive(id) &&
        !db.events.some(e => e.projectId === pid && e.animalId === id && e.kind !== 'trait' && same(e.feature, ft) && e.date === day)) }));
      const total = plan.reduce((n, x) => n + x.ids.length, 0);
      if (!total) { closeModal(); render(); return toast('Check complete – every living ID already has an entry'); }
      modal({
        title: 'finish check?', okText: 'Mark as no',
        body: `<p style="margin:0">All other living IDs of this view get “no” on <b>${esc(day)}</b>:</p>
          <dl class="facts">${plan.map(x => `<dt>${esc(x.ft)}</dt><dd>${x.ids.length} IDs → no</dd>`).join('')}</dl>
          <p class="hint">IDs that already have an entry for this day are left as they are. Dead IDs are skipped.</p>`,
        onOk: () => {
          const now = new Date().toISOString();
          plan.forEach(x => x.ids.forEach(id => db.events.push({ id: uid(), projectId: pid, animalId: id, createdAt: now,
            feature: x.ft, value: 'no', date: day, time: d.time, note: 'finish check' })));
          touch(pid); save(); render();
          toast(`Check finished – ${total} × no`);
        },
      });
    };
  };
  let dirty = false;   // did you type / choose something for THIS ID?
  modal({
    title: `add status · ${label}`, okText: 'Save',
    body: (single ? savedOn(pid, aids[0], day) : '') + statusRowsFields(pid, carry),
    onOpen: f => {
      wireStatusRows(pid, f);
      f.oninput = () => { dirty = true; };
      f.querySelectorAll('#quick [data-f]').forEach(b => b.addEventListener('click', () => { dirty = true; }));
      if (single && seq.length > 1) wireFinishCheck(f);
      if (single && seq.length > 1) wireStrip(f, pid, seq, aids[0],
        () => {
          const d = read(new FormData(f), f);
          if (dirty && d.lines.some(l => l.feature && !l.skip)) {
            const err = problem(d);
            if (err) { toast(`${err} – not saved`); return false; }
            saved(store(d));
          }
          carry = { features: d.features, date: d.date, time: d.time };
        },
        next => addStatusDialog(pid, [next], carry, seq));
    },
    onOk: fd => {
      const d = read(fd, $('#dlgForm'));
      if (!dirty && d.onlyCarried) {   // end of a round, nothing new typed: everything is saved already
        render();
        const n = idsWithEntriesOn(pid, seq || [], d.date).size;
        if (n) toast(`Done – ${n} ID${n === 1 ? ' has' : 's have'} entries on this day`);
        return true;
      }
      const err = problem(d);
      if (err) { toast(err); return false; }
      const n = store(d);
      ui.selecting = false; ui.selected.clear(); render();
      saved(n);
    },
  });
}

function editEventDialog(pid, evId) {
  const e = db.events.find(x => x.id === evId);
  if (!e) return;
  modal({
    title: 'edit entry', okText: 'Save',
    body: statusFields(pid, e) + `<button type="button" class="btn ghost" id="delEv" style="color:var(--dead)">Delete this entry</button>`,
    onOpen: f => {
      wireStatusFields(pid, f);
      f.querySelector('#delEv').onclick = () => {
        db.events = db.events.filter(x => x.id !== evId);
        if (isDeathFeature(e.feature)) {   // was it the death entry? → alive again, unless another death entry exists
          const a = animal(e.animalId);
          const other = db.events.filter(x => x.animalId === a.id && isDeathFeature(x.feature)).sort(byNewest)[0];
          a.deathOn = other ? other.date : '';
        }
        save(); closeModal(); render(); toast('Entry deleted');
      };
    },
    onOk: fd => {
      ['feature', 'value', 'note'].forEach(k => e[k] = fd.get(k).trim());
      e.value = normalizeValue(pid, e.feature, e.value);
      e.date = fd.get('date'); e.time = fd.get('time');
      if (isDeathFeature(e.feature)) animal(e.animalId).deathOn = e.date;
      if (e.kind !== 'trait') addFeature(project(pid), e.feature);
      touch(pid); save(); render();
    },
  });
}

/* ----- Filters -----
   project.filter = { status:[], group:[], origin:[], mother:[], traits:{name:[values]}, has:[], missing:[] }
   Inside one row: ANY of the chosen values (OR). Between rows: ALL must match (AND).
   "" stands for "not set". */
const emptyFilter = () => ({ status: [], kind: [], group: [], origin: [], mother: [], traits: {}, has: [], missing: [] });

/** Makes sure a project has the new filter format (converts filters of older versions). */
function ensureFilter(p) {
  if (p.filter) return;
  const f = emptyFilter();
  (p.filters || []).forEach(o => {
    if (o.type === 'status') f.status.push(o.value);
    if (o.type === 'group') f.group.push(o.value);
    if (o.type === 'origin') f.origin.push(o.value);
    if (o.type === 'mother') f.mother.push(o.value);
    if (o.type === 'trait') (f.traits[o.feature] = f.traits[o.feature] || []).push(o.value);
    if (o.type === 'has') f.has.push(o.feature);
    if (o.type === 'hasnot') f.missing.push(o.feature);
  });
  p.filter = f;
  delete p.filters;
}

const inList = (list, v) => !list || !list.length || list.some(x => same(x, v));
const hasStatus = (ev, f) => ev.some(e => e.kind !== 'trait' && same(e.feature, f));
function matchFilter({ a, m, ev }, f) {
  return inList(f.status, statusOf(a)) && inList(f.kind, kindOf(a)) && inList(f.group, m.group || '') && inList(f.origin, a.origin || '')
    && inList(f.mother, codeOf(a.motherId))
    && Object.entries(f.traits).every(([t, vals]) => inList(vals, traitsOf(m)[t] || ''))
    && f.has.every(h => hasStatus(ev, h)) && f.missing.every(h => !hasStatus(ev, h));
}

/** Active filters as removable chips: [{ label, clear() }] */
function filterChips(p) {
  const f = p.filter, out = [];
  const show = v => v === '' ? 'not set' : v;
  const add = (label, list, clear) => { if (list.length) out.push({ label: `${label}: ${list.map(show).join(', ')}`, clear }); };
  if (f.status.length) out.push({ label: f.status.join(' / '), clear: () => f.status = [] });
  if (f.kind && f.kind.length) out.push({ label: f.kind.map(k => k === 'unit' ? 'units' : 'individuals').join(' / '), clear: () => f.kind = [] });
  add('group', f.group, () => f.group = []);
  Object.entries(f.traits).forEach(([t, vals]) => add(t, vals, () => delete f.traits[t]));
  add('origin', f.origin, () => f.origin = []);
  add('mother', f.mother, () => f.mother = []);
  f.has.forEach(h => out.push({ label: `has ${h}`, clear: () => f.has = f.has.filter(x => x !== h) }));
  f.missing.forEach(h => out.push({ label: `no ${h}`, clear: () => f.missing = f.missing.filter(x => x !== h) }));
  return out;
}

function filterDialog(pid) {
  const p = project(pid);
  ensureFilter(p);
  const draft = JSON.parse(JSON.stringify(p.filter));
  const idx = eventIndex(pid);
  const all = membersOf(pid).map(m => ({ m, a: animal(m.animalId), ev: idx[m.animalId] || [] })).filter(x => x.a);
  const scope = visibleMembers(pid, { skipFilter: true });   // what the count refers to: opened group + search
  const inGroup = ui.pid === pid && ui.openGroup !== null;

  // one section per thing you can filter by; options = values that actually occur
  const valuesOf = fn => {
    const vals = sortNat(uniq(all.map(fn)));
    const empty = all.some(x => !String(fn(x) || '').trim());
    return [...vals.map(v => [v, v]), ...(vals.length && empty ? [['', '— not set']] : [])];
  };
  const feats = sortNat(uniq(all.flatMap(x => x.ev.filter(e => e.kind !== 'trait').map(e => e.feature)))).filter(f => !isDeathFeature(f));
  const sections = [
    { title: 'alive / dead', path: ['status'], opts: [['alive', 'alive'], ['dead', 'dead']] },
    ...(all.some(x => isUnit(x.a)) ? [{ title: 'individual / unit', path: ['kind'], opts: [['individual', 'individuals'], ['unit', 'units (cocoon, nest …)']] }] : []),
    { title: 'group', path: ['group'], opts: valuesOf(x => x.m.group) },
    ...projTraits(pid).map(t => ({ title: t, path: ['traits', t], opts: valuesOf(x => traitsOf(x.m)[t]) })),
    { title: 'origin', path: ['origin'], opts: valuesOf(x => x.a.origin) },
    { title: 'mother', path: ['mother'], opts: valuesOf(x => codeOf(x.a.motherId)) },
    { title: 'has status', path: ['has'], opts: feats.map(f => [f, f]) },
    { title: 'missing status', path: ['missing'], opts: feats.map(f => [f, 'no ' + f]) },
  ].filter(s => s.opts.length && s.opts.length <= 60);

  const listOf = path => path[0] === 'traits' ? (draft.traits[path[1]] = draft.traits[path[1]] || []) : (draft[path[0]] = draft[path[0]] || []);
  const isOn = (s, v) => listOf(s.path).some(x => same(x, v));

  modal({
    title: 'filter', okText: 'Show',
    body: `
      <p class="hint" style="margin:0">Tap to choose. Several in one row = any of them · different rows = all must match.${inGroup ? `<br>Counting inside <b>${esc(groupTitle(p.groupBy, ui.openGroup))}</b> (${scope.length} IDs).` : ''}</p>
      ${sections.map((s, si) => `<div class="fsec"><div class="fsec-t">${esc(s.title)}</div><div class="chips">${s.opts.map(([v, l], oi) =>
        `<button type="button" class="chip toggle" data-s="${si}" data-o="${oi}" aria-pressed="${isOn(s, v)}">${esc(l)}</button>`).join('')}</div></div>`).join('')}
      <button type="button" class="btn ghost" id="clearF">Clear all filters</button>`,
    onOpen: f => {
      const ok = f.querySelector('button[type=submit]');
      const update = () => {
        f.querySelectorAll('.chip.toggle').forEach(b => { const s = sections[b.dataset.s]; b.setAttribute('aria-pressed', isOn(s, s.opts[b.dataset.o][0])); });
        const n = scope.filter(x => matchFilter(x, draft)).length;
        ok.textContent = `Show ${n} ID${n === 1 ? '' : 's'}`;
      };
      f.querySelectorAll('.chip.toggle').forEach(b => b.onclick = () => {
        const s = sections[b.dataset.s], v = s.opts[b.dataset.o][0], list = listOf(s.path);
        const i = list.findIndex(x => same(x, v));
        i >= 0 ? list.splice(i, 1) : list.push(v);
        update();
      });
      f.querySelector('#clearF').onclick = () => { Object.assign(draft, emptyFilter()); update(); };
      update();
    },
    onOk: () => {
      Object.keys(draft.traits).forEach(t => { if (!draft.traits[t].length) delete draft.traits[t]; });
      p.filter = draft; save(); renderList(pid);
    },
  });
}

/* ----- Settings ----- */
function settingsDialog() {
  modal({
    title: 'settings & backup', okText: 'Save',
    body: `
      <label>CSV separator
        <select name="sep">
          <option value="," ${settings.sep === ',' ? 'selected' : ''}>Comma ( , ) – R, Python, Google Sheets</option>
          <option value=";" ${settings.sep === ';' ? 'selected' : ''}>Semicolon ( ; ) – German Excel</option>
        </select></label>
      <fieldset><legend>Backup</legend>
        <p class="muted" style="margin:0">All data is stored only in this browser on this device. Make regular backups – e.g. share them to your Google Drive.
        <br>Last backup: <b>${settings.lastBackup ? settings.lastBackup.slice(0, 10) : 'never'}</b></p>
        <button type="button" class="btn primary" id="bk">Back up everything</button>
        <label class="btn" style="color:var(--ink)">Restore from backup…<input type="file" id="rs" accept=".json,.txt,application/json,text/plain" hidden></label>
      </fieldset>
      <p class="hint">${db.projects.length} projects · ${db.animals.length} IDs · ${db.events.length} entries · app version ${APP_VERSION}</p>`,
    onOpen: f => {
      f.querySelector('#bk').onclick = backupNow;
      f.querySelector('#rs').onchange = e => restoreFrom(e.target.files[0]);
    },
    onOk: fd => { settings.sep = fd.get('sep'); saveSettings(); toast('Saved'); },
  });
}

// ---------------------------------------------------------------------
// 5. EXPORT
// ---------------------------------------------------------------------
function toCsv(rows) {
  const sep = settings.sep;
  const cell = v => {
    v = v == null ? '' : String(v);
    return (v.includes(sep) || /["\r\n]/.test(v)) ? '"' + v.replace(/"/g, '""') + '"' : v;
  };
  return '﻿' + rows.map(r => r.map(cell).join(sep)).join('\r\n');  // ﻿ lets Excel read umlauts
}
const colName = f => String(f).trim().toLowerCase().replace(/[^a-z0-9äöüß]+/g, '_').replace(/^_+|_+$/g, '') || 'status';
const dateCol = n => { const c = colName(n); return /date|_on$/.test(c) ? c : c + '_date'; };
const slug = s => String(s).trim().replace(/[^\wäöüÄÖÜß-]+/g, '_').replace(/^_+|_+$/g, '') || 'project';

/**
 * Two CSV files per project:
 *   …_ids.csv     one row per ID (wide): base data + for every status: last value, last date, count
 *   …_entries.csv one row per status entry (long / "tidy") – best for R / statistics
 */
function buildCsvFiles(pid, onlyVisible) {
  const p = project(pid);
  const all = visibleMembers(pid, { ignoreFilters: !onlyVisible });
  const rows = all.filter(x => !isUnit(x.a)), units = all.filter(x => isUnit(x.a));

  /** one row per ID (wide): base data + for every status: last value, last date, count */
  const wideTable = (rows, idCol, extraHead = [], extra = () => []) => {
    // death already has its own column (death_date), so it gets no extra columns here
    // properties get their own columns (current value), so their history entries get no extra columns here
    const feats = sortNat(uniq(rows.flatMap(r => r.ev.filter(e => e.kind !== 'trait').map(e => e.feature)))).filter(f => !isDeathFeature(f));
    const par = rows.some(r => r.a.motherId || r.a.fatherId);   // mother/father columns only if used
    const head = [idCol, 'group', 'status', ...projTraits(pid).map(colName), ...shownDates(pid).map(k => dateCol(dateLabel(k))), dateCol(dateLabel('deathOn')), 'origin', ...(par ? ['mother', 'father'] : []), ...extraHead, 'n_entries'];
    feats.forEach(f => { const c = colName(f); head.push(`${c}_last_value`, `${c}_last_date`, `${c}_n`); });
    return [head, ...rows.map(x => {
      const { a, m, ev } = x;
      const r = [a.code, m.group, statusOf(a), ...projTraits(pid).map(t => traitsOf(m)[t] || ''), ...shownDates(pid).map(k => getDateVal(a, m, k)), a.deathOn, a.origin, ...(par ? [codeOf(a.motherId), codeOf(a.fatherId)] : []), ...extra(x), ev.length];
      feats.forEach(f => {
        const fe = ev.filter(e => e.kind !== 'trait' && same(e.feature, f));
        r.push(fe[0] ? fe[0].value : '', fe[0] ? fe[0].date : '', fe.length);
      });
      return r;
    })];
  };
  /** one row per entry (long / "tidy") – best for R */
  const longTable = (rows, idCol) => {
    const long = [[idCol, 'group', 'date', 'time', 'status', 'value', 'note', 'type', 'entered_at']];
    rows.forEach(({ a, m, ev }) => ev.slice().reverse().forEach(e =>
      long.push([a.code, m.group, e.date, e.time, e.feature, e.value, e.note, e.kind === 'trait' ? 'property' : 'status', e.createdAt])));
    return long;
  };

  const fromUnit = rows.some(x => x.a.fromUnit);   // "from_unit" column only if used
  const base = `${slug(p.name)}_${todayStr()}`;
  const type = 'text/csv';
  const files = [
    new File([toCsv(wideTable(rows, 'id', fromUnit ? ['from_unit'] : [], x => fromUnit ? [codeOf(x.a.fromUnit)] : []))], `${base}_ids.csv`, { type }),
    new File([toCsv(longTable(rows, 'id'))], `${base}_entries.csv`, { type }),
  ];
  // units (cocoons, nests …) get their own two files – join them in R with ids$from_unit = units$unit
  if (units.length) files.push(
    new File([toCsv(wideTable(units, 'unit', ['hatched_on', 'n_hatched'], x => [hatchedOn(x.a.id), unitKids(x.a.id).length]))], `${base}_units.csv`, { type }),
    new File([toCsv(longTable(units, 'unit'))], `${base}_unit_entries.csv`, { type }));
  return files;
}

function download(file) {
  const url = URL.createObjectURL(file);
  const a = Object.assign(document.createElement('a'), { href: url, download: file.name });
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

/** Opens the phone's share sheet (Gmail, Drive, …). Falls back to download on computers. */
async function shareFiles(files, title) {
  let why = !navigator.share ? 'browser cannot share' : 'browser cannot share this file type';
  if (navigator.canShare && navigator.canShare({ files })) {
    try { await navigator.share({ files, title }); return true; }
    catch (e) { if (e.name === 'AbortError') return false; why = e.name; }
  }
  files.forEach(download);
  toast(`Downloaded (${why}) – find it in “Downloads”`);
  return true;
}

function exportDialog(pid) {
  const p = project(pid);
  const total = membersOf(pid).length, shown = visibleMembers(pid).length;
  const hasUnits = membersOf(pid).some(m => isUnit(animal(m.animalId)));
  modal({
    title: `export · ${p.name}`, okText: null,
    body: `
      <p class="muted" style="margin:0">Creates ${hasUnits ? 'four' : 'two'} CSV files:<br>
        <b>…_ids.csv</b> – one row per ID (base data + latest value of every status)<br>
        <b>…_entries.csv</b> – one row per status entry (best for R / statistics)
        ${hasUnits ? `<br><b>…_units.csv</b> and <b>…_unit_entries.csv</b> – the same for the units (cocoons, nests …). In R: join with <code>from_unit</code>.` : ''}</p>
      ${shown !== total ? `<label class="check-line"><input type="checkbox" name="only"> Only the ${shown} IDs matching search / filters (of ${total})</label>` : ''}
      <button type="button" class="btn primary" id="shareBtn">${I.share} Share (mail, Google Drive …)</button>
      <button type="button" class="btn" id="dlBtn">Download to this device</button>
      <p class="hint">Separator: “${esc(settings.sep)}” – change in Settings on the start screen.</p>`,
    onOpen: f => {
      const only = () => !!(f.only && f.only.checked);
      f.querySelector('#shareBtn').onclick = async () => { if (await shareFiles(buildCsvFiles(pid, only()), p.name)) closeModal(); };
      f.querySelector('#dlBtn').onclick = () => { buildCsvFiles(pid, only()).forEach(download); closeModal(); toast('Downloaded'); };
    },
  });
}

async function backupNow() {
  const data = JSON.stringify(db, null, 1), name = `moetervlog-backup_${todayStr()}`;
  // Sharing: always as .txt. Chrome on Android refuses .json files when sharing (NotAllowedError),
  // even though it first says it could share them. The content is the same JSON text;
  // "Restore from backup" accepts .txt and .json. Only if sharing is impossible → download as .json.
  const txt = new File([data], `${name}.txt`, { type: 'text/plain' });
  const json = new File([data], `${name}.json`, { type: 'application/json' });
  const file = (navigator.canShare && navigator.canShare({ files: [txt] })) ? txt : json;
  if (await shareFiles([file], 'Moetervlog backup')) {
    settings.lastBackup = new Date().toISOString(); settings.dirtySince = null; saveSettings();
    closeModal(); render();
  }
}

function restoreFrom(file) {
  if (!file) return;
  file.text().then(txt => {
    let d;
    try { d = JSON.parse(txt); } catch (e) { return toast('This is not a valid backup file'); }
    if (!d || !Array.isArray(d.projects) || !Array.isArray(d.animals)) return toast('This is not a Moetervlog backup');
    confirmBox('restore backup?',
      `This REPLACES everything on this device with the backup (${d.projects.length} projects, ${d.animals.length} IDs, ${(d.events || []).length} entries).`,
      'Replace', () => { db = Object.assign(emptyDb(), d); migrateData(); save(); settings.dirtySince = null; saveSettings(); go('#/'); render(); toast('Backup restored'); });
  });
}

/** statistics page – the charts themselves live in stats.js (only shows data, never changes it) */
function renderStatsPage(pid) {
  const p = project(pid);
  if (!p) return go('#/');
  setTop({ back: `#/p/${pid}`, title: `statistics · ${p.name}` });
  app().innerHTML = `<section class="wrap"><div id="statsRoot"></div></section>`;
  if (window.Stats) window.Stats.render(pid, $('#statsRoot'));
  else $('#statsRoot').innerHTML = '<p class="muted">Loading statistics…</p>';
}

// ---------------------------------------------------------------------
// 6. START
// ---------------------------------------------------------------------
function go(hash) { if (location.hash !== hash) location.hash = hash; else render(); }

let lastHash = null;
function render() {
  app().ontouchstart = null; app().ontouchend = null; idPageKeys = null;
  const h = location.hash || '#/';
  if (h !== lastHash) { window.scrollTo(0, 0); lastHash = h; }
  const [, p, pid, a, aid] = h.slice(1).split('/');   // "#/p/<pid>/a/<aid>"
  if (p === 'p' && pid && a === 'a' && aid) renderAnimal(pid, aid);
  else if (p === 'p' && pid && a === 'stats') renderStatsPage(pid);
  else if (p === 'p' && pid && a === 'g' && aid !== undefined) renderProject(pid, urlToKey(aid));
  else if (p === 'p' && pid) renderProject(pid);
  else renderProjects();
}

migrateData();   // one-time update of data from older versions (properties → per project)
// when a window closes, its message moves back to the page so it stays visible
$('#dlg').addEventListener('close', () => document.body.appendChild($('#toast')));

window.addEventListener('hashchange', () => {
  if (!afterNav) closeModal();   // switching IDs in the strip keeps the window open
  render();
  if (afterNav) { const f = afterNav; afterNav = null; f(); }   // next ID from the strip
});
render();

// The explaining Mawg lives in his own file. If it is missing, the app works without him.
(() => { const sc = document.createElement('script'); sc.src = 'mawg.js'; document.head.appendChild(sc); })();
// The statistics live in their own file too (stats.js). When it has loaded, it redraws the page once.
(() => { const sc = document.createElement('script'); sc.src = 'stats.js'; document.head.appendChild(sc); })();

// Ask the browser not to delete our data when space runs low
if (navigator.storage && navigator.storage.persist) navigator.storage.persist();
// Offline support + "install as app"
if ('serviceWorker' in navigator && location.protocol !== 'file:') navigator.serviceWorker.register('sw.js');
