'use strict';
const VERSION = '0.1.0';
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmt = n => Math.round(n * 100) / 100;
const dkey = (d = new Date()) => d.toLocaleDateString('sv-SE');
const shortDate = iso => new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
const longDate = iso => new Date(iso).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
const fmtDur = s => (s >= 3600 ? `${Math.floor(s / 3600)}h ${Math.floor((s % 3600) / 60)}m` : `${Math.floor(s / 60)}m ${String(s % 60).padStart(2, '0')}s`);
const setTxt = s => `${s.weight > 0 ? fmt(s.weight) + 'kg' : 'BW'}×${s.reps}`;
const TYPES = ['normal', 'warmup', 'drop', 'failure'], TL = { warmup: 'W', drop: 'D', failure: 'F' };
const HINT = { up: '⬆️', deload: '⚠️', swap: '🔄' };
const MEASURES = ['chest', 'waist', 'hips', 'arms', 'thighs', 'calves'];

let S, draft, PR, EX = {}, tab = 'log', undoFn = null, bodyDate = dkey(), pgEx = '', pgMode = 'e1rm', histShown = 30;
const newDraft = () => ({ name: "Today's workout", startedAt: null, items: [], note: '', routineId: null });
const newSet = () => ({ weight: 0, reps: 0, type: 'normal' });

// ── Persistence: debounced writes to IndexedDB, flushed when the app is hidden ──
let tS, tD;
const save = () => { clearTimeout(tS); tS = setTimeout(() => IDB.put('kv', 'state', S), 200); };
const saveDraft = () => { clearTimeout(tD); tD = setTimeout(() => IDB.put('kv', 'draft', draft), 200); };
addEventListener('visibilitychange', () => { if (document.hidden && S) { IDB.put('kv', 'state', S); IDB.put('kv', 'draft', draft); } });

const TABS = [
  ['log', 'Log', '<path d="M12 5v14M5 12h14"/>'],
  ['routines', 'Routines', '<path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01"/>'],
  ['history', 'History', '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>'],
  ['progress', 'Progress', '<path d="M3 3v18h18"/><path d="M7 15l4-4 3 3 5-6"/>'],
  ['body', 'Body', '<circle cx="12" cy="5" r="2.5"/><path d="M12 8v6M7 21l5-7 5 7M6 11h12"/>'],
  ['trophies', 'Trophies', '<path d="M8 21h8M12 17v4M7 4h10v5a5 5 0 0 1-10 0V4zM17 5h3v2a3 3 0 0 1-3 3M7 5H4v2a3 3 0 0 0 3 3"/>'],
];
$('#tabs').innerHTML = TABS.map(([k, l, p]) => `<button class="tab" data-act="tab" data-t="${k}"><svg viewBox="0 0 24 24">${p}</svg><span>${l}</span></button>`).join('');

// ── Boot ──
async function boot() {
  let st = null, dr = null;
  try { st = await IDB.get('kv', 'state'); dr = await IDB.get('kv', 'draft'); } catch (e) { console.error(e); }
  S = normalise(st || L.emptyState());
  draft = dr || newDraft();
  $('#dateChip').textContent = new Date().toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' });
  refresh(); switchTab('log');
  if (navigator.storage && navigator.storage.persist) navigator.storage.persist();
  if ('serviceWorker' in navigator && location.protocol.startsWith('http')) navigator.serviceWorker.register('sw.js').catch(() => {});
  setInterval(updateTimer, 1000);
}
function normalise(s) { const e = L.emptyState(); return { ...e, ...s, settings: { ...e.settings, ...(s.settings || {}) } }; }

function refresh() {
  PR = L.computePRs(S.sessions);
  EX = Object.fromEntries(S.exercises.map(e => [e.id, e]));
  const streak = L.streak(S.sessions), chip = $('#streakChip');
  chip.className = 'streak-chip ' + (streak ? 'active' : 'inactive'); chip.textContent = `🔥 ${streak} week streak`;
  const xp = L.xp(S.sessions, PR), li = L.level(xp), lv = L.LEVELS[li], nl = L.LEVELS[li + 1];
  $('#xpLevelLabel').textContent = `LEVEL ${li + 1} · ${lv.name.toUpperCase()}`; $('#xpLevelLabel').style.color = lv.color;
  $('#xpText').textContent = nl ? `${xp.toLocaleString()} / ${nl.min.toLocaleString()} XP` : `${xp.toLocaleString()} XP`;
  $('#xpFill').style.width = (nl ? Math.round(((xp - lv.min) / (nl.min - lv.min)) * 100) : 100) + '%';
  renderBanner();
}

function localV1() { try { const o = JSON.parse(localStorage.getItem('ironlog_v4') || 'null'); return o && Array.isArray(o.sessions) && o.sessions.length ? o : null; } catch (e) { return null; } }
function renderBanner() {
  let h = '';
  if (!S.sessions.length && localV1()) h = `<div class="banner"><span>Found your IronLog workouts on this phone.</span><button class="btn btn-accent" data-act="importLocal">Import</button></div>`;
  else if (S.sessions.length) {
    const lb = S.settings.lastBackup, days = lb ? Math.floor((Date.now() - lb) / 864e5) : null;
    if (days === null || days >= 7) h = `<div class="banner"><span>${days === null ? 'No backup yet.' : `Last backup ${days} days ago.`} Save a copy of your data.</span><button class="btn btn-accent" data-act="export">Back up</button></div>`;
  }
  $('#banner').innerHTML = h;
}

function switchTab(t) {
  tab = t;
  $$('.tab').forEach(b => b.classList.toggle('active', b.dataset.t === t));
  $$('.page').forEach(p => p.classList.toggle('active', p.id === 'page-' + t));
  render(); scrollTo(0, 0);
}
function render() { ({ log: renderLog, routines: renderRoutines, history: renderHistory, progress: renderProgress, body: renderBody, trophies: renderTrophies })[tab](); }

// ── Toasts and sheets ──
let toastT;
function toast(msg, label, fn) {
  const t = $('#toast'); clearTimeout(toastT); undoFn = fn || null;
  t.className = 'toast show' + (fn ? ' act' : '');
  t.innerHTML = esc(msg) + (fn ? `<button data-act="toastAct">${esc(label)}</button>` : '');
  toastT = setTimeout(() => t.classList.remove('show'), fn ? 8000 : 2500);
}
const openSheet = html => { $('#sheetBody').innerHTML = html; $('#sheet').classList.add('open'); };
const closeSheet = () => $('#sheet').classList.remove('open');

// ════════════ LOG ════════════
const ruleFor = id => {
  const r = S.routines.find(x => x.id === draft.routineId && x.items.some(i => i.exId === id)) || S.routines.find(x => x.items.some(i => i.exId === id));
  const it = r && r.items.find(i => i.exId === id);
  return it ? { repMax: it.repMax, inc: it.inc } : {};
};

