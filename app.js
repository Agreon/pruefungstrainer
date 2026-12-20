'use strict';

// ---------------------------------------------------------------------------
// Lernfortschritt (localStorage) – Leitner-System mit 6 Fächern.
// Fach 0 = zuletzt falsch, Fach 5 = sitzt. Richtig beim ersten Versuch → ein
// Fach höher, falsch → zurück in Fach 0. Eine Frage ist "fällig", wenn seit
// ihrer letzten Abfrage mindestens INTERVALS[fach] Lernrunden vergangen sind.
// ---------------------------------------------------------------------------

const STORE_KEY = 'pruefungstrainer-v1';
const DISCLAIMER_KEY = 'pruefungstrainer-disclaimer-v1';
const INTERVALS = [0, 1, 2, 4, 8, 16];
const MAX_REPEATS = 2; // wie oft eine falsche Frage in derselben Runde nochmal kommt
const REINSERT_GAP = 3; // ... und zwar so viele Fragen später
const CONFIRMED_KEYS = ['foliengestuetzt', 'mit_vorlesungsfolien_abgeglichen'];

const MODES = {
  smart: { title: 'Lernrunde', text: 'Fehler und Neues zuerst, dann was fällig ist' },
  wrong: { title: 'Nur Fehler', text: 'Alles, was zuletzt falsch war' },
  all: { title: 'Alle Fragen', text: 'Komplett, in zufälliger Reihenfolge' },
};

const store = loadStore();
let catalogs = [];
let session = null;

const app = document.getElementById('app');
const barInfo = document.getElementById('bar-info');

function loadStore() {
  try {
    const s = JSON.parse(localStorage.getItem(STORE_KEY));
    if (s && s.q) return { round: 0, settings: {}, ...s };
  } catch {}
  return { round: 0, q: {}, settings: {} };
}
function saveStore() {
  localStorage.setItem(STORE_KEY, JSON.stringify(store));
}

const keyOf = (catalog, item) => `${catalog.id}::${item.id}`;
const progressOf = (key) => store.q[key];
const isDue = (p) => !p || store.round - p.lastRound >= INTERVALS[p.box];

function shuffle(arr) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

const esc = (s) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

function validItem(it) {
  return (
    it && it.id && it.question && Array.isArray(it.options) && it.options.length >= 2 &&
    Array.isArray(it.correctOptionIds) && it.correctOptionIds.length > 0 &&
    it.correctOptionIds.every((c) => it.options.some((o) => o.id === c))
  );
}

// ---------------------------------------------------------------------------
// Daten laden
// ---------------------------------------------------------------------------

async function fetchCatalogs() {
  const res = await fetch('./catalogs.json', { cache: 'no-store' });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const data = await res.json();
  return data.catalogs.map((c) => {
    const valid = c.items.filter(validItem);
    return { ...c, items: valid, invalid: c.items.length - valid.length };
  });
}

// Alle Fragen der gewählten Kataloge als {catalog, item, key}
function pool() {
  const sel = selectedCatalogIds();
  const out = [];
  for (const c of catalogs) {
    if (!sel.includes(c.id)) continue;
    for (const it of c.items) out.push({ catalog: c, item: it, key: keyOf(c, it) });
  }
  return out;
}

function selectedCatalogIds() {
  // Neue Kataloge sind automatisch ausgewählt, abgewählte bleiben aus
  const ids = catalogs.filter((c) => c.items.length).map((c) => c.id);
  return ids.filter((id) => !(store.settings.deselected || []).includes(id));
}

const isWrong = (p) => p && p.last === false;

function buildQueue(mode, count) {
  const all = pool();
  if (mode === 'all') return shuffle(all);
  if (mode === 'wrong') return shuffle(all.filter((e) => isWrong(progressOf(e.key))));

  // Lernrunde: falsch → neu → fällig (niedrige Fächer zuerst) → Rest
  const wrong = [], fresh = [], due = [], rest = [];
  for (const e of all) {
    const p = progressOf(e.key);
    if (isWrong(p)) wrong.push(e);
    else if (!p) fresh.push(e);
    else if (isDue(p)) due.push(e);
    else rest.push(e);
  }
  const byBox = (a, b) => progressOf(a.key).box - progressOf(b.key).box;
  const overdue = (e) => {
    const p = progressOf(e.key);
    return (store.round - p.lastRound) / INTERVALS[p.box];
  };
  const ordered = [
    ...shuffle(wrong),
    ...shuffle(fresh),
    ...shuffle(due).sort(byBox),
    ...shuffle(rest).sort((a, b) => overdue(b) - overdue(a)),
  ];
  return shuffle(ordered.slice(0, count));
}

