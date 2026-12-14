// Data layer: reads and writes the CSV files in the private health-assistant repo through the GitHub API.
// Every save is one commit. Saves made offline wait on this device and are sent in order later.
'use strict';

// ---------- small helpers ----------
const $ = s => document.querySelector(s);
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const PFX = () => (DEMO ? 'hh_demo_' : 'hh_'); // demo data never mixes with real data
const store = {
  get(k, d = null) { try { const v = localStorage.getItem(PFX() + k); return v ? JSON.parse(v) : d } catch (e) { return d } },
  set(k, v) { try { v == null ? localStorage.removeItem(PFX() + k) : localStorage.setItem(PFX() + k, JSON.stringify(v)) } catch (e) { } },
};
const uid = () => (crypto.randomUUID ? crypto.randomUUID() : Date.now() + '-' + Math.random().toString(36).slice(2));
const DEMO = new URLSearchParams(location.search).has('demo');

// ---------- dates (always Arizona time: no daylight saving, so this is right on any device) ----------
function azNow() {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', {
    timeZone: CFG.tz, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).formatToParts(new Date()).map(x => [x.type, x.value]));
  return { date: `${p.year}-${p.month}-${p.day}`, time: `${p.hour}:${p.minute}`, hour: +p.hour };
}
// Accepts YYYY-MM-DD, YYYY-MM (treated as the 1st) and M/D/YYYY (what Excel saves). Returns YYYY-MM-DD or null.
function pdate(s) {
  s = String(s || '').trim();
  let m = s.match(/^(\d{4})-(\d\d)-(\d\d)$/); if (m) return s;
  m = s.match(/^(\d{4})-(\d\d)$/); if (m) return s + '-01';
  m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2}|\d{4})$/);
  if (m) { const y = m[3].length === 2 ? '20' + m[3] : m[3]; return `${y}-${m[1].padStart(2, '0')}-${m[2].padStart(2, '0')}` }
  return null;
}
const dnum = s => { const [y, m, d] = s.split('-').map(Number); return Date.UTC(y, m - 1, d) / 864e5 };
const daysBetween = (a, b) => dnum(b) - dnum(a); // b - a in days
const addDays = (s, n) => new Date((dnum(s) + n) * 864e5).toISOString().slice(0, 10);
const nice = s => { if (!s) return ''; const t = azNow().date; const n = daysBetween(t, s);
  if (n === 0) return 'Today'; if (n === 1) return 'Tomorrow'; if (n === -1) return 'Yesterday';
  const [y, m, d] = s.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' }) };
const num = v => { const s = String(v ?? '').replace(/,/g, '').trim(); if (s === '') return null; const n = Number(s); return Number.isFinite(n) ? n : null };
const fmt = (n, d = 0) => n == null ? '-' : Number(n).toLocaleString('en-US', { maximumFractionDigits: d, minimumFractionDigits: d });

// ---------- CSV ----------
function csvParse(text) {
  text = text.replace(/^﻿/, '');
  const rows = []; let row = [], f = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) { if (c === '"') { if (text[i + 1] === '"') { f += '"'; i++ } else q = false } else f += c }
    else if (c === '"') q = true;
    else if (c === ',') { row.push(f); f = '' }
    else if (c === '\n' || c === '\r') { if (c === '\r' && text[i + 1] === '\n') i++; row.push(f); rows.push(row); row = []; f = '' }
    else f += c;
  }
  if (f !== '' || row.length) { row.push(f); rows.push(row) }
  const header = rows.shift() || [];
  return { header, rows: rows.filter(r => r.some(x => x !== '')).map(r => Object.fromEntries(header.map((h, i) => [h, r[i] ?? '']))) };
}
const csvCell = v => { v = String(v ?? ''); return /[",\n\r]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v };
const csvLine = (header, o) => header.map(h => csvCell(o[h])).join(',');
const csvText = (header, rows) => [header.join(','), ...rows.map(r => csvLine(header, r))].join('\n') + '\n';

// ---------- base64 for UTF-8 text ----------
const b64dec = s => new TextDecoder().decode(Uint8Array.from(atob(s.replace(/\s/g, '')), c => c.charCodeAt(0)));
const b64enc = s => { const b = new TextEncoder().encode(s); let o = ''; for (let i = 0; i < b.length; i += 0x8000) o += String.fromCharCode.apply(null, b.subarray(i, i + 0x8000)); return btoa(o) };

// ---------- state ----------
const S = {
  token: store.get('token'), exp: store.get('exp'),
  data: store.get('data'), loadedAt: store.get('loadedAt'),
  queue: store.get('queue', []), failed: store.get('failed', []),
  loading: false, busy: false, error: '', ver: 0,
};
const persist = () => { store.set('queue', S.queue); store.set('failed', S.failed); store.set('data', S.data); store.set('loadedAt', S.loadedAt) };

// ---------- GitHub ----------
class NetError extends Error { }
async function gh(path, opt = {}) {
  let r;
  try {
    r = await fetch(`https://api.github.com/repos/${CFG.owner}/${CFG.repo}/contents/${path}` + (opt.method ? '' : `?ref=${CFG.branch}`), {
      method: opt.method || 'GET', cache: 'no-store',
      headers: { Authorization: 'Bearer ' + S.token, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28' },
      body: opt.body ? JSON.stringify(opt.body) : undefined,
    });
  } catch (e) { throw new NetError('No connection') }
  const hold = msg => { const e = new Error(msg); e.hold = true; return e }; // fixable: keep the change and retry later
  if (r.status === 401) throw hold('GitHub refused the token (expired or wrong). Open Settings to add a new one.');
  if (r.status === 403 || r.status === 404) throw hold(`GitHub: no access to ${path} (HTTP ${r.status}). The token needs Contents read and write on ${CFG.repo}.`);
  if (r.status === 409 || r.status === 422) { const e = new Error('conflict'); e.conflict = true; throw e }
  if (!r.ok) throw hold(`GitHub had a problem (HTTP ${r.status}). Try again later.`);
  return r.json();
}
async function readText(path) {
  if (DEMO) { const r = await fetch('../' + path, { cache: 'no-store' }); if (!r.ok) throw new Error('Demo: missing ' + path); return { text: await r.text(), sha: null } }
  const j = await gh(path);
  return { text: b64dec(j.content), sha: j.sha };
}

// Load everything, then re-apply saves still waiting on this device so the screen shows them.
async function loadAll() {
  if ((!S.token && !DEMO) || S.loading) return;
  S.loading = true; render();
  const ver = S.ver;
  try {
    const out = { files: {}, json: {} };
    await Promise.all([
      ...Object.entries(FILES).map(async ([k, p]) => { try { out.files[k] = csvParse((await readText(p)).text) } catch (e) { if (!OPTIONAL.includes(k) || e instanceof NetError) throw e; out.files[k] = { header: [], rows: [] } } }),
      ...Object.entries(JSONS).map(async ([k, p]) => { out.json[k] = JSON.parse((await readText(p)).text) }),
    ]);
    // A save finished while loading: what we read may be out of step, so read again
    if (ver !== S.ver || S.busy) { S.loading = false; setTimeout(loadAll, 1500); return }
    S.queue.forEach(op => applyOp(out, op));
    S.data = out; S.loadedAt = Date.now(); S.error = '';
    persist();
    pingSync();
  } catch (e) {
    S.error = e instanceof NetError ? (navigator.onLine ? "Couldn't reach GitHub. Showing the last saved copy." : 'Offline. Showing the last saved copy.') : e.message;
  }
  S.loading = false; render();
}

// Opening the app asks the data repo's sync job to bring in changes from the linked app, then reloads to show them.
let lastPing = store.get('ping', 0);
async function pingSync() {
  if (DEMO || !S.token || Date.now() - lastPing < 15 * 60 * 1000) return;
  lastPing = Date.now(); store.set('ping', lastPing);
  try {
    const r = await fetch(`https://api.github.com/repos/${CFG.owner}/${CFG.repo}/dispatches`, {
      method: 'POST', headers: { Authorization: 'Bearer ' + S.token, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28' },
      body: JSON.stringify({ event_type: 'sync' }),
    });
    if (r.ok) setTimeout(loadAll, 60 * 1000);
  } catch (e) { /* offline: the timed sync catches up */ }
}

// ---------- saving ----------
// op: {id, file (key of FILES), kind: 'append'|'appendRows'|'update'|'removeRows', row | rows | match+set, msg, label}
// removeRows takes away the last row that matches each given row exactly (used by Undo and Remove).
const sameRow = (a, b) => Object.keys(b).every(k => String(a[k] ?? '') === String(b[k] ?? ''));
function dropRows(list, rows) { rows.forEach(x => { for (let i = list.length - 1; i >= 0; i--) if (sameRow(list[i], x)) { list.splice(i, 1); break } }) }
function applyOp(data, op) {
  const t = data.files[op.file]; if (!t) return;
  if (op.kind === 'append') t.rows.push({ ...op.row });
  else if (op.kind === 'appendRows') op.rows.forEach(r => t.rows.push({ ...r }));
  else if (op.kind === 'removeRows') dropRows(t.rows, op.rows);
  else t.rows.forEach(r => { if (Object.entries(op.match).every(([k, v]) => String(r[k]) === String(v))) Object.assign(r, op.set) });
}
function save(op) {
  op = { id: uid(), at: Date.now(), ...op };
  applyOp(S.data, op);
  S.queue.push(op); persist(); render();
  flush();
}
async function sendOp(op) {
  const path = FILES[op.file];
  for (let attempt = 0; attempt < 4; attempt++) {
    const j = await gh(path);
    let text = b64dec(j.content);
    const t = csvParse(text);
    if (op.kind === 'append' || op.kind === 'appendRows') {
      const rows = op.kind === 'append' ? [op.row] : op.rows;
      const miss = [...new Set(rows.flatMap(r => Object.keys(r)))].filter(k => !t.header.includes(k));
      if (miss.length) throw new Error(`${path} has no column ${miss.join(', ')}. Not saved.`);
      // An earlier try may have saved even though the reply was lost: never add it twice
      if (op.tried && text.split(/\r?\n/).includes(csvLine(t.header, rows[rows.length - 1]))) return;
      if (text && !text.endsWith('\n')) text += '\n'; // a file saved by hand may lack the last line break
      text += rows.map(r => csvLine(t.header, r)).join('\n') + '\n';
    } else if (op.kind === 'removeRows') {
      const n = t.rows.length; dropRows(t.rows, op.rows);
      if (n === t.rows.length) return; // already gone
      text = csvText(t.header, t.rows);
    } else {
      let hit = 0;
      t.rows.forEach(r => { if (Object.entries(op.match).every(([k, v]) => String(r[k]) === String(v))) { Object.assign(r, op.set); hit++ } });
      if (!hit) throw new Error(`Couldn't find that row in ${path} any more. Not saved.`);
      text = csvText(t.header, t.rows);
    }
    op.tried = true; persist();
    try {
      await gh(path, { method: 'PUT', body: { message: op.msg + '\n\nSaved from Health Hub', content: b64enc(text), sha: j.sha, branch: CFG.branch } });
      return;
    } catch (e) { if (!e.conflict || attempt === 3) throw e } // someone saved first: reload and redo
  }
}
async function flush() {
  if (S.busy || DEMO || !S.token) { if (DEMO && S.queue.length) { S.queue = []; persist(); render(); toast('Demo mode: not saved to GitHub') } return }
  S.busy = true; render();
  let failed = false;
  while (S.queue.length) {
    if (!navigator.onLine) { toast('Offline: saved on this phone, will send later'); break }
    const op = S.queue[0];
    try { await sendOp(op); S.queue.shift(); S.ver++; persist(); toast(op.label ? op.label + ': saved' : 'Saved') }
    catch (e) {
      if (e instanceof NetError) { toast('No connection. Kept on this phone.'); break }
      if (e.hold) { S.error = e.message; break }
      S.queue.shift(); S.ver++; S.failed.push({ ...op, why: e.message }); persist(); toast(e.message, true); failed = true;
    }
  }
  S.busy = false; render();
  if (failed) loadAll(); // drop the unsaved change from the screen
}
window.addEventListener('online', flush);

let toastTimer;
function toast(msg, bad) { const t = $('#toast'); if (!t) return; t.textContent = msg; t.className = 'show' + (bad ? ' bad' : ''); clearTimeout(toastTimer); toastTimer = setTimeout(() => t.className = '', bad ? 9000 : 4000) }