function renderLog() {
  const hints = draft.items.length ? '' : hintsHtml();
  $('#page-log').innerHTML = `
    <input class="session-name-input" data-f="name" value="${esc(draft.name)}" placeholder="Session name"/>
    <div class="workout-timer" id="tmrBox"><div class="timer-left"><div class="timer-icon">⏱</div><div><div class="timer-display" id="tmr">0m 00s</div><div class="timer-label">Workout time</div></div></div></div>
    ${hints}
    <div class="templates-bar"><div class="templates-scroll">${S.routines.map(r => `<button class="template-chip" data-act="loadRoutine" data-id="${r.id}">📋 ${esc(r.name)}</button>`).join('')}</div></div>
    <div class="manual-section"><div class="card-title">Add exercise</div>
      <div class="autocomplete-wrap"><input class="input-field" id="exSearch" data-f="search" placeholder="Search or add an exercise" autocomplete="off"/><div class="autocomplete-list" id="acList" style="display:none"></div></div>
      <button class="chip" style="margin-top:10px" data-act="library">📚 Exercise library</button>
    </div>
    ${draft.items.map(itemHtml).join('') || '<div class="empty-state">No exercises yet<br/>Load a routine or search above</div>'}
    ${draft.items.length ? `<div class="post-note-section visible"><div class="card-title">Session note</div><textarea class="energy-note-input" data-f="dnote" rows="2" placeholder="How did it feel?">${esc(draft.note)}</textarea></div>
      <div class="save-row"><button class="btn btn-ghost" data-act="clearDraft">Clear</button><button class="btn btn-ghost" data-act="draftRoutine">📋 Routine</button><button class="btn btn-accent" style="flex:1" data-act="saveSession">Save session</button></div>` : ''}`;
  updateTimer();
}

function hintsHtml() {
  const ids = L.recentExIds(S.sessions, 3), items = [];
  ids.forEach(id => { if (!EX[id]) return; const a = L.advice(S.sessions, id, ruleFor(id)); if (a.status) items.push({ id, a }); });
  const act = items.filter(x => x.a.status !== 'ok');
  if (!items.length) return '';
  return `<div class="progression-hints"><div class="card-title">💡 Progression check</div>${act.map(x => `<div class="prog-hint" data-act="pickEx" data-id="${x.id}"><div class="prog-hint-icon">${HINT[x.a.status]}</div><div class="prog-hint-text"><div class="prog-hint-ex">${esc(EX[x.id].name)}</div><div class="prog-hint-detail">${esc(x.a.text)}</div></div><div class="prog-hint-action">Add →</div></div>`).join('')}
    <div class="prog-hint-detail">${items.length - act.length} other recent exercise${items.length - act.length === 1 ? '' : 's'} on track. Keep building reps.</div></div>`;
}

function itemHtml(it, i) {
  const ex = EX[it.exId]; if (!ex) return '';
  const last = L.lastTime(S.sessions, it.exId), flags = L.flagSets(PR.best[it.exId] ? PR.best[it.exId].score : null, it.sets);
  const adv = L.advice(S.sessions, it.exId, ruleFor(it.exId)), prev = draft.items[i - 1];
  return `<div class="exercise-card${it.ss ? ' ss' : ''}" data-i="${i}">
    ${it.ss && !(prev && prev.ss === it.ss) ? '<div class="ss-tag">SUPERSET</div>' : ''}
    <div class="ex-card-header"><span class="ex-name">${esc(ex.name)}</span><div class="ex-meta"><span class="ex-group">${esc(ex.group)}</span><span class="pr-badge" ${flags.some(Boolean) ? '' : 'style="display:none"'}>🏆 PR</span></div></div>
    <div class="prev-line">${last ? `Last time · ${shortDate(last.date)}: ${last.sets.map(setTxt).join(' · ')}` : 'First time doing this'}</div>
    ${adv.status && adv.status !== 'ok' ? `<div class="hint-line ${adv.status}">${HINT[adv.status]} ${esc(adv.text)}</div>` : ''}
    <div class="srow head"><span>Set</span><span>kg</span><span>reps</span><span>RPE</span><span></span><span></span></div>
    ${it.sets.map((st, si) => setRow(i, st, si, last, flags[si])).join('')}
    <div class="card-actions"><button class="chip on" data-act="addSet" data-i="${i}">+ Set</button>${last ? `<button class="chip" data-act="repeat" data-i="${i}">↺ Repeat last time</button>` : ''}<button class="chip" data-act="plates" data-i="${i}">🧮 Plates</button>${i ? `<button class="chip${it.ss ? ' on' : ''}" data-act="superset" data-i="${i}">🔗 Superset</button>` : ''}<button class="chip danger" data-act="delItem" data-i="${i}">Remove</button></div>
  </div>`;
}
function setRow(i, st, si, last, flag) {
  const ph = last && (last.sets[si] || last.sets[last.sets.length - 1]);
  return `<div class="srow${flag ? ' pr' : ''}" data-i="${i}" data-s="${si}">
    <button class="stype t-${st.type}" data-act="cycleType">${TL[st.type] || si + 1}</button>
    <input data-f="weight" type="number" inputmode="decimal" step="0.5" min="0" placeholder="${ph && ph.weight > 0 ? ph.weight : 'kg'}" value="${st.weight > 0 ? st.weight : ''}"/>
    <input data-f="reps" type="number" inputmode="numeric" min="0" placeholder="${ph ? ph.reps : 'reps'}" value="${st.reps > 0 ? st.reps : ''}"/>
    <input data-f="rpe" type="number" inputmode="decimal" step="0.5" min="1" max="10" placeholder="–" value="${st.rpe ?? ''}"/>
    <button class="mini" data-act="note">${st.note ? '📝' : '✎'}</button><button class="mini" data-act="delSet">✕</button>
  </div>${st.note != null ? `<input class="snote" data-f="note" data-i="${i}" data-s="${si}" placeholder="Note for this set" value="${esc(st.note)}"/>` : ''}`;
}
function markPRs(i) {
  const it = draft.items[i], flags = L.flagSets(PR.best[it.exId] ? PR.best[it.exId].score : null, it.sets);
  $$(`.srow[data-i="${i}"][data-s]`).forEach(r => r.classList.toggle('pr', !!flags[+r.dataset.s]));
  const b = $(`.exercise-card[data-i="${i}"] .pr-badge`); if (b) b.style.display = flags.some(Boolean) ? '' : 'none';
}
function updateTimer() {
  const box = $('#tmrBox'); if (!box) return;
  box.classList.toggle('visible', !!draft.startedAt);
  if (draft.startedAt) $('#tmr').textContent = fmtDur(Math.round((Date.now() - draft.startedAt) / 1000));
}

function addItem(exId) {
  if (draft.items.some(x => x.exId === exId)) return toast('Already in this workout');
  draft.items.push({ exId, sets: [newSet()] }); saveDraft(); renderLog();
}
function normaliseSS() {
  draft.items.forEach((it, i) => { if (it.ss && !draft.items.some((o, j) => j !== i && o.ss === it.ss)) delete it.ss; });
}
function loadRoutine(id) {
  const r = S.routines.find(x => x.id === id); if (!r) return;
  if (draft.items.length && !confirm('Replace the workout you have started?')) return;
  draft = { ...newDraft(), name: r.name, routineId: r.id, items: r.items.filter(i => EX[i.exId]).map(i => ({ exId: i.exId, sets: Array.from({ length: i.sets || 3 }, newSet) })) };
  saveDraft(); renderLog();
}