// ---------------------------------------------------------------------------
// Startseite
// ---------------------------------------------------------------------------

function stats(entries) {
  const s = { total: entries.length, fresh: 0, wrong: 0, mid: 0, good: 0 };
  for (const e of entries) {
    const p = progressOf(e.key);
    if (!p) s.fresh++;
    else if (isWrong(p)) s.wrong++;
    else if (p.box >= 3) s.good++;
    else s.mid++;
  }
  return s;
}

function progressBar(s) {
  if (!s.total) return '<div class="progress"></div>';
  const pct = (n) => ((n / s.total) * 100).toFixed(2);
  return `<div class="progress" role="img" aria-label="${s.good} sicher, ${s.mid} in Arbeit, ${s.wrong} falsch, ${s.fresh} neu">
    <span class="seg-good" style="width:${pct(s.good)}%"></span>
    <span class="seg-mid" style="width:${pct(s.mid)}%"></span>
    <span class="seg-bad" style="width:${pct(s.wrong)}%"></span>
  </div>`;
}

async function renderHome() {
  const catalogsExpanded = app.querySelector('#catalog-picker')?.open;
  session = null;
  barInfo.textContent = '';
  try {
    catalogs = await fetchCatalogs();
  } catch (err) {
    app.innerHTML = `<div class="card">Fragen konnten nicht geladen werden (${esc(err.message)}). Bitte lade die Seite erneut.</div>`;
    return;
  }
  if (!catalogs.length) {
    app.innerHTML = `<div class="card">Keine Fragenkataloge gefunden. Lege JSON-Dateien unter <code>catalogs/…/pruefungen/</code> ab.</div>`;
    return;
  }

  const sel = selectedCatalogIds();
  const mode = store.settings.mode || 'smart';
  const count = store.settings.count || 15;
  const entries = pool();
  const s = stats(entries);

  const catalogHtml = catalogs
    .map((c) => {
      const cs = stats(c.items.map((it) => ({ key: keyOf(c, it) })));
      return `<label class="card catalog">
        <input type="checkbox" data-catalog="${esc(c.id)}" ${sel.includes(c.id) ? 'checked' : ''} ${c.items.length ? '' : 'disabled'}>
        <div>
          <div class="catalog-title">${esc(c.category)}</div>
          <div class="catalog-meta">${esc(c.module)} · ${c.items.length} Fragen${cs.good ? ` · ${cs.good} sicher` : ''}${cs.wrong ? ` · ${cs.wrong} falsch` : ''}</div>
        </div>
        ${progressBar(cs)}
        ${c.error ? `<div class="error">Datei fehlerhaft: ${esc(c.error)}</div>` : ''}
        ${c.invalid ? `<div class="error">${c.invalid} Frage(n) unvollständig und übersprungen</div>` : ''}
      </label>`;
    })
    .join('');

  const wrongCount = s.wrong;
  const modeHtml = Object.entries(MODES)
    .map(([k, m]) => {
      const disabled = k === 'wrong' && !wrongCount;
      const extra = k === 'wrong' && wrongCount ? ` (${wrongCount})` : '';
      return `<button type="button" class="mode" data-mode="${k}" aria-pressed="${k === mode}" ${disabled ? 'disabled' : ''}>
        <strong>${m.title}${extra}</strong><span>${m.text}</span></button>`;
    })
    .join('');

  const effectiveMode = mode === 'wrong' && !wrongCount ? 'smart' : mode;
  const planned = effectiveMode === 'smart' ? Math.min(count, entries.length) : effectiveMode === 'wrong' ? wrongCount : entries.length;

  app.innerHTML = `
    <h1>Was lernen wir heute?</h1>
    <p class="muted">${s.total} Fragen ausgewählt · ${s.good} sicher · ${s.mid} in Arbeit · ${s.wrong} falsch · ${s.fresh} neu</p>
    ${progressBar(s)}
    <div class="legend">
      <span><i class="seg-good"></i>sicher</span><span><i class="seg-mid"></i>in Arbeit</span>
      <span><i class="seg-bad"></i>falsch</span><span><i style="background:var(--seg-new)"></i>neu</span>
    </div>

    <h2>Modus</h2>
    <div class="modes">${modeHtml}</div>

    <div class="row">
      <button type="button" class="btn primary" id="start" ${planned ? '' : 'disabled'}>Los geht's (${planned})</button>
      ${effectiveMode === 'smart' ? `<label class="small muted">Fragen pro Runde
        <select class="btn" id="count">${[10, 15, 20, 30, 50].map((n) => `<option ${n === count ? 'selected' : ''}>${n}</option>`).join('')}</select></label>` : ''}
      <span style="flex:1"></span>
      <button type="button" class="btn link" id="reset">Fortschritt zurücksetzen</button>
    </div>

    <details class="catalog-picker" id="catalog-picker"${catalogsExpanded ? ' open' : ''}>
      <summary>Fragenkataloge <span class="muted small">${sel.length} von ${catalogs.length} ausgewählt</span></summary>
      <div class="catalog-list">${catalogHtml}</div>
    </details>

    <details class="install-help">
      <summary>Als App auf dem Handy installieren</summary>
      <h2>iPhone · Safari</h2>
      <ol>
        <li>Öffne diese Seite in Safari und tippe auf <strong>Teilen</strong>.</li>
        <li>Tippe auf <strong>Zu Home-Bildschirm hinzufügen</strong>.</li>
        <li>Aktiviere <strong>Als Web-App öffnen</strong>, falls der Schalter angezeigt wird, und tippe auf <strong>Hinzufügen</strong>.</li>
      </ol>
      <h2>Android · Chrome</h2>
      <ol>
        <li>Öffne diese Seite in Chrome und tippe auf das <strong>Dreipunkt-Menü</strong>.</li>
        <li>Wähle die Option zum Installieren oder Hinzufügen zum Startbildschirm und bestätige mit <strong>Installieren</strong>.</li>
      </ol>
    </details>`;

  app.querySelectorAll('[data-catalog]').forEach((el) =>
    el.addEventListener('change', () => {
      const id = el.dataset.catalog;
      const set = new Set(store.settings.deselected || []);
      el.checked ? set.delete(id) : set.add(id);
      store.settings.deselected = [...set];
      store.settings.catalogs = true;
      saveStore();
      renderHome();
    }),
  );
  app.querySelectorAll('[data-mode]').forEach((el) =>
    el.addEventListener('click', () => {
      store.settings.mode = el.dataset.mode;
      saveStore();
      renderHome();
    }),
  );
  app.querySelector('#count')?.addEventListener('change', (e) => {
    store.settings.count = Number(e.target.value);
    saveStore();
    renderHome();
  });
  app.querySelector('#start').addEventListener('click', () => startSession(effectiveMode, count));
  app.querySelector('#reset').addEventListener('click', () => {
    const ids = selectedCatalogIds();
    if (!confirm('Lernfortschritt der ausgewählten Kataloge löschen?')) return;
    for (const k of Object.keys(store.q)) if (ids.some((id) => k.startsWith(id + '::'))) delete store.q[k];
    saveStore();
    renderHome();
  });
}

// ---------------------------------------------------------------------------
// Abfrage
// ---------------------------------------------------------------------------

function startSession(mode, count) {
  const queue = buildQueue(mode, count);
  if (!queue.length) return;
  store.round++;
  saveStore();
  session = {
    queue: queue.map((e) => ({ ...e, repeat: 0 })),
    index: 0,
    unique: queue.length,
    firstTry: {}, // key -> true/false
    current: null,
  };
  renderQuestion();
}

function renderQuestion() {
  const entry = session.queue[session.index];
  if (!entry) return renderSummary();
  const { item, catalog } = entry;
  const multi = item.format === 'multiple' || item.correctOptionIds.length > 1;
  // Einfachauswahl mischen; bei Aussagen-Fragen (multiple) Reihenfolge behalten,
  // weil Erklärungen sich oft auf "Aussage 2" usw. beziehen.
  const options = multi ? item.options.slice() : shuffle(item.options);
  session.current = { entry, multi, options, selected: new Set(), answered: false };

  const answered = Object.keys(session.firstTry).length;
  barInfo.textContent = `${Math.min(answered + 1, session.unique)} / ${session.unique}`;

  const tags = [`<span class="tag">${esc(item.topic || 'Allgemein')}</span>`];
  if (catalogs.length > 1) tags.unshift(`<span class="tag">${esc(catalog.category)}</span>`);
  if (entry.repeat) tags.push('<span class="tag again">Nochmal</span>');
  if (item.origin && item.origin.startsWith('tutorium')) tags.push('<span class="tag">Tutorium</span>');
  if (item.answerKeyStatus === 'lernnotizgestuetzt')
    tags.push('<span class="tag">Aus Lernnotizen</span>');
  else if (item.answerKeyStatus && !CONFIRMED_KEYS.includes(item.answerKeyStatus))
    tags.push(`<span class="tag warn" title="${esc(item.answerKeyStatus)}">Lösung unbestätigt</span>`);

  const label = (i) => (multi ? String(i + 1) : String.fromCharCode(65 + i));

  app.innerHTML = `
    <div class="qprogress"><span style="width:${(answered / session.unique) * 100}%"></span></div>
    <div class="card">
      <div class="qmeta">${tags.join('')}</div>
      <p class="question">${esc(item.question)}</p>
      <div class="hint">${multi ? 'Mehrere Antworten können richtig sein.' : 'Eine Antwort ist richtig.'}</div>
      <div class="options">
        ${options.map((o, i) => `<button type="button" class="option" data-opt="${esc(o.id)}"><span class="key">${label(i)}</span><span>${esc(o.text)}</span></button>`).join('')}
      </div>
      <div id="after"></div>
      <div class="row" style="margin-top:1rem">
        <button type="button" class="btn primary" id="action" ${multi ? 'disabled' : 'hidden'}>Prüfen</button>
        <span style="flex:1"></span>
        <button type="button" class="btn link" id="quit">Runde beenden</button>
      </div>
      <div class="kbd"><kbd>1</kbd>–<kbd>${options.length}</kbd> ${multi ? 'auswählen' : 'antworten'} · <kbd>Enter</kbd> ${multi ? 'prüfen / ' : ''}weiter</div>
    </div>`;

  app.querySelectorAll('[data-opt]').forEach((el) => el.addEventListener('click', () => choose(el.dataset.opt)));
  app.querySelector('#action').addEventListener('click', onAction);
  app.querySelector('#quit').addEventListener('click', () => (Object.keys(session.firstTry).length ? renderSummary() : renderHome()));
}