// Autocomplete
function renderAC(q) {
  q = q.trim().toLowerCase();
  const list = $('#acList'); let rows = '';
  const row = e => { const l = L.lastTime(S.sessions, e.id); return `<div class="autocomplete-item" data-act="pickEx" data-id="${e.id}"><span class="autocomplete-item-name">${esc(e.name)}</span><span class="autocomplete-item-detail">${l ? esc(setTxt(l.sets[0])) : esc(e.group)}</span></div>`; };
  let shown;
  if (!q) { shown = L.recentExIds(S.sessions, 4).map(id => EX[id]).filter(Boolean); S.exercises.forEach(e => { if (shown.length < 8 && !shown.includes(e)) shown.push(e); }); }
  else { const w = q.split(/\s+/); shown = S.exercises.filter(e => { const n = (e.name + ' ' + (e.aliases || []).join(' ')).toLowerCase(); return w.every(x => n.includes(x)); }).slice(0, 8); }
  rows = shown.map(row).join('');
  if (q) {
    const similar = L.similar(S, q).filter(e => !shown.includes(e));
    if (similar.length) rows += `<div class="legend" style="padding:8px 14px 0">Did you mean…</div>` + similar.map(row).join('');
    if (!L.findEx(S, q)) rows += `<div class="autocomplete-item" data-act="createEx" data-name="${esc(q)}"><span class="autocomplete-item-name">➕ Create “${esc(q)}”</span></div>`;
  }
  list.innerHTML = rows; list.style.display = rows ? 'block' : 'none';
}

function openCreateEx(name) {
  name = name.replace(/\b\w/g, c => c.toUpperCase());
  const sim = L.similar(S, name);
  openSheet(`<div class="modal-title">New exercise</div>
    ${sim.length ? `<div class="legend" style="padding:0 0 10px">Similar already exists: ${sim.map(e => `<button class="chip" data-act="pickEx" data-id="${e.id}">${esc(e.name)}</button>`).join(' ')}</div>` : ''}
    <div class="sheet-field"><label>Name</label><input class="modal-input" id="cx-name" value="${esc(name)}"/></div>
    <div class="sheet-field"><label>Muscle group</label><select class="muscle-select" id="cx-group">${L.GROUPS.map(g => `<option value="${g}"${g === L.guessGroup(name) ? ' selected' : ''}>${g}</option>`).join('')}</select></div>
    <div class="modal-btns"><button class="btn btn-ghost" style="flex:1" data-act="closeSheet">Cancel</button><button class="btn btn-accent" style="flex:1" data-act="createExGo">Create and add</button></div>`);
}

function openPlates(i) {
  const it = draft.items[i], last = L.lastTime(S.sessions, it.exId);
  const w = [...it.sets].reverse().find(s => s.weight > 0)?.weight || (last && Math.max(...last.sets.map(s => s.weight))) || 60;
  openSheet(`<div class="modal-title">Plate calculator</div><div class="legend" style="padding:0 0 10px">Bar ${S.settings.bar}kg · change plates in Settings</div>
    <div class="sheet-field"><label>Target weight (kg)</label><input class="modal-input" id="pl-t" data-f="plt" type="number" inputmode="decimal" step="0.5" value="${w}"/></div>
    <div id="pl-out"></div><div class="modal-btns"><button class="btn btn-accent" style="flex:1" data-act="closeSheet">Done</button></div>`);
  platesOut(w);
}
function platesOut(t) {
  const r = L.plates(t, S.settings.bar, S.settings.plates), el = $('#pl-out'); if (!el) return;
  if (!r) { el.innerHTML = `<div class="legend">Less than the bar (${S.settings.bar}kg).</div>`; return; }
  const got = S.settings.bar + 2 * (((t - S.settings.bar) / 2) - r.left);
  el.innerHTML = `<div class="legend">Each side</div><div class="plate-out">${r.perSide.map(p => `<div class="plate">${p}</div>`).join('') || '<div class="legend">Just the bar</div>'}</div>${r.left > 0 ? `<div class="hint-line">Can't make ${t}kg exactly. Closest below is ${fmt(got)}kg.</div>` : ''}`;
}

function saveSession() {
  const items = draft.items.map(it => ({ ...it, sets: it.sets.filter(s => s.reps > 0).map(s => { const o = { weight: s.weight || 0, reps: s.reps, type: s.type }; if (s.rpe) o.rpe = s.rpe; if (s.note) o.note = s.note; return o; }) })).filter(it => it.sets.length);
  if (!items.length) return toast('Add reps to at least one set');
  // shortcut: duration capped at 3h in case the app was left open, no pause button
  const dur = draft.startedAt ? Math.min(Math.round((Date.now() - draft.startedAt) / 1000), 10800) : null;
  const s = { id: Date.now(), date: new Date().toISOString(), name: draft.name || 'Workout', duration: dur, note: draft.note || '', routineId: draft.routineId, items };
  const prevDraft = draft, hadAch = { ...S.achievements }, hadBest = PR.flags.size;
  S.sessions.unshift(s); S.sessions.sort((a, b) => (a.date < b.date ? 1 : -1));
  draft = newDraft(); refresh();
  const newPRs = PR.flags.size - hadBest, c = { sessions: S.sessions, pr: PR, groupOf: id => (EX[id] ? EX[id].group : 'other') };
  const won = L.ACH.filter(a => !S.achievements[a.id] && a.check(c));
  won.forEach((a, k) => { S.achievements[a.id] = Date.now(); setTimeout(() => showAch(a), 1500 + k * 1700); });
  save(); saveDraft(); switchTab('history');
  toast(newPRs > 0 ? `Saved 💪 ${newPRs} new PR${newPRs > 1 ? 's' : ''}!` : 'Session saved 💪', 'Undo', () => {
    S.sessions = S.sessions.filter(x => x.id !== s.id); S.achievements = hadAch; draft = prevDraft; refresh(); save(); saveDraft(); switchTab('log');
  });
}
function showAch(a) { const t = $('#achToast'); t.textContent = `${a.icon} Trophy unlocked: ${a.name}`; t.classList.add('show'); setTimeout(() => t.classList.remove('show'), 3500); }

// ════════════ ROUTINES ════════════
let E = null; // routine being edited
function renderRoutines() {
  $('#page-routines').innerHTML = `<div class="page-title">Routines<button class="btn btn-accent" data-act="newRoutine">+ New</button></div>
    ${S.routines.map(r => `<div class="tpl-card"><div style="min-width:0"><div class="tpl-name">${esc(r.name)}</div><div class="tpl-exs">${r.items.filter(i => EX[i.exId]).map(i => `${esc(EX[i.exId].name)} ${i.sets}×${i.repMin}–${i.repMax}`).join(' · ')}</div></div>
      <div class="tpl-actions"><button class="btn btn-accent" style="min-height:38px;padding:0 14px" data-act="loadRoutine" data-id="${r.id}">Start</button><button class="btn btn-ghost" style="min-height:38px;padding:0 12px" data-act="editRoutine" data-id="${r.id}">Edit</button></div></div>`).join('') || '<div class="empty-state">No routines yet.<br/>Tap New, or save one from History.</div>'}
    <div class="legend" style="padding-top:8px">Rule: when every top set reaches the max reps, 4TTUDE suggests adding the +kg step.</div>`;
}
function openRoutineEditor() {
  openSheet(`<div class="modal-title">${E.id ? 'Edit routine' : 'New routine'}</div>
    <input class="modal-input" data-e="name" placeholder="Routine name" value="${esc(E.name)}"/>
    <div class="rt-row legend" style="padding:0"><span>Exercise</span><span>Sets</span><span>Min</span><span>Max</span><span>+kg</span><span></span></div>
    ${E.items.map((it, k) => `<div class="rt-row"><span class="nm">${esc(EX[it.exId] ? EX[it.exId].name : '?')}</span>${['sets', 'repMin', 'repMax', 'inc'].map(f => `<input class="modal-input" style="margin:0" type="number" inputmode="decimal" step="0.5" data-e="${f}" data-k="${k}" value="${it[f] ?? ''}" ${f === 'inc' ? 'placeholder="auto"' : ''}/>`).join('')}<button class="mini" style="border:none;background:none;color:var(--muted)" data-act="rtDel" data-k="${k}">✕</button></div>`).join('')}
    <div style="display:flex;gap:8px;margin:12px 0"><input class="modal-input" style="margin:0;flex:1" id="rt-add" list="exlist" placeholder="Add exercise…"/><datalist id="exlist">${S.exercises.map(e => `<option value="${esc(e.name)}">`).join('')}</datalist><button class="btn btn-ghost" data-act="rtAdd">Add</button></div>
    <div class="modal-btns">${E.id ? '<button class="btn btn-danger" data-act="rtRemove">Delete</button>' : ''}<button class="btn btn-ghost" style="flex:1" data-act="closeSheet">Cancel</button><button class="btn btn-accent" style="flex:1" data-act="rtSave">Save</button></div>`);
}
const routineItems = ids => ids.map(x => ({ exId: x.exId, sets: x.sets, repMin: 8, repMax: 12, inc: null }));