function choose(optId) {
  const cur = session.current;
  if (cur.answered) return;
  if (!cur.multi) {
    cur.selected = new Set([optId]);
    return check();
  }
  cur.selected.has(optId) ? cur.selected.delete(optId) : cur.selected.add(optId);
  app.querySelectorAll('[data-opt]').forEach((el) => el.classList.toggle('selected', cur.selected.has(el.dataset.opt)));
  app.querySelector('#action').disabled = cur.selected.size === 0;
}

function onAction() {
  const cur = session.current;
  if (!cur.answered) {
    if (cur.selected.size) check();
  } else {
    session.index++;
    renderQuestion();
  }
}

function errorReportUrl({ catalog, item }) {
  const subject = `Prüfungstrainer: Fehler bei Frage ${item.id}`;
  const body = [
    `Katalog: ${catalog.category} (${catalog.id})`,
    `Fragen-ID: ${item.id}`,
    `Frage: ${item.question}`,
    '',
    'Was ist dir aufgefallen?',
    '',
  ].join('\r\n');
  return `mailto:huth@duck.com?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
}

function check() {
  const cur = session.current;
  const { entry } = cur;
  const { item, key } = entry;
  const correct = new Set(item.correctOptionIds);
  const ok = correct.size === cur.selected.size && [...correct].every((c) => cur.selected.has(c));
  cur.answered = true;

  // Fortschritt
  const p = (store.q[key] ||= { box: 0, right: 0, wrong: 0, lastRound: store.round, last: null });
  const first = !(key in session.firstTry);
  if (first) session.firstTry[key] = ok;
  if (ok) {
    p.right++;
    if (first) p.box = Math.min(p.box + 1, INTERVALS.length - 1);
    else p.box = Math.max(p.box, 0);
  } else {
    p.wrong++;
    p.box = 0;
    if (entry.repeat < MAX_REPEATS) {
      const at = Math.min(session.index + 1 + REINSERT_GAP, session.queue.length);
      session.queue.splice(at, 0, { ...entry, repeat: entry.repeat + 1 });
    }
  }
  p.last = ok;
  p.lastRound = store.round;
  saveStore();

  // Darstellung
  app.querySelectorAll('[data-opt]').forEach((el) => {
    const id = el.dataset.opt;
    el.disabled = true;
    el.classList.remove('selected');
    if (correct.has(id) && cur.selected.has(id)) el.classList.add('correct');
    else if (correct.has(id)) el.classList.add(cur.multi ? 'missed' : 'correct');
    else if (cur.selected.has(id)) el.classList.add('wrong');
  });
  const sources = Array.isArray(item.source) ? item.source : item.source ? [item.source] : [];
  const willRepeat = !ok && entry.repeat < MAX_REPEATS;
  app.querySelector('#after').innerHTML = `
    <div class="feedback ${ok ? 'ok' : 'bad'}">
      <strong>${ok ? 'Richtig!' : 'Leider falsch.'}${willRepeat ? ' <span class="small muted">Kommt in dieser Runde nochmal.</span>' : ''}</strong>
      ${item.explanation ? `<div>${esc(item.explanation)}</div>` : ''}
      <details class="answer-details">
        <summary>${sources.length === 1 ? 'Quelle und Fehler melden' : sources.length ? 'Quellen und Fehler melden' : 'Fehler melden'}</summary>
        ${sources.length ? `<ul class="source-list">${sources.map((source) => `<li>${esc(source)}</li>`).join('')}</ul>` : ''}
        <a class="btn report-link" href="${esc(errorReportUrl(entry))}">Fehler melden</a>
      </details>
    </div>`;
  const btn = app.querySelector('#action');
  btn.hidden = false;
  btn.disabled = false;
  btn.textContent = session.index + 1 < session.queue.length ? 'Weiter' : 'Auswertung';
  btn.focus();
}

function renderSummary() {
  const keys = Object.keys(session.firstTry);
  const right = keys.filter((k) => session.firstTry[k]).length;
  const wrongEntries = session.queue.filter((e, i, arr) => session.firstTry[e.key] === false && arr.findIndex((x) => x.key === e.key) === i);
  barInfo.textContent = '';
  const pct = keys.length ? Math.round((right / keys.length) * 100) : 0;
  app.innerHTML = `
    <div class="card stack">
      <div class="muted">Auf Anhieb richtig</div>
      <div class="score">${right} / ${keys.length} <span class="muted small">(${pct} %)</span></div>
      ${wrongEntries.length ? `<div><strong>Daran solltest du nochmal ran:</strong>
        <ul class="wronglist">${wrongEntries.map((e) => `<li>${esc(e.item.question)}<div class="small muted">${esc(e.item.options.filter((o) => e.item.correctOptionIds.includes(o.id)).map((o) => o.text).join(' · '))}</div></li>`).join('')}</ul></div>` : '<div>Alles auf Anhieb richtig. Stark.</div>'}
    </div>
    <div class="row">
      <button type="button" class="btn primary" id="again">Nächste Runde</button>
      <button type="button" class="btn" id="home">Zur Übersicht</button>
    </div>`;
  session = null;
  app.querySelector('#again').addEventListener('click', () => startSession(store.settings.mode === 'all' ? 'all' : 'smart', store.settings.count || 15));
  app.querySelector('#home').addEventListener('click', renderHome);
}

// ---------------------------------------------------------------------------
// Tastatur & Start
// ---------------------------------------------------------------------------

document.addEventListener('keydown', (e) => {
  if (!session || !session.current || e.metaKey || e.ctrlKey || e.altKey) return;
  if (e.target.closest?.('a, summary')) return;
  const cur = session.current;
  const n = Number(e.key);
  if (n >= 1 && n <= cur.options.length && !cur.answered) {
    e.preventDefault();
    choose(cur.options[n - 1].id);
  } else if (e.key === 'Enter' && document.activeElement?.id !== 'action') {
    e.preventDefault();
    onAction();
  }
});

document.getElementById('home-link').addEventListener('click', () => {
  if (session && Object.keys(session.firstTry).length && !confirm('Runde abbrechen? Bisherige Antworten bleiben gespeichert.')) return;
  renderHome();
});

const disclaimer = document.getElementById('disclaimer');
let disclaimerSeen = false;
try {
  disclaimerSeen = localStorage.getItem(DISCLAIMER_KEY) === 'seen';
} catch {}
if (!disclaimerSeen) {
  disclaimer.addEventListener('close', () => {
    try {
      localStorage.setItem(DISCLAIMER_KEY, 'seen');
    } catch {}
  }, { once: true });
  disclaimer.showModal();
}

renderHome();