// ════════════ HISTORY ════════════
function renderHistory() {
  const ss = [...S.sessions].sort((a, b) => (a.date < b.date ? 1 : -1));
  $('#page-history').innerHTML = `<div class="page-title">History</div>` + (ss.slice(0, histShown).map(s => {
    const sets = L.countSets(s), vol = L.volume(s);
    return `<div class="session-card" data-sid="${s.id}"><div data-act="toggle"><div class="sc-header"><div><div class="sc-name">${esc(s.name)}</div><div class="sc-date">${longDate(s.date)}</div>${s.duration ? `<div class="sc-duration">⏱ ${fmtDur(s.duration)}</div>` : ''}</div>${PR.prSessions.has(s.id) ? '<span class="pr-badge">🏆 PR</span>' : ''}</div>
      <div class="sc-stats"><div><div class="stat-val">${s.items.length}</div><div class="stat-lbl">Exercises</div></div><div><div class="stat-val">${sets}</div><div class="stat-lbl">Sets</div></div><div><div class="stat-val">${vol >= 1000 ? fmt(vol / 1000) + 't' : Math.round(vol) + 'kg'}</div><div class="stat-lbl">Volume</div></div></div>
      <div class="sc-pills">${s.items.map(it => `<span class="pill">${esc(EX[it.exId] ? EX[it.exId].name : '?')}</span>`).join('')}</div></div>
      <div class="sc-expanded">${s.items.map((it, ii) => `<div class="sc-ex-name">${esc(EX[it.exId] ? EX[it.exId].name : '?')}${it.ss ? ' <span class="tag">SS</span>' : ''}</div>${it.sets.map((st, si) => `<div class="hist-set"><span class="tag">${TL[st.type] || si + 1}</span><b>${esc(setTxt(st))}</b>${st.rpe ? `<span>RPE ${st.rpe}</span>` : ''}${PR.flags.has(`${s.id}:${ii}:${si}`) ? '🏆' : ''}${st.note ? `<em>${esc(st.note)}</em>` : ''}</div>`).join('')}`).join('')}
        ${s.note ? `<div class="sc-coach-note">${esc(s.note)}</div>` : ''}
        <div class="chip-row"><button class="chip on" data-act="doAgain" data-id="${s.id}">↺ Do again</button><button class="chip" data-act="sessRoutine" data-id="${s.id}">📋 Save as routine</button><button class="chip danger" data-act="delSession" data-id="${s.id}">Delete</button></div></div></div>`;
  }).join('') || '<div class="history-empty"><div class="big-icon">🏋️</div>No sessions yet</div>') + (ss.length > histShown ? '<button class="btn btn-ghost" style="width:100%" data-act="more">Show more</button>' : '');
}

// ════════════ PROGRESS ════════════
function drawChart(cv, labels, series) {
  const dpr = devicePixelRatio || 1, w = cv.clientWidth || 300, h = 150; cv.width = w * dpr; cv.height = h * dpr; cv.style.height = h + 'px';
  const c = cv.getContext('2d'); c.scale(dpr, dpr); c.clearRect(0, 0, w, h);
  const all = series.flatMap(s => s.vals).filter(v => v != null);
  if (!all.length) { c.fillStyle = '#8a92a3'; c.font = '13px DM Sans, sans-serif'; c.textAlign = 'center'; c.fillText('Not enough data yet', w / 2, h / 2); return; }
  let lo = Math.min(...all), hi = Math.max(...all); if (series.some(s => s.kind === 'bars')) lo = 0; if (lo === hi) { lo -= 1; hi += 1; }
  const pad = { l: 38, r: 8, t: 8, b: 20 }, cw = w - pad.l - pad.r, ch = h - pad.t - pad.b, n = labels.length;
  const X = i => pad.l + (n > 1 ? (i * cw) / (n - 1) : cw / 2), Y = v => pad.t + ch * (1 - (v - lo) / (hi - lo));
  c.strokeStyle = '#262b35'; c.fillStyle = '#8a92a3'; c.font = '10px DM Sans, sans-serif'; c.textAlign = 'right'; c.lineWidth = 1;
  [0, .5, 1].forEach(t => { const y = pad.t + ch * (1 - t); c.beginPath(); c.moveTo(pad.l, y); c.lineTo(w - pad.r, y); c.stroke(); c.fillText(String(Math.round((lo + (hi - lo) * t) * 10) / 10), pad.l - 5, y + 3); });
  c.textAlign = 'left'; c.fillText(labels[0] || '', pad.l, h - 5); c.textAlign = 'right'; c.fillText(labels[n - 1] || '', w - pad.r, h - 5);
  series.forEach(s => {
    c.fillStyle = c.strokeStyle = s.color;
    if (s.kind === 'bars') { const bw = Math.max(3, Math.min(22, cw / n - 4)); s.vals.forEach((v, i) => { if (v != null) c.fillRect(X(i) - bw / 2, Y(v), bw, pad.t + ch - Y(v)); }); return; }
    if (s.kind === 'line') { c.lineWidth = 2; c.beginPath(); let st = false; s.vals.forEach((v, i) => { if (v == null) return; st ? c.lineTo(X(i), Y(v)) : c.moveTo(X(i), Y(v)); st = true; }); c.stroke(); }
    s.vals.forEach((v, i) => { if (v != null) { c.beginPath(); c.arc(X(i), Y(v), s.kind === 'dots' ? 2.5 : 3, 0, 7); c.fill(); } });
  });
}
function exSeries(exId) {
  return [...S.sessions].sort((a, b) => (a.date < b.date ? -1 : 1)).map(s => {
    const it = s.items.find(x => x.exId === exId); const w = it ? it.sets.filter(L.WORKING) : []; if (!w.length) return null;
    return { d: shortDate(s.date), e1rm: Math.max(...w.map(L.score)), top: Math.max(...w.map(x => x.weight || 0)), vol: w.reduce((a, x) => a + x.reps * (x.weight || 0), 0) };
  }).filter(Boolean).slice(-20);
}
function renderProgress() {
  const ss = S.sessions, wk = L.weekStart(new Date()), prevWk = new Date(wk); prevWk.setDate(prevWk.getDate() - 7);
  const inWk = (a, b) => ss.filter(s => { const d = new Date(s.date); return d >= a && d < b; });
  const cur = inWk(wk, new Date(8.64e15)), prv = inWk(prevWk, wk);
  const sum = arr => ({ n: arr.length, sets: arr.reduce((a, s) => a + L.countSets(s), 0), vol: arr.reduce((a, s) => a + L.volume(s), 0) });
  const A = sum(cur), B = sum(prv), dl = (c, p) => (p === 0 ? (c ? '<div class="wc-delta up">new</div>' : '') : `<div class="wc-delta ${c >= p ? 'up' : 'down'}">${c >= p ? '▲' : '▼'}${Math.abs(Math.round((100 * (c - p)) / p))}%</div>`);
  const cut = Date.now() - 30 * 864e5, g = {}; ss.filter(s => new Date(s.date) >= cut).forEach(s => s.items.forEach(it => { const k = EX[it.exId] ? EX[it.exId].group : 'other'; g[k] = (g[k] || 0) + it.sets.filter(L.WORKING).length; }));
  const gmax = Math.max(1, ...Object.values(g));
  const ids = S.exercises.map(e => ({ e, n: exSeries(e.id).length })).filter(x => x.n).sort((a, b) => b.n - a.n);
  if (!pgEx || !ids.some(x => x.e.id === pgEx)) pgEx = ids[0] ? ids[0].e.id : '';
  const recs = Object.entries(PR.best).filter(([id]) => EX[id]).sort((a, b) => (a[1].date < b[1].date ? 1 : -1)).slice(0, 15);
  $('#page-progress').innerHTML = `<div class="page-title">Progress</div>
    <div class="stats-grid"><div class="stat-card"><div class="val">${ss.length}</div><div class="lbl">Sessions</div></div><div class="stat-card highlight"><div class="val">${L.streak(ss)}</div><div class="lbl">Week streak</div></div>
      <div class="stat-card"><div class="val">${ss.reduce((a, s) => a + L.countSets(s), 0)}</div><div class="lbl">Total sets</div></div><div class="stat-card"><div class="val">${fmt(ss.reduce((a, s) => a + L.volume(s), 0) / 1000)}t</div><div class="lbl">Total volume</div></div></div>
    <div class="section-title">This week vs last</div><div class="week-summary"><div class="week-compare">
      <div class="wc-item"><div class="wc-val">${A.n}</div><div class="wc-lbl">Sessions</div>${dl(A.n, B.n)}</div><div class="wc-item"><div class="wc-val">${A.sets}</div><div class="wc-lbl">Sets</div>${dl(A.sets, B.sets)}</div><div class="wc-item"><div class="wc-val">${fmt(A.vol / 1000)}t</div><div class="wc-lbl">Volume</div>${dl(A.vol, B.vol)}</div></div></div>
    <div class="section-title">Muscle balance · working sets, last 30 days</div><div class="muscle-card">${L.GROUPS.filter(k => g[k]).map(k => `<div class="bar-row"><span class="nm">${k}</span><span class="bw"><i style="width:${Math.round((100 * g[k]) / gmax)}%"></i></span><span class="ct">${g[k]}</span></div>`).join('') || '<div class="legend">No sessions in the last 30 days</div>'}</div>
    <div class="section-title">Exercise progress</div>
    <div class="ex-select-wrap"><select class="ex-select" data-f="pgEx">${ids.map(x => `<option value="${x.e.id}"${x.e.id === pgEx ? ' selected' : ''}>${esc(x.e.name)} (${x.n})</option>`).join('')}</select></div>
    <div class="chip-row">${[['e1rm', 'Est. 1RM'], ['top', 'Top weight'], ['vol', 'Volume']].map(([k, l]) => `<button class="chip${pgMode === k ? ' on' : ''}" data-act="pgMode" data-m="${k}">${l}</button>`).join('')}</div>
    <div class="chart-card"><canvas id="pgChart" style="width:100%"></canvas></div>
    <div class="section-title">Personal records · estimated 1RM</div><div class="muscle-card" style="padding-top:6px;padding-bottom:6px">${recs.map(([id, r]) => `<div class="pr-row"><div><div class="pr-ex">${esc(EX[id].name)}</div><div class="pr-date">${r.weight > 0 ? fmt(r.weight) + 'kg' : 'BW'}×${r.reps} · ${shortDate(r.date)}</div></div><div class="pr-val">${r.weight > 0 ? fmt(r.score) + 'kg' : r.reps + ' reps'}</div></div>`).join('') || '<div class="legend">Nothing yet</div>'}</div>`;
  drawPg();
}
function drawPg() {
  const cv = $('#pgChart'); if (!cv) return; const d = exSeries(pgEx);
  drawChart(cv, d.map(x => x.d), [{ vals: d.map(x => x[pgMode]), color: '#6ee7b7', kind: pgMode === 'vol' ? 'bars' : 'line' }]);
}

// ════════════ BODY ════════════
const bodyEntry = () => S.body[bodyDate];
function setBody(k, v) {
  let e = S.body[bodyDate] || (S.body[bodyDate] = {});
  if (k === 'weight') { if (v) e.weight = v; else delete e.weight; } else { e.m = e.m || {}; if (v) e.m[k] = v; else delete e.m[k]; if (!Object.keys(e.m).length) delete e.m; }
  if (!e.weight && !e.m && !(e.photos && e.photos.length)) delete S.body[bodyDate];
  save();
}
function renderBody() {
  const e = bodyEntry() || {};
  $('#page-body').innerHTML = `<div class="page-title">Body</div>
    <div class="daily-input-card" style="margin-bottom:12px"><div class="daily-input-label">Date</div><input class="input-field" style="width:100%" type="date" id="bdate" data-f="bdate" max="${dkey()}" value="${bodyDate}"/></div>
    <div class="daily-input-card" style="margin-bottom:12px"><div class="daily-input-label">Body weight</div><div class="daily-input-wrap"><input class="daily-input" type="number" inputmode="decimal" step="0.1" data-b="weight" placeholder="0" value="${e.weight ?? ''}"/><span class="daily-unit">kg</span></div></div>
    <div class="daily-input-card" style="margin-bottom:12px"><div class="daily-input-label">Measurements (cm)</div><div class="measure-grid">${MEASURES.map(m => `<div><label>${m}</label><input class="input-field" type="number" inputmode="decimal" step="0.1" data-b="${m}" value="${(e.m && e.m[m]) ?? ''}"/></div>`).join('')}</div></div>
    <div class="daily-input-card" style="margin-bottom:12px"><div class="daily-input-label">Photos</div><div class="photo-grid">${(e.photos || []).map(id => `<img data-photo="${id}" data-act="photo" data-id="${id}" alt="progress photo"/>`).join('')}</div>
      <input type="file" id="bphoto" accept="image/*" multiple style="display:none"/><button class="chip on" data-act="addPhoto">📷 Add photo</button><div class="legend" style="padding:8px 0 0">Photos stay on this phone. Tick “include photos” when you back up.</div></div>
    <div id="bodyLower"></div>`;
  bodyLower(); loadPhotos(document);
}
function bodyLower() {
  const el = $('#bodyLower'); if (!el) return;
  const pts = Object.entries(S.body).filter(([, e]) => e.weight).map(([d, e]) => ({ date: d, v: e.weight })).sort((a, b) => (a.date < b.date ? -1 : 1));
  const ma = L.movingAvg(pts);
  const dl = MEASURES.map(m => { const p = Object.entries(S.body).filter(([, e]) => e.m && e.m[m]).sort((a, b) => (a[0] < b[0] ? -1 : 1)); if (!p.length) return ''; const l = p[p.length - 1][1].m[m], d = p.length > 1 ? l - p[p.length - 2][1].m[m] : 0; return `<div class="pr-row"><span style="text-transform:capitalize">${m}</span><span>${l} cm ${d ? `<span class="delta ${d > 0 ? 'up' : 'down'}">${d > 0 ? '▲' : '▼'}${fmt(Math.abs(d))}</span>` : ''}</span></div>`; }).join('');
  el.innerHTML = `<div class="section-title">Body weight trend</div><div class="chart-card"><canvas id="bwChart" style="width:100%"></canvas><div class="legend" style="padding:6px 0 0">Dots = weigh-ins, line = 7-day average</div></div>
    ${dl ? `<div class="section-title">Measurements · latest and change</div><div class="muscle-card" style="padding-top:6px;padding-bottom:6px">${dl}</div>` : ''}
    <div class="section-title">Entries</div>${Object.entries(S.body).sort((a, b) => (a[0] < b[0] ? 1 : -1)).slice(0, 20).map(([d, e]) => `<div class="pr-row" data-act="bodyOpen" data-d="${d}" style="cursor:pointer"><span>${new Date(d + 'T12:00:00').toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' })}</span><span style="color:var(--muted);font-size:13px">${e.weight ? e.weight + 'kg' : ''}${e.m ? ' · ' + Object.keys(e.m).length + ' measures' : ''}${e.photos && e.photos.length ? ' · 📷 ' + e.photos.length : ''}</span></div>`).join('') || '<div class="legend">No entries yet</div>'}`;
  const cv = $('#bwChart'); if (cv) drawChart(cv, pts.map(p => p.date.slice(5)), [{ vals: pts.map(p => p.v), color: '#4b5563', kind: 'dots' }, { vals: ma.map(p => p.v), color: '#6ee7b7', kind: 'line' }]);
}
function loadPhotos(root) {
  $$('img[data-photo]', root).forEach(img => IDB.get('photos', img.dataset.photo).then(b => { if (b) img.src = URL.createObjectURL(b); }).catch(() => {}));
}
async function addPhotos(files) {
  for (const f of files) {
    try {
      const bmp = await createImageBitmap(f), k = Math.min(1, 1200 / Math.max(bmp.width, bmp.height));
      const cv = document.createElement('canvas'); cv.width = Math.round(bmp.width * k); cv.height = Math.round(bmp.height * k); cv.getContext('2d').drawImage(bmp, 0, 0, cv.width, cv.height);
      const blob = await new Promise(r => cv.toBlob(r, 'image/jpeg', 0.75)), id = 'p' + Date.now() + Math.floor(Math.random() * 1000);
      await IDB.put('photos', id, blob);
      const e = S.body[bodyDate] || (S.body[bodyDate] = {}); (e.photos = e.photos || []).push(id);
    } catch (err) { toast('Could not read that photo'); }
  }
  save(); renderBody();
}

// ════════════ TROPHIES ════════════
function renderTrophies() {
  const xp = L.xp(S.sessions, PR), li = L.level(xp), lv = L.LEVELS[li], nl = L.LEVELS[li + 1], pct = nl ? Math.round(((xp - lv.min) / (nl.min - lv.min)) * 100) : 100;
  $('#page-trophies').innerHTML = `<div class="page-title">Trophies</div><div class="level-card"><div class="level-badge" style="background:linear-gradient(135deg,${lv.color},${nl ? nl.color : lv.color})"><div class="level-num">${li + 1}</div><div class="level-word">LEVEL</div></div>
    <div class="level-info"><div class="level-title" style="color:${lv.color}">${lv.name}</div><div class="level-xp">${xp.toLocaleString()} XP${nl ? ` · ${nl.min - xp} to next` : ' · max'}</div><div class="level-bar-wrap"><div class="level-bar-fill" style="width:${pct}%;background:${lv.color}"></div></div></div></div>
    <div class="achievements-grid">${L.ACH.map(a => `<div class="achievement${S.achievements[a.id] ? ' unlocked' : ''}"><div class="achievement-icon">${a.icon}</div><div class="ach-name">${a.name}</div><div class="ach-desc">${a.desc}</div></div>`).join('')}</div>`;
}

// ════════════ SETTINGS, LIBRARY, BACKUP ════════════
function openSettings() {
  const lb = S.settings.lastBackup;
  openSheet(`<div class="modal-title">Settings</div>
    <div class="menu-list">
      <div class="row" data-act="library"><span>📚 Exercise library</span><small>${S.exercises.length} exercises</small></div>
      <div class="row" data-act="export"><span>⬇ Back up now</span><small>${lb ? 'last ' + new Date(lb).toLocaleDateString('en-GB') : 'never'}</small></div>
      <div class="row"><label><input type="checkbox" id="incPhotos"/> Include photos in backup</label></div>
      <div class="row" data-act="importPick"><span>⬆ Import a backup file</span><small>4TTUDE or IronLog</small></div>
      ${localV1() ? '<div class="row" data-act="importLocal"><span>⬆ Import IronLog data on this phone</span></div>' : ''}
    </div><input type="file" id="impFile" accept=".json,application/json" style="display:none"/>
    <div class="sheet-field" style="margin-top:14px"><label>Bar weight (kg)</label><input class="modal-input" data-f="set-bar" type="number" inputmode="decimal" step="0.5" value="${S.settings.bar}"/></div>
    <div class="sheet-field"><label>Plates per side (kg, comma separated)</label><input class="modal-input" data-f="set-plates" value="${S.settings.plates.join(', ')}"/></div>
    <div class="legend" style="padding:0 0 10px">4TTUDE v${VERSION} · data is stored on this phone only</div>
    <div class="modal-btns"><button class="btn btn-accent" style="flex:1" data-act="closeSheet">Done</button></div>`);
}
const libRows = q => {
  const use = {}; S.sessions.forEach(s => s.items.forEach(it => { use[it.exId] = (use[it.exId] || 0) + 1; }));
  return S.exercises.filter(e => e.name.toLowerCase().includes(q.toLowerCase())).sort((a, b) => a.name.localeCompare(b.name))
    .map(e => `<div class="row" data-act="editEx" data-id="${e.id}"><span>${esc(e.name)}</span><small>${esc(e.group)} · ${use[e.id] || 0}×</small></div>`).join('') || '<div class="legend">No match</div>';
};
const openLibrary = () => openSheet(`<div class="modal-title">Exercise library</div><input class="modal-input" data-f="libq" placeholder="Search…"/><div class="menu-list" id="libList">${libRows('')}</div><div class="modal-btns"><button class="btn btn-accent" style="flex:1" data-act="closeSheet">Done</button></div>`);
function openEditEx(id) {
  const e = EX[id], used = S.sessions.some(s => s.items.some(i => i.exId === id));
  openSheet(`<div class="modal-title">Edit exercise</div><input type="hidden" id="ex-id" value="${id}"/>
    <div class="sheet-field"><label>Name</label><input class="modal-input" id="ex-name" value="${esc(e.name)}"/></div>
    <div class="sheet-field"><label>Muscle group</label><select class="muscle-select" id="ex-group">${L.GROUPS.map(g => `<option${g === e.group ? ' selected' : ''}>${g}</option>`).join('')}</select></div>
    <div class="sheet-field"><label>Merge into another exercise (moves all history, then removes this one)</label><select class="muscle-select" id="ex-merge"><option value="">— choose —</option>${S.exercises.filter(x => x.id !== id).sort((a, b) => a.name.localeCompare(b.name)).map(x => `<option value="${x.id}">${esc(x.name)}</option>`).join('')}</select></div>
    <div class="modal-btns"><button class="btn btn-danger" data-act="exDelete" ${used ? 'disabled style="opacity:.4"' : ''}>Delete</button><button class="btn btn-ghost" style="flex:1" data-act="exMerge">Merge</button><button class="btn btn-accent" style="flex:1" data-act="exSave">Save</button></div>
    ${used ? '<div class="legend" style="padding-top:8px">Used in history, so it can only be merged, not deleted.</div>' : ''}`);
}
const blobToData = b => new Promise(r => { const f = new FileReader(); f.onload = () => r(f.result); f.readAsDataURL(b); });
async function exportData() {
  S.settings.lastBackup = Date.now(); // set first so the file itself records it
  const out = { app: '4ttude', v: 2, exportedAt: new Date().toISOString(), state: S };
  if ($('#incPhotos') && $('#incPhotos').checked) {
    out.photos = {};
    for (const e of Object.values(S.body)) for (const id of e.photos || []) { const b = await IDB.get('photos', id); if (b) out.photos[id] = await blobToData(b); }
  }
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([JSON.stringify(out)], { type: 'application/json' }));
  a.download = `4ttude-backup-${dkey()}.json`; document.body.appendChild(a); a.click(); a.remove();
  save(); refresh(); toast('Backup saved to Downloads');
}
async function applyImport(obj, fromLocal) {
  let st, msg;
  if (obj && obj.app === '4ttude' && obj.state) {
    st = normalise(obj.state); msg = `${st.sessions.length} sessions`;
    for (const [id, d] of Object.entries(obj.photos || {})) await IDB.put('photos', id, await (await fetch(d)).blob());
  } else if (obj && Array.isArray(obj.sessions)) {
    const r = L.importV1(obj); st = r.state; msg = `${st.sessions.length} sessions, ${r.report.names} names merged into ${r.report.exercises} exercises`;
  } else return toast('That file is not an IronLog or 4TTUDE backup');
  if (S.sessions.length && !confirm(`Replace the ${S.sessions.length} sessions in 4TTUDE with ${st.sessions.length} from the file?`)) return;
  S = st; draft = newDraft(); refresh(); save(); saveDraft(); closeSheet(); switchTab('history'); toast('Imported ' + msg);
}

// ════════════ EVENTS ════════════
const A = {
  tab: el => switchTab(el.dataset.t),
  settings: openSettings, closeSheet,
  library: openLibrary, editEx: el => openEditEx(el.dataset.id),
  toastAct: () => { const f = undoFn; $('#toast').classList.remove('show'); f && f(); },
  pickEx: el => { closeSheet(); addItem(el.dataset.id); },
  createEx: el => openCreateEx(el.dataset.name),
  createExGo: () => {
    const name = $('#cx-name').value.trim(); if (!name) return;
    if (L.findEx(S, name)) { closeSheet(); return addItem(L.findEx(S, name).id); }
    const ex = { id: L.nextId(S, 'x'), name, group: $('#cx-group').value, aliases: [] };
    S.exercises.push(ex); EX[ex.id] = ex; save(); closeSheet(); addItem(ex.id);
  },
  addSet: el => { const it = draft.items[+el.dataset.i], l = it.sets[it.sets.length - 1]; it.sets.push(l ? { weight: l.weight, reps: l.reps, type: 'normal' } : newSet()); saveDraft(); renderLog(); },
  repeat: el => { const it = draft.items[+el.dataset.i], l = L.lastTime(S.sessions, it.exId); if (!l) return; it.sets = l.sets.map(s => ({ weight: s.weight, reps: s.reps, type: s.type || 'normal' })); if (!draft.startedAt) draft.startedAt = Date.now(); saveDraft(); renderLog(); },
  delItem: el => { draft.items.splice(+el.dataset.i, 1); normaliseSS(); saveDraft(); renderLog(); },
  delSet: el => { const r = el.closest('[data-s]'), it = draft.items[+r.dataset.i]; it.sets.splice(+r.dataset.s, 1); if (!it.sets.length) { draft.items.splice(+r.dataset.i, 1); normaliseSS(); } saveDraft(); renderLog(); },
  cycleType: el => { const r = el.closest('[data-s]'), st = draft.items[+r.dataset.i].sets[+r.dataset.s]; st.type = TYPES[(TYPES.indexOf(st.type) + 1) % TYPES.length]; saveDraft(); renderLog(); markPRs(+r.dataset.i); },
  note: el => { const r = el.closest('[data-s]'), st = draft.items[+r.dataset.i].sets[+r.dataset.s]; if (st.note == null) st.note = ''; else if (!st.note) delete st.note; saveDraft(); renderLog(); const n = $(`.snote[data-i="${r.dataset.i}"][data-s="${r.dataset.s}"]`); if (n) n.focus(); },
  superset: el => { const i = +el.dataset.i, it = draft.items[i], p = draft.items[i - 1]; if (it.ss) delete it.ss; else { p.ss = p.ss || 'g' + Date.now(); it.ss = p.ss; } normaliseSS(); saveDraft(); renderLog(); },
  plates: el => openPlates(+el.dataset.i),
  clearDraft: () => { if (confirm('Clear this workout?')) { draft = newDraft(); saveDraft(); renderLog(); } },
  saveSession,
  loadRoutine: el => { loadRoutine(el.dataset.id); if (tab !== 'log') switchTab('log'); },
  draftRoutine: () => openNameSheet(draft.name, draft.items.map(i => ({ exId: i.exId, sets: i.sets.length }))),
  sessRoutine: el => { const s = S.sessions.find(x => x.id === +el.dataset.id); openNameSheet(s.name, s.items.map(i => ({ exId: i.exId, sets: i.sets.filter(x => x.type !== 'warmup').length || 3 }))); },
  saveRoutineGo: () => { const n = $('#rn-name').value.trim(); if (!n) return; S.routines.push({ id: 'r' + Date.now(), name: n, items: routineItems(pendingRoutine) }); save(); closeSheet(); toast('Routine saved'); if (tab === 'log') renderLog(); else render(); },
  newRoutine: () => { E = { id: null, name: '', items: [] }; openRoutineEditor(); },
  editRoutine: el => { const r = S.routines.find(x => x.id === el.dataset.id); E = JSON.parse(JSON.stringify(r)); openRoutineEditor(); },
  rtAdd: () => { const e = L.findEx(S, $('#rt-add').value.trim()); if (!e) return toast('Pick an exercise from the list'); if (!E.items.some(i => i.exId === e.id)) E.items.push({ exId: e.id, sets: 3, repMin: 8, repMax: 12, inc: null }); openRoutineEditor(); },
  rtDel: el => { E.items.splice(+el.dataset.k, 1); openRoutineEditor(); },
  rtSave: () => { if (!E.name.trim()) return toast('Name the routine'); if (E.id) S.routines[S.routines.findIndex(r => r.id === E.id)] = E; else { E.id = 'r' + Date.now(); S.routines.push(E); } save(); closeSheet(); render(); },
  rtRemove: () => { if (confirm('Delete this routine?')) { S.routines = S.routines.filter(r => r.id !== E.id); save(); closeSheet(); render(); } },
  toggle: el => el.parentElement.querySelector('.sc-expanded').classList.toggle('open'),
  more: () => { histShown += 30; renderHistory(); },
  doAgain: el => { const s = S.sessions.find(x => x.id === +el.dataset.id); if (draft.items.length && !confirm('Replace the workout you have started?')) return; draft = { ...newDraft(), name: s.name, routineId: s.routineId || null, items: s.items.filter(i => EX[i.exId]).map(i => ({ exId: i.exId, ss: i.ss, sets: Array.from({ length: i.sets.filter(x => x.type !== 'warmup').length || 1 }, newSet) })) }; saveDraft(); switchTab('log'); },
  delSession: el => { if (!confirm('Delete this session? This cannot be undone.')) return; S.sessions = S.sessions.filter(x => x.id !== +el.dataset.id); refresh(); save(); renderHistory(); toast('Session deleted'); },
  pgMode: el => { pgMode = el.dataset.m; $$('[data-act="pgMode"]').forEach(b => b.classList.toggle('on', b === el)); drawPg(); },
  addPhoto: () => $('#bphoto').click(),
  photo: async el => { const b = await IDB.get('photos', el.dataset.id); if (!b) return; const l = $('#lightbox'); l.innerHTML = `<img src="${URL.createObjectURL(b)}" alt=""/><button class="btn btn-danger" style="position:fixed;bottom:28px" data-act="delPhoto" data-id="${el.dataset.id}">Delete photo</button>`; l.classList.add('open'); },
  closeLightbox: () => $('#lightbox').classList.remove('open'),
  delPhoto: async el => { if (!confirm('Delete this photo?')) return; const id = el.dataset.id; for (const e of Object.values(S.body)) if (e.photos) e.photos = e.photos.filter(p => p !== id); await IDB.del('photos', id); const e = bodyEntry(); if (e && !e.weight && !e.m && !(e.photos && e.photos.length)) delete S.body[bodyDate]; save(); $('#lightbox').classList.remove('open'); renderBody(); },
  bodyOpen: el => { bodyDate = el.dataset.d; renderBody(); scrollTo(0, 0); },
  export: exportData, importPick: () => $('#impFile').click(),
  importLocal: () => { const o = localV1(); if (o) applyImport(o, true); },
  exSave: () => { const e = EX[$('#ex-id').value], n = $('#ex-name').value.trim(); if (!n) return; if (n.toLowerCase() !== e.name.toLowerCase()) e.aliases = [...new Set([...(e.aliases || []), e.name.toLowerCase()])]; e.name = n; e.group = $('#ex-group').value; save(); refresh(); openLibrary(); },
  exMerge: () => { const to = $('#ex-merge').value, id = $('#ex-id').value; if (!to) return toast('Choose what to merge into'); if (!confirm(`Merge “${EX[id].name}” into “${EX[to].name}”?`)) return; L.mergeEx(S, id, to); draft.items.forEach(i => { if (i.exId === id) i.exId = to; }); save(); saveDraft(); refresh(); openLibrary(); },
  exDelete: () => { const id = $('#ex-id').value; S.exercises = S.exercises.filter(e => e.id !== id); S.routines.forEach(r => { r.items = r.items.filter(i => i.exId !== id); }); save(); refresh(); openLibrary(); },
};
let pendingRoutine = [];
function openNameSheet(name, items) {
  if (!items.length) return toast('No exercises to save');
  pendingRoutine = items;
  openSheet(`<div class="modal-title">Save as routine</div><input class="modal-input" id="rn-name" value="${esc(name)}" placeholder="Routine name"/><div class="legend" style="padding:0 0 12px">${items.map(i => esc(EX[i.exId].name)).join(' · ')}</div>
    <div class="modal-btns"><button class="btn btn-ghost" style="flex:1" data-act="closeSheet">Cancel</button><button class="btn btn-accent" style="flex:1" data-act="saveRoutineGo">Save</button></div>`);
}

document.addEventListener('click', e => {
  if (e.target === $('#sheet')) return closeSheet();
  if (!e.target.closest('.autocomplete-wrap')) { const l = $('#acList'); if (l) l.style.display = 'none'; }
  const el = e.target.closest('[data-act]'); if (el && A[el.dataset.act]) A[el.dataset.act](el);
});
document.addEventListener('focusin', e => { if (e.target.id === 'exSearch') renderAC(e.target.value); });
document.addEventListener('input', e => {
  const t = e.target, f = t.dataset.f;
  if (t.dataset.e) { const k = t.dataset.k; if (k == null) E.name = t.value; else E.items[+k][t.dataset.e] = t.value === '' ? null : parseFloat(t.value); return; }
  if (t.dataset.b) return setBody(t.dataset.b, t.value === '' ? null : parseFloat(t.value));
  if (!f) return;
  if (f === 'name') { draft.name = t.value; return saveDraft(); }
  if (f === 'dnote') { draft.note = t.value; return saveDraft(); }
  if (f === 'search') return renderAC(t.value);
  if (f === 'plt') return platesOut(parseFloat(t.value) || 0);
  if (f === 'libq') { $('#libList').innerHTML = libRows(t.value); return; }
  if (f === 'set-bar') { S.settings.bar = parseFloat(t.value) || 20; return save(); }
  if (f === 'set-plates') { const p = t.value.split(',').map(x => parseFloat(x)).filter(x => x > 0); if (p.length) S.settings.plates = p; return save(); }
  const row = t.closest('[data-s]'); if (!row) return;
  const i = +row.dataset.i, st = draft.items[i].sets[+row.dataset.s];
  if (f === 'weight') st.weight = parseFloat(t.value) || 0;
  else if (f === 'reps') { st.reps = parseInt(t.value) || 0; if (st.reps > 0 && !draft.startedAt) { draft.startedAt = Date.now(); updateTimer(); } }
  else if (f === 'rpe') { if (t.value === '') delete st.rpe; else st.rpe = parseFloat(t.value); }
  else if (f === 'note') st.note = t.value;
  markPRs(i); saveDraft();
});
document.addEventListener('change', e => {
  const t = e.target;
  if (t.dataset.f === 'bdate' && t.value) { bodyDate = t.value; return renderBody(); }
  if (t.dataset.f === 'pgEx') { pgEx = t.value; return drawPg(); }
  if (t.dataset.b) return bodyLower();
  if (t.id === 'bphoto') return addPhotos([...t.files]);
  if (t.id === 'impFile' && t.files[0]) { const r = new FileReader(); r.onload = () => { try { applyImport(JSON.parse(r.result)); } catch (err) { toast('Could not read that file'); } }; r.readAsText(t.files[0]); t.value = ''; }
});
boot();
