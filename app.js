// Screens. Each screen is a function returning HTML; render() picks one from the #hash.
'use strict';

const META = { breakfast: 'Breakfast', lunch: 'Lunch', dinner: 'Dinner', snack: 'Snack' };
// Personal wording and rules live in config/app.json in the private data repo. This code is public: keep it generic.
const A = () => (S.data && S.data.json.app) || {};
// Sections switched off in config/app.json features (food, water, workouts). Missing means on. Data files are kept either way.
const ON = k => (A().features || {})[k] !== false;
const OFF_SCREENS = { food: 'food', saved: 'food', water: 'water', move: 'workouts' };
const GENERIC_FLAGS = ['Chest pain or trouble breathing', 'Fainting or sudden confusion', 'Sudden severe headache, weakness or trouble speaking', 'Bleeding that will not stop'];

// ---------- setup link: #t=<token>&e=<expiry YYYY-MM-DD>&g=<Gemini key> ----------
(function setupFromLink() {
  const p = new URLSearchParams(location.hash.slice(1));
  if (p.get('t')) {
    S.token = p.get('t').trim(); store.set('token', S.token);
    if (p.get('e')) { S.exp = p.get('e'); store.set('exp', S.exp) }
    if (p.get('g')) { S.gem = p.get('g').trim(); store.set('gem', S.gem) }
    history.replaceState(null, '', location.pathname + location.search + '#today');
  }
})();

const route = () => (location.hash.slice(1) || 'today').split('/');
const today = () => azNow().date;
const open = s => OPEN.includes(String(s || '').toLowerCase());

// ---------- shared pieces ----------
function totalsFor(day) { return foodDays(S.data.files.food.rows)[day] || Object.fromEntries(FOOD_FIELDS.map(f => [f, 0])) }
function weekSodiumAvg() {
  const days = foodDays(S.data.files.food.rows), t = today();
  const w = Object.entries(days).filter(([d]) => daysBetween(d, t) >= 0 && daysBetween(d, t) < 7);
  return w.length ? w.reduce((s, [, x]) => s + x.sodium_mg, 0) / w.length : null;
}
function barCls(v, max, hard) { return v > hard ? 'bar max' : v > max ? 'bar over' : 'bar' }
function upcoming() {
  const t = today();
  return S.data.files.appts.rows.filter(r => open(r.status) && r.status.toLowerCase() !== 'open' && pdate(r.date) && pdate(r.date) >= t)
    .sort((a, b) => (pdate(a.date) + clock(a.time)).localeCompare(pdate(b.date) + clock(b.time)));
}
function clock(t) { const m = String(t || '').match(/(\d{1,2}):(\d\d)\s*(AM|PM)?/i); if (!m) return '99:99'; let h = +m[1] % 12; if (/pm/i.test(m[3] || '')) h += 12; if (!m[3]) h = +m[1]; return String(h).padStart(2, '0') + ':' + m[2] }
// Notes are written for Claude and sometimes point at repo files; on the phone, drop those sentences.
const clean = t => String(t || '').split(/(?<=\.)\s+/).filter(x => !/(data|knowledge|scripts|config)\//.test(x) && x.trim() !== 'From Life Hub').join(' ');
function backTo(hash, label) { return `<a class="link" href="#${hash}">‹ ${esc(label)}</a>` }
function spark(vals) {
  if (vals.length < 2) return '';
  const ys = vals.map(v => v.value), lo = Math.min(...ys), hi = Math.max(...ys), span = hi - lo || 1;
  const pts = vals.map((v, i) => `${(i / (vals.length - 1)) * 300},${50 - ((v.value - lo) / span) * 44}`).join(' ');
  return `<svg class="spark" viewBox="-4 0 308 56" preserveAspectRatio="none" role="img" aria-label="Trend"><polyline points="${pts}" fill="none" stroke="#3DDC97" stroke-width="2.5" vector-effect="non-scaling-stroke"/></svg>`;
}

// ---------- Today ----------
function scrToday() {
  const D = S.data, t = today(), T = D.json.targets, F = runChecks(D, t);
  const tot = totalsFor(t), sodMax = T.sodium_mg.normal_day_max, left = sodMax - tot.sodium_mg;
  const avg = weekSodiumAvg();
  const openQs = D.files.items.rows.filter(r => (r.status || '').toLowerCase() === 'open').length;
  let banner;
  if (F.urgent.length) banner = `<div class="banner urgent"><span class="dot"></span><span><strong>Same-day contact.</strong><br>${F.urgent.map(esc).join('<br>')}<br><a href="#redflags">Red flags list</a></span></div>`;
  else if (F.action.length) banner = `<div class="banner action"><span class="dot"></span><span><strong>${F.action.length} thing${F.action.length > 1 ? 's' : ''} to handle this week.</strong> Nothing urgent.<br>${F.action.map(esc).join('<br>')}</span></div>`;
  else banner = `<div class="banner ok"><span class="dot"></span><span><strong>Nothing urgent.</strong> <span class="muted">${openQs} question${openQs === 1 ? '' : 's'} waiting on doctors.</span></span></div>`;

  const next = upcoming()[0];
  const lim = workoutLimits(D, t);
  const logBtns = [ON('food') && '<a class="btn primary" href="#food">Log a meal</a>', ON('workouts') && '<a class="btn" href="#move">Log workout</a>',
    '<a class="btn" href="#weight">Log weight</a>', '<a class="btn" href="#bp">Log BP</a>'].filter(Boolean).join('');
  const by = labsByTest(D.files.labs.rows, t);
  const snapCfg = A().snapshot || { title: 'Lab snapshot', tests: [] }, names = A().labNames || {};
  const snap = snapCfg.tests.filter(k => by[k]);
  const lastLab = snap.length ? snap.map(k => by[k][by[k].length - 1].date).sort().pop() : null;
  const w = D.files.vitals.rows.filter(r => num(r.weight_lb) != null && pdate(r.date)).sort((a, b) => (pdate(a.date) + a.time).localeCompare(pdate(b.date) + b.time)).pop();
  const wAge = w ? daysBetween(pdate(w.date), t) : null;

  return `${banner}
  ${ON('food') ? `<a class="card" href="#food">
    <small>Sodium left today</small>
    <p class="big ${left < 0 ? 'warn' : 'good'}">${left < 0 ? fmt(-left) + ' mg over' : fmt(left) + ' mg'}</p>
    <div class="${barCls(tot.sodium_mg, sodMax, T.sodium_mg.flex_day_max)}" role="img" aria-label="${fmt(tot.sodium_mg)} of ${fmt(sodMax)} mg"><div style="width:${Math.min(100, tot.sodium_mg / sodMax * 100)}%"></div></div>
    <div class="chips"><span class="tag green">${fmt(tot.sodium_mg)} of ${fmt(sodMax)} used</span>
      <span class="tag">Week avg ${avg == null ? '-' : fmt(avg)}</span>
      <span class="tag ${tot.protein_g > T.protein_g.max ? 'amber' : ''}">Protein ${fmt(tot.protein_g)} of ${T.protein_g.max} g</span>
      <span class="tag">Fiber ${fmt(tot.fiber_g)} of ${T.fiber_g.min} g</span></div>
    <span class="link">Log food</span>
  </a>` : ''}
  ${ON('water') ? waterCard(t) : ''}
  <div class="grid2">${logBtns}</div>
  ${next ? `<a class="appt" href="#schedule" style="text-decoration:none;color:inherit"><small>${esc(nice(pdate(next.date)))}${next.time ? ' · ' + esc(next.time) : ''}</small>
    <span class="mid">${esc(next.item)}</span><span class="muted">${esc([next.location, clean(next.notes)].filter(Boolean).join(' · '))}</span></a>` : ''}
  ${lim.length ? `<div class="banner action"><span class="dot"></span><span>${lim.map(esc).join('<br>')}</span></div>` : ''}
  ${snap.length ? `<a class="card" href="#labs"><div class="row"><h2>${esc(snapCfg.title)}</h2><small>${esc(nice(lastLab))}</small></div>
    <div class="grid3">${snap.map(k => { const v = by[k][by[k].length - 1]; return `<div><small>${esc(names[k] || k)}</small><div class="mid">${fmt(v.value, v.value < 10 ? 1 : 0)}</div></div>` }).join('')}</div>
    <span class="link">See trends</span></a>` : ''}
  <a class="card" href="#weight"><div class="row"><h2>Weight</h2><small>${w ? esc(nice(pdate(w.date))) : ''}</small></div>
    <p>${w ? `<span class="mid">${esc(w.weight_lb)} lb</span>` : 'Nothing logged yet.'}
    ${wAge != null && wAge > 7 ? `<br><span class="muted">${wAge} days ago. A few times a week helps catch fluid build-up early.</span>` : ''}</p></a>
  ${findingsTodayCard()}
  ${F.info.length ? `<details class="card"><summary><strong>FYI (${F.info.length})</strong> <span class="muted">nothing here needs action</span></summary><ul>${F.info.map(x => `<li>${esc(x)}</li>`).join('')}</ul></details>` : ''}
  <a class="card" href="#redflags"><h2 class="bad">When to get same-day care</h2><span class="muted">${esc(A().redFlagsSummary || '')}</span></a>`;
}

// ---------- Food ----------
function mealNow() { const h = azNow().hour; return h < 10 ? 'breakfast' : h < 15 ? 'lunch' : h < 21 ? 'dinner' : 'snack' }
function recentFoods() {
  const seen = new Map();
  [...S.data.files.food.rows].reverse().forEach(r => { const k = (r.item || '').trim().toLowerCase(); if (k && !seen.has(k)) seen.set(k, r) });
  return [...seen.values()].slice(0, 16);
}
function scrFood() {
  const D = S.data, T = D.json.targets, t = route()[1] && pdate(route()[1]) ? route()[1] : today();
  const items = D.files.food.rows.filter(r => pdate(r.date) === t);
  const tot = totalsFor(t);
  const rec = recentFoods();
  return `<div class="row"><h1>Food</h1><span class="chips"><a class="link" href="#food/${addDays(t, -1)}">‹ ${esc(nice(addDays(t, -1)))}</a>${t < today() ? `<a class="link" href="#food/${addDays(t, 1)}">${esc(nice(addDays(t, 1)))} ›</a>` : ''}</span></div>
  <div class="card"><div class="row"><h2>${esc(nice(t))}</h2><small>${items.length} item${items.length === 1 ? '' : 's'}</small></div>
    ${totalsTable(tot, T)}
    ${items.length ? `<div class="list">${items.map((r, i) => `<div class="li"><span>${esc(r.item)}<small>${esc([META[r.meal] || r.meal, r.servings && r.servings !== '1' ? r.servings + ' servings' : '', r.confidence].filter(Boolean).join(' · '))}</small></span><span class="chips" style="flex:none;align-items:center"><b>${fmt((num(r.sodium_mg) || 0) * (num(r.servings) ?? 1))} mg</b><button class="link" data-act="qDelFood" data-i="${i}" data-date="${t}" aria-label="Remove ${esc(r.item)}">✕</button></span></div>`).join('')}</div>
      <div class="chips">${[...new Set(items.map(r => r.meal))].filter(m => META[m] && items.filter(r => r.meal === m).length).map(m => `<button class="chip" data-act="qSaveMeal" data-meal="${m}" data-date="${t}">☆ Save ${META[m].toLowerCase()} as a meal</button>`).join('')}</div>` : '<p class="muted">Nothing logged for this day.</p>'}
  </div>
  ${quickFoodCard(t)}
  ${aiMealCard(t)}
  <form class="card" data-form="food">
    <h2>Add an item</h2>
    <input type="hidden" name="date" value="${t}">
    ${rec.length ? `<small>Repeat a past item</small><div class="chips">${rec.map((r, i) => `<button type="button" class="chip" data-act="refood" data-i="${i}">${esc(r.item)}</button>`).join('')}</div>` : ''}
    <label>What did you eat?<input name="item" required autocomplete="off" placeholder="e.g. Olé Xtreme Wellness wrap"></label>
    <div class="seg">${Object.entries(META).map(([k, v]) => `<label><input type="radio" name="meal" value="${k}" ${k === mealNow() ? 'checked' : ''}>${v}</label>`).join('')}</div>
    <div class="grid2">
      <label>Servings<input name="servings" inputmode="decimal" value="1"></label>
      <label>Sodium mg (per serving)<input name="sodium_mg" inputmode="decimal" required></label>
      <label>Protein g<input name="protein_g" inputmode="decimal"></label>
      <label>Calories<input name="calories" inputmode="decimal"></label>
      <label>Fiber g<input name="fiber_g" inputmode="decimal"></label>
      <label>Carbs g<input name="carbs_g" inputmode="decimal"></label>
      <label>Sat fat g<input name="sat_fat_g" inputmode="decimal"></label>
      <label>Numbers from<select name="confidence"><option value="label">Label</option><option value="menu">Menu</option><option value="estimate">Estimate</option></select></label>
    </div>
    <div id="foodPreview"></div>
    <button class="btn primary">Save to log</button>
    <p class="muted">Don't know the numbers? Use "Look it up online" above, scan the barcode, or ask Claude.</p>
  </form>
  <form class="card" data-form="label">
    <h2>Check a food label</h2>
    <label>Paste or type the ingredients<textarea name="ing" rows="3"></textarea></label>
    <button class="btn">Check</button><div id="labelOut"></div>
    ${aiLabelPart()}
  </form>`;
}
function totalsTable(tot, T) {
  const rows = [
    ['Sodium', tot.sodium_mg, `${fmt(T.sodium_mg.normal_day_max)} mg`, tot.sodium_mg > T.sodium_mg.normal_day_max],
    ['Protein', tot.protein_g, `${T.protein_g.min}-${T.protein_g.max} g`, tot.protein_g > T.protein_g.max],
    ['Fiber', tot.fiber_g, `${T.fiber_g.min}+ g`, false],
    ['Calories', tot.calories, `${fmt(T.calories.min)}-${fmt(T.calories.max)}`, tot.calories > T.calories.max],
    ['Sat fat', tot.sat_fat_g, `under ${T.sat_fat_g.max} g`, tot.sat_fat_g > T.sat_fat_g.max],
    ['Carbs', tot.carbs_g, `${T.carbs_g.min}-${T.carbs_g.max} g`, tot.carbs_g > T.carbs_g.max],
  ];
  return `<table><tr><th>Today</th><th class="n">Total</th><th class="n">Target</th></tr>${rows.map(([k, v, tg, over]) =>
    `<tr><td>${k}${tot.missing && ['Sodium', 'Protein', 'Fiber', 'Calories', 'Sat fat', 'Carbs'].includes(k) && tot.missing.has({ Sodium: 'sodium_mg', Protein: 'protein_g', Fiber: 'fiber_g', Calories: 'calories', 'Sat fat': 'sat_fat_g', Carbs: 'carbs_g' }[k]) ? '<small> *</small>' : ''}</td><td class="n ${over ? 'warn' : ''}">${fmt(v, k === 'Sat fat' ? 1 : 0)}</td><td class="n muted">${tg}</td></tr>`).join('')}</table>
    ${tot.missing && tot.missing.size ? '<small>* an item had no number for this, so the total is low.</small>' : ''}`;
}
function foodPreview(form) {
  const T = S.data.json.targets, fd = new FormData(form), mult = num(fd.get('servings')) ?? 1;
  const tot = totalsFor(fd.get('date')), sod = tot.sodium_mg + (num(fd.get('sodium_mg')) || 0) * mult, pro = tot.protein_g + (num(fd.get('protein_g')) || 0) * mult;
  const out = [];
  if (sod > T.sodium_mg.flex_day_max) out.push(`<span class="bad">This puts the day at ${fmt(sod)} mg sodium, over the ${fmt(T.sodium_mg.flex_day_max)} mg flex-day max.</span>`);
  else if (sod > T.sodium_mg.normal_day_max) {
    const t = fd.get('date'), days = foodDays(S.data.files.food.rows);
    const flex = Object.entries(days).filter(([d, x]) => d !== t && daysBetween(d, t) >= 0 && daysBetween(d, t) < 7 && x.sodium_mg > T.sodium_mg.normal_day_max).length + 1;
    out.push(`<span class="warn">This puts the day at ${fmt(sod)} mg: flex day ${flex} of ${T.sodium_mg.flex_days_per_week} this week.</span>`);
  } else if (num(fd.get('sodium_mg')) != null) out.push(`After this: ${fmt(sod)} of ${fmt(T.sodium_mg.normal_day_max)} mg sodium.`);
  if (pro > T.protein_g.max) out.push(`<span class="warn">Protein would be ${fmt(pro)} g, over the ${T.protein_g.max} g cap. Swap, don't add.</span>`);
  $('#foodPreview').innerHTML = out.length ? `<p>${out.join('<br>')}</p>` : '';
}

// ---------- Labs ----------
function scrLabs() {
  const t = today(), by = labsByTest(S.data.files.labs.rows, t), test = route()[1] && decodeURIComponent(route()[1]);
  if (test && by[test]) {
    const v = by[test], unit = v[v.length - 1].row.unit;
    return `${backTo('labs', 'Labs')}<h1>${esc(test)}</h1>
    <div class="card">${spark(v)}<table><tr><th>Date</th><th class="n">Value</th><th>Flag</th></tr>${[...v].reverse().map(x =>
      `<tr><td>${esc(nice(x.date))}</td><td class="n">${esc(x.row.value)} ${esc(unit)}</td><td>${esc(x.row.flag)}</td></tr>`).join('')}</table>
    ${v[v.length - 1].row.ref_low || v[v.length - 1].row.ref_high ? `<small>Lab range: ${esc(v[v.length - 1].row.ref_low || '…')} to ${esc(v[v.length - 1].row.ref_high || '…')} ${esc(unit)}</small>` : ''}</div>`;
  }
  const key = A().keyLabs || [], names = A().labNames || {};
  const keys = key.filter(k => by[k]), others = Object.keys(by).filter(k => !key.includes(k)).sort();
  const missing = (A().labsWanted || []).filter(k => !by[k]);
  const tile = k => { const v = by[k], l = v[v.length - 1], p = v[v.length - 2];
    const ch = p && p.value ? `${((l.value - p.value) / p.value * 100).toFixed(0)}%` : '';
    const sp = v.length > 1 ? spark(v.slice(-12)).replace('class="spark"', 'class="spark" style="width:100%;height:48px"') : '';
    const bar = l.row.flag === 'H' ? '#E5484D' : l.row.flag === 'L' ? '#3B82F6' : '#3DDC97';
    return `<a href="#labs/${encodeURIComponent(k)}" class="card" style="color:inherit;text-decoration:none;margin:0;padding:10px;border-left:5px solid ${bar}"><small>${esc(names[k] || k)}</small><div><strong>${esc(l.row.value)}</strong> <small>${esc(l.row.unit)}${l.row.flag ? ' · ' + ({ H: 'high', L: 'low' }[l.row.flag] || esc(l.row.flag)) : ''}</small></div><small class="muted">${esc(nice(l.date))}${ch ? ' · ' + (ch.startsWith('-') ? ch : '+' + ch) + ' vs previous' : ''}</small>${sp}</a>`; };
  const line = k => { const v = by[k], l = v[v.length - 1], p = v[v.length - 2];
    const ch = p && p.value ? `${((l.value - p.value) / p.value * 100).toFixed(0)}%` : '';
    return `<a class="li" href="#labs/${encodeURIComponent(k)}" style="color:inherit;text-decoration:none"><span>${esc(names[k] || k)}<small>${esc(nice(l.date))}${ch ? ' · ' + (ch.startsWith('-') ? ch : '+' + ch) + ' vs previous' : ''}</small></span>${v.length > 1 ? spark(v.slice(-8)).replace('class="spark"', 'class="spark" style="width:90px;height:28px;flex:none"') : ''}<b class="${l.row.flag ? 'warn' : ''}">${esc(l.row.value)} <small>${esc(l.row.unit)}${l.row.flag ? ' · ' + ({ H: 'high', L: 'low' }[l.row.flag] || esc(l.row.flag)) : ''}</small></b></a>` };
  return `<div class="row"><h1>Labs</h1><a class="btn small" href="#labadd">Add results</a></div>
  <div class="card"><h3>${esc(A().labsTitle || 'Key labs')}</h3><div style="display:grid;grid-template-columns:1fr 1fr;gap:8px">${keys.map(tile).join('')}</div><small class="muted"><span style="color:#E5484D">■</span> high · <span style="color:#3DDC97">■</span> in range · <span style="color:#3B82F6">■</span> low (per the lab's own range)</small>
    ${missing.length ? `<small>Not on file yet: ${missing.map(esc).join(', ')}.</small>` : ''}</div>
  ${others.length ? `<details class="card"><summary><strong>All other tests (${others.length})</strong></summary><div class="list">${others.map(line).join('')}</div></details>` : ''}
  <p class="muted">Add results from a photo or PDF of the report, or type them in. Every value is checked before saving.</p>`;
}
function scrLabAdd() {
  const tests = [...new Set(S.data.files.labs.rows.map(r => r.test))].sort();
  return `${backTo('labs', 'Labs')}<h1>Add lab results</h1>
  <a class="card" href="#upload"><h2>Read a lab report</h2><p class="muted">From a PDF or photos of the report. Scan reports and visit notes work too. Every value is checked before saving.</p></a>
  <form class="card" data-form="lab"><h2>Type one in</h2>
    <label>Date of the draw<input type="date" name="date" required value="${today()}" max="${today()}"></label>
    <label>Test<input name="test" list="tests" required autocomplete="off"></label><datalist id="tests">${tests.map(t => `<option value="${esc(t)}">`).join('')}</datalist>
    <div class="grid2"><label>Value<input name="value" inputmode="decimal" required></label><label>Unit<input name="unit"></label></div>
    <div class="grid2"><label>Lab range low<input name="ref_low" inputmode="decimal"></label><label>Lab range high<input name="ref_high" inputmode="decimal"></label></div>
    <label>Lab<input name="lab" placeholder="Name of the lab"></label>
    <div id="labCheck" class="muted"></div>
    <label style="flex-direction:row;align-items:center;gap:8px;color:#E8ECF1"><input type="checkbox" name="ok" required style="width:auto"> I checked these against the report</label>
    <button class="btn primary">Save result</button>
  </form>`;
}

// ---------- Workouts ----------
// A session is built from a routine in config/app.json, logged set by set, and kept on this device until Finish.
const WK = () => A().workout || { liftDays: 3, minutes: 150, restSec: 75, easy: 'Walk', routines: {}, week: {} };
const EFFORT = [['6', 'Easy'], ['7', 'Right'], ['8', 'Hard']];
const effortWord = v => (EFFORT.find(x => x[0] === String(v)) || [, v ? v + '/10' : ''])[1];
const setRows = () => (S.data.files.sets || { rows: [] }).rows;
let SES = store.get('session');
const saveSes = () => store.set('session', SES);

function nextLift() {
  const lifts = WK().lifts || ['Lift A', 'Lift B'];
  const last = S.data.files.workouts.rows.filter(r => lifts.includes(r.session) && pdate(r.date)).sort((a, b) => pdate(a.date).localeCompare(pdate(b.date))).pop();
  return last ? lifts[(lifts.indexOf(last.session) + 1) % lifts.length] : lifts[0];
}
function planFor(day) {
  const dow = new Date(dnum(day) * 864e5).toLocaleDateString('en-US', { weekday: 'short', timeZone: 'UTC' });
  const p = (WK().week || {})[dow];
  return p === 'Lift' ? nextLift() : p || '';
}
// The sets from the last time this exercise was done, in order
function lastSets(name) {
  const rows = setRows().filter(r => r.exercise === name && pdate(r.date));
  if (!rows.length) return [];
  const d = rows.map(r => pdate(r.date)).sort().pop();
  return rows.filter(r => pdate(r.date) === d).sort((a, b) => num(a.set) - num(b.set));
}
const setText = r => r.seconds ? `${r.seconds}s${r.load_lb ? ' @' + r.load_lb : ''}` : `${r.load_lb ? r.load_lb + '×' : r.band ? r.band + ' ' : ''}${r.reps || ''}`;

function startSession(name) {
  let list = (WK().routines || {})[name];
  if (!list) list = [{ name, kind: 'walk', minutes: 20 }];
  SES = {
    session: name, date: today(), started: Date.now(),
    ex: list.map(e => {
      const prev = lastSets(e.name), one = e.kind === 'walk' || e.kind === 'done';
      const n = one ? 1 : Math.max(prev.length, e.sets || 3);
      return { ...e, prev, effort: '', sets: Array.from({ length: n }, () => ({ done: false, reps: '', lb: '', band: '', sec: '', min: '', brisk: '', hr: '' })) };
    }),
  };
  saveSes();
}
// What a blank box falls back to: last time's value, else the plan's
function hint(e, j, f) {
  const p = e.prev[j] || e.prev[e.prev.length - 1] || {};
  if (f === 'reps') return p.reps || e.reps || '';
  if (f === 'lb') return p.load_lb || (e.lb != null ? e.lb : '');
  if (f === 'band') return p.band || '';
  if (f === 'sec') return p.seconds || e.seconds || '';
  if (f === 'min') return e.minutes || '';
  return '';
}
function exCard(e, i) {
  const w = WK(), inp = (j, f, label, mode = 'numeric') => `<input aria-label="${label}" data-ex="${i}" data-set="${j}" data-f="${f}" inputmode="${mode}" value="${esc(e.sets[j][f])}" placeholder="${esc(hint(e, j, f) || (f === 'band' ? 'color' : ''))}">`;
  const ready = e.kind !== 'walk' && e.kind !== 'done' && readyToProgress(setRows(), e.name, today());
  const effort = e.kind === 'walk' ? '' : `<div class="seg">${EFFORT.map(([v, l]) => `<button type="button" class="chip${e.effort === v ? ' on' : ''}" data-act="wkEffort" data-ex="${i}" data-v="${v}">${l}</button>`).join('')}</div>`;
  const head = `<div class="row"><h2>${esc(e.name)}</h2>${ready ? '<span class="tag green">Ready to progress</span>' : ''}</div>
    ${ready ? `<small>${esc(w.progressNote || '')}</small>` : ''}
    ${e.prev.length && e.kind !== 'done' && e.kind !== 'walk' ? `<small>Last time (${esc(nice(pdate(e.prev[0].date)))}): ${e.prev.map(setText).map(esc).join(', ')}${e.prev[0].effort ? ' · ' + esc(effortWord(e.prev[0].effort)) : ''}</small>` : ''}`;
  if (e.kind === 'walk') {
    const s = e.sets[0];
    return `<div class="card">${head}<div class="grid3"><label>Minutes${inp(0, 'min', 'Minutes')}</label><label>Avg heart rate${inp(0, 'hr', 'Average heart rate')}</label>
      <label class="check"><input type="checkbox" data-ex="${i}" data-set="0" data-f="brisk" ${s.brisk ? 'checked' : ''}> Brisk</label></div></div>`;
  }
  if (e.kind === 'done') {
    return `<div class="card">${head}<button type="button" class="btn ${e.sets[0].done ? 'primary' : ''}" data-act="wkSet" data-ex="${i}" data-set="0">${e.sets[0].done ? '✓ Done' : 'Mark done'}</button>${e.sets[0].done ? effort : ''}</div>`;
  }
  const cols = e.kind === 'hold' ? [['sec', 'Seconds']] : e.kind === 'carry' ? [['sec', 'Seconds'], ['lb', 'lb']] : [['reps', 'Reps'], e.load === 'band' ? ['band', 'Band', 'text'] : e.load === 'body' ? null : ['lb', 'lb']].filter(Boolean);
  const over = e.maxSec && e.sets.some(s => num(s.sec) > e.maxSec);
  return `<div class="card">${head}
    <div class="sets" style="grid-template-columns:28px repeat(${cols.length},minmax(0,1fr)) 48px"><small>Set</small>${cols.map(c => `<small>${c[1]}</small>`).join('')}<small></small>
    ${e.sets.map((s, j) => `<b class="${s.done ? 'good' : ''}">${j + 1}</b>${cols.map(c => inp(j, c[0], `Set ${j + 1} ${c[1]}`, c[2] || 'numeric')).join('')}<button type="button" class="tick${s.done ? ' on' : ''}" data-act="wkSet" data-ex="${i}" data-set="${j}" aria-label="Set ${j + 1} done">✓</button>`).join('')}</div>
    ${over ? `<p class="warn">${esc(w.holdCapNote || 'Check with your care team before longer holds.')}</p>` : ''}
    <button type="button" class="link" data-act="wkAddSet" data-ex="${i}" style="align-self:flex-start">+ Add set</button>
    ${e.sets.some(s => s.done) ? effort : ''}</div>`;
}
function scrSession() {
  const s = SES, w = WK(), lim = workoutLimits(S.data, today());
  const mins = Math.max(1, Math.round((Date.now() - s.started) / 60000));
  const easyOnly = lim.length && s.session !== w.easy && !/walk/i.test(s.session);
  return `<h1>${esc(s.session)}</h1>
  ${lim.length ? `<div class="banner action"><span class="dot"></span><span>${lim.map(esc).join('<br>')}${easyOnly ? '<br><strong>Today calls for walking only.</strong>' : ''}</span></div>` : ''}
  <p class="muted">${esc(w.breath || 'Exhale on effort. Never hold your breath.')}</p>
  ${s.ex.map(exCard).join('')}
  <form class="card" data-form="finish">
    <h2>Finish</h2>
    <div class="grid2"><label>Minutes<input name="duration_min" inputmode="numeric" value="${mins}" required></label><label>Date<input type="date" name="date" value="${esc(s.date)}" max="${today()}"></label></div>
    <label>Anything hurt?</label>
    <div class="seg"><label><input type="radio" name="pain_area" value="" checked>No</label>${(w.painAreas || ['Back', 'Knee', 'Shoulder', 'Other']).map(a => `<label><input type="radio" name="pain_area" value="${esc(a)}">${esc(a)}</label>`).join('')}</div>
    <label>How bad, 0-10<input name="pain_0_10" inputmode="numeric" placeholder="Only if something hurt"></label>
    <label>During or after, did you have any of these?</label>
    <div class="seg">${(w.symptoms || ['Chest pain', 'Unusual shortness of breath', 'Dizziness']).map(x => `<label><input type="checkbox" name="symptoms" value="${esc(x)}">${esc(x)}</label>`).join('')}</div>
    <div class="seg"><label><input type="checkbox" name="hot" value="y">Hot out (95°F+)</label></div>
    <label>Notes<input name="notes" placeholder="Swaps, how it felt"></label>
    <button class="btn primary">Save session</button>
  </form>
  <button class="btn" data-act="wkDiscard">Discard this session</button>`;
}

function scrMove() {
  if (SES) return scrSession();
  const D = S.data, t = today(), w = WK(), lim = workoutLimits(D, t);
  const rows = D.files.workouts.rows.filter(r => pdate(r.date)).sort((a, b) => pdate(b.date).localeCompare(pdate(a.date)));
  const week = rows.filter(r => daysBetween(pdate(r.date), t) >= 0 && daysBetween(pdate(r.date), t) < 7);
  const lifts = week.filter(r => /lift/i.test(r.session)).length, mins = week.reduce((s, r) => s + (num(r.duration_min) || 0), 0);
  const plan = planFor(t), pick = lim.length && !/walk|rest/i.test(plan) ? w.easy : plan;
  const choices = [...Object.keys(w.routines || {}), 'Other'];
  const sum = store.get('wkSummary');
  const ydayLift = rows.find(r => /lift/i.test(r.session) && daysBetween(pdate(r.date), t) === 1 && !r.next_day);
  const rhr = D.files.vitals.rows.filter(r => r.source === 'watch resting' && num(r.heart_rate) != null && pdate(r.date)).sort((a, b) => pdate(a.date).localeCompare(pdate(b.date)));
  return `<h1>Workouts</h1>
  ${lim.length ? `<div class="banner action"><span class="dot"></span><span>${lim.map(esc).join('<br>')}</span></div>` : ''}
  ${sum && sum.date === t ? `<div class="banner ${sum.urgent ? 'urgent' : 'ok'}"><span class="dot"></span><span>${sum.urgent ? `<strong>${esc(sum.urgent)}</strong> <a href="#redflags">Red flags list</a><br>` : ''}${sum.lines.map(esc).join('<br>')}</span><button class="link" data-act="wkHideSum" aria-label="Hide">✕</button></div>` : ''}
  ${ydayLift ? `<div class="card"><h2>How do you feel after yesterday's ${esc(ydayLift.session)}?</h2><div class="grid2"><button class="btn" data-act="wkNextDay" data-v="normal" data-date="${esc(ydayLift.date)}" data-s="${esc(ydayLift.session)}">Normal</button><button class="btn" data-act="wkNextDay" data-v="very sore" data-date="${esc(ydayLift.date)}" data-s="${esc(ydayLift.session)}">Very sore</button></div></div>` : ''}
  <div class="card"><h3>Today's plan</h3><p class="mid">${esc(pick || 'Nothing planned')}${pick !== plan && plan ? ` <small>instead of ${esc(plan)}</small>` : ''}</p>
    ${pick && pick !== 'Rest' ? `<button class="btn primary" data-act="wkStart" data-s="${esc(pick)}">Start ${esc(pick)}</button>` : ''}
    <div class="chips">${choices.filter(c => c !== pick).map(c => `<button class="chip" data-act="wkStart" data-s="${esc(c)}">${esc(c)}</button>`).join('')}</div></div>
  <div class="card"><h3>Last 7 days</h3><div class="grid2"><div><small>Lift days</small><div class="mid">${lifts} <small>of ${w.liftDays}</small></div></div><div><small>Active minutes</small><div class="mid">${fmt(mins)} <small>of ${w.minutes}+</small></div></div></div></div>
  <form class="card" data-form="rhr"><h3>Resting heart rate</h3><small>Once a week, from Samsung Health. It should drift down as you get fitter.${rhr.length ? ` Last: ${esc(rhr[rhr.length - 1].heart_rate)} (${esc(nice(pdate(rhr[rhr.length - 1].date)))}).` : ''}</small>
    ${spark(rhr.slice(-12).map(r => ({ value: num(r.heart_rate) })))}
    <div class="grid2"><input name="hr" inputmode="numeric" aria-label="Resting heart rate" placeholder="bpm" required><button class="btn">Save</button></div></form>
  <div class="card"><h3>Recent</h3>${rows.length ? `<div class="list">${rows.slice(0, 10).map(r => `<div class="li"><span>${esc(r.session)}<small>${esc(nice(pdate(r.date)))}${r.pain_area ? ' · ' + esc(r.pain_area) + ' pain ' + esc(r.pain_0_10) : ''}${r.next_day === 'very sore' ? ' · very sore next day' : ''}${r.notes ? ' · ' + esc(r.notes) : ''}</small></span><b>${esc(r.duration_min)} min${r.rpe ? ' · ' + esc(effortWord(r.rpe)) : ''}</b></div>`).join('')}</div>` : '<p class="muted">No sessions logged yet.</p>'}</div>`;
}

// Rest timer: starts when a set is ticked. Lives outside #main so re-drawing the screen doesn't reset it.
let REST = null;
function restTick() {
  const el = $('#rest'); if (!el) return;
  if (!REST) { el.className = ''; return }
  const left = Math.ceil((REST.end - Date.now()) / 1000);
  if (left <= 0) {
    if (!REST.buzzed) { REST.buzzed = true; if (navigator.vibrate) navigator.vibrate([200, 100, 200]) }
    el.querySelector('span').textContent = 'Rest over: next set';
    if (left < -4) { REST = null; el.className = '' }
    return;
  }
  el.className = 'show';
  el.querySelector('span').textContent = `Rest ${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')} · ${WK().breath || 'Exhale on effort'}`;
}
function startRest() {
  if (!$('#rest')) { const d = document.createElement('div'); d.id = 'rest'; d.innerHTML = '<span></span><button class="chip" data-act="wkRestAdd">+15s</button><button class="chip" data-act="wkRestSkip">Skip</button>'; document.body.appendChild(d) }
  REST = { end: Date.now() + (WK().restSec || 75) * 1000 };
  restTick();
}
setInterval(restTick, 1000);

function wkAction(a, b) {
  if (a === 'wkStart') {
    let s = b.dataset.s;
    if (s === 'Other') { s = (prompt('What did you do? (for example: bike, yoga, gym)') || '').trim(); if (!s) return }
    startSession(s); render(); window.scrollTo(0, 0);
  } else if (a === 'wkSet') {
    const e = SES.ex[+b.dataset.ex], j = +b.dataset.set, s = e.sets[j];
    if (!s.done) ['reps', 'lb', 'band', 'sec'].forEach(f => { if (s[f] === '') s[f] = String(hint(e, j, f)) });
    s.done = !s.done; saveSes();
    if (s.done && e.kind !== 'done') startRest();
    render();
  } else if (a === 'wkAddSet') {
    const e = SES.ex[+b.dataset.ex]; e.sets.push({ done: false, reps: '', lb: '', band: '', sec: '', min: '', brisk: '', hr: '' }); saveSes(); render();
  } else if (a === 'wkEffort') { SES.ex[+b.dataset.ex].effort = b.dataset.v; saveSes(); render() }
  else if (a === 'wkDiscard') { if (confirm('Discard this session? Nothing has been saved yet.')) { SES = null; saveSes(); REST = null; render() } }
  else if (a === 'wkRestAdd') { if (REST) REST.end += 15000; restTick() }
  else if (a === 'wkRestSkip') { REST = null; restTick() }
  else if (a === 'wkHideSum') { store.set('wkSummary', null); render() }
  else if (a === 'wkNextDay') {
    const v = b.dataset.v;
    save({ file: 'workouts', kind: 'update', match: { date: b.dataset.date, session: b.dataset.s }, set: { next_day: v }, msg: `log: next-day check ${b.dataset.date}`, label: v === 'normal' ? 'Noted' : 'Very sore noted' });
    if (v !== 'normal') store.set('wkSummary', { date: today(), lines: [WK().soreNote || 'Rest or walk easy today.'] });
    render();
  }
}
document.addEventListener('input', e => {
  const x = e.target; if (x.dataset.ex == null || !SES) return;
  const s = SES.ex[+x.dataset.ex].sets[+x.dataset.set];
  s[x.dataset.f] = x.type === 'checkbox' ? (x.checked ? 'y' : '') : x.value.trim();
  saveSes();
});

function finishSession(fd, f) {
  const s = SES, date = fd.date || s.date, w = WK();
  const n = x => { const v = num(x); return v == null ? '' : String(v) };
  const sets = [];
  for (const e of s.ex) {
    if (e.kind === 'walk') continue;
    e.sets.filter(x => x.done).forEach((x, k) => sets.push({ date, session: s.session, exercise: e.name, set: String(k + 1),
      reps: e.kind === 'reps' ? n(x.reps) : '', load_lb: e.load === 'band' ? '' : n(x.lb), band: e.load === 'band' ? x.band : '', seconds: n(x.sec), effort: e.effort }));
  }
  const walk = s.ex.find(e => e.kind === 'walk'), ws = walk ? walk.sets[0] : {};
  if (!sets.length && !num(ws.min) && !num(fd.duration_min)) return toast('Tick at least one set, or enter minutes.', true);
  const efforts = s.ex.map(e => num(e.effort)).filter(v => v != null);
  const symptoms = [...f.querySelectorAll('input[name=symptoms]:checked')].map(x => x.value);
  const dur = Math.max(num(fd.duration_min) || 0, num(ws.min) || 0);
  const row = { date, session: s.session, duration_min: dur ? String(dur) : '', rpe: efforts.length ? String(Math.max(...efforts)) : '', sandbag_lb: '',
    brisk: ws.brisk || '', avg_hr: n(ws.hr), pain_area: fd.pain_area || '', pain_0_10: fd.pain_area ? n(fd.pain_0_10) : '', symptoms: symptoms.join('; '), hot: fd.hot || '', next_day: '', notes: (fd.notes || '').trim() };
  if (walk && num(ws.min) && !/min/.test(row.notes)) row.notes = [`walk ${n(ws.min)} min`, row.notes].filter(Boolean).join('; ');
  // What went up since last time, worked out before the new sets are added
  const lines = [];
  for (const e of s.ex) {
    const mine = sets.filter(x => x.exercise === e.name); if (!mine.length || !e.prev.length || e.kind === 'done') continue;
    const best = r => [num(r.load_lb) || 0, num(r.reps) || num(r.seconds) || 0];
    const [nl, nr] = mine.map(best).sort((a, b) => b[0] - a[0] || b[1] - a[1])[0], [pl, pr] = e.prev.map(best).sort((a, b) => b[0] - a[0] || b[1] - a[1])[0];
    if (nl > pl || (nl === pl && nr > pr)) lines.push(`${e.name}: ${nl ? nl + ' lb × ' : ''}${nr}${e.kind === 'reps' ? '' : 's'}, up from ${pl ? pl + ' lb × ' : ''}${pr}.`);
  }
  if (sets.length) save({ file: 'sets', kind: 'appendRows', rows: sets, msg: `log: sets ${s.session} ${date}`, label: `${sets.length} sets` });
  save({ file: 'workouts', kind: 'append', row, msg: `log: workout ${date}`, label: s.session });
  const all = setRows();
  const ready = [...new Set(sets.map(x => x.exercise))].filter(x => readyToProgress(all, x, date));
  if (ready.length) lines.push(`Ready to progress: ${ready.join(', ')}. ${w.progressNote || ''}`);
  if (row.hot) lines.push(w.hotNote || 'Hot out: drink water.');
  lines.push(`Saved ${s.session}: ${row.duration_min} min${sets.length ? `, ${sets.length} sets` : ''}. Next: ${planFor(addDays(today(), 1)) || 'rest'} tomorrow.`);
  store.set('wkSummary', { date: today(), urgent: symptoms.length ? `${symptoms.join(', ')}: ${w.symptomNote || 'get same-day care.'}` : '', lines });
  SES = null; saveSes(); REST = null; restTick();
  render(); window.scrollTo(0, 0);
}

// ---------- Weight and BP ----------
function scrWeight() {
  const rows = S.data.files.vitals.rows.filter(r => num(r.weight_lb) != null && pdate(r.date)).sort((a, b) => (pdate(a.date) + a.time).localeCompare(pdate(b.date) + b.time));
  return `${backTo('today', 'Today')}<h1>Weight</h1>
  <form class="card" data-form="weight"><label>Weight (lb), same scale, morning, after the bathroom<input name="w" inputmode="decimal" required autofocus></label><label>Note<input name="notes" placeholder="Optional"></label><button class="btn primary">Save weight</button></form>
  <div class="card">${spark(rows.slice(-30).map(r => ({ value: num(r.weight_lb) })))}<div class="list">${[...rows].reverse().slice(0, 10).map(r => `<div class="li"><span>${esc(nice(pdate(r.date)))}<small>${esc(r.time || '')} ${esc(r.notes || '')}</small></span><b>${esc(r.weight_lb)} lb</b></div>`).join('') || '<p class="muted">None yet.</p>'}</div></div>`;
}
function scrBp() {
  const rows = S.data.files.vitals.rows.filter(r => num(r.systolic) != null && pdate(r.date)).sort((a, b) => (pdate(b.date) + b.time).localeCompare(pdate(a.date) + a.time));
  return `${backTo('today', 'Today')}<h1>Blood pressure</h1>
  <form class="card" data-form="bp"><p class="muted">Sit 5 minutes, back supported, arm at heart level, no talking.</p>
    <div class="grid3"><label>Top<input name="s" inputmode="numeric" required></label><label>Bottom<input name="d" inputmode="numeric" required></label><label>Pulse<input name="hr" inputmode="numeric"></label></div>
    <label>Note<input name="notes" placeholder="Optional, e.g. dizzy, after walk"></label><button class="btn primary">Save reading</button><div id="bpOut"></div></form>
  <div class="card"><div class="list">${rows.slice(0, 10).map(r => `<div class="li"><span>${esc(nice(pdate(r.date)))}<small>${esc(r.time || '')} ${esc(r.notes || '')}</small></span><b>${esc(r.systolic)}/${esc(r.diastolic)}${r.heart_rate ? ' · ' + esc(r.heart_rate) : ''}</b></div>`).join('') || `<p class="muted">None yet. ${esc(A().bpNote || '')}</p>`}</div></div>`;
}

// ---------- Records ----------
function scrMore() {
  const q = S.data.files.items.rows.filter(r => (r.status || '').toLowerCase() === 'open').length;
  return `<h1>Records</h1>
  <a class="btn primary" href="#upload">Add a document (lab, scan or visit note)</a>
  <div class="list card">
    <a class="li" href="#health" style="color:inherit;text-decoration:none"><span><strong>My health</strong><small>Conditions, medicines, every result, care team</small></span><b>›</b></a>
    <a class="li" href="#findings" style="color:inherit;text-decoration:none"><span><strong>New findings</strong><small>New results explained in plain words</small></span><b class="${fNew().length ? 'good' : ''}">${fNew().length ? fNew().length + ' new' : ''} ›</b></a>
    <a class="li" href="#schedule" style="color:inherit;text-decoration:none"><span>Appointments and orders</span><b>${upcoming().length} coming ›</b></a>
    <a class="li" href="#questions" style="color:inherit;text-decoration:none"><span>Questions for doctors and to-dos</span><b>${q} open ›</b></a>
    <a class="li" href="#talk" style="color:inherit;text-decoration:none"><span><strong>Talk to my doctor</strong><small>Questions for each provider</small></span><b>›</b></a>
    <a class="li" href="#imaging" style="color:inherit;text-decoration:none"><span>Scans and X-rays</span><b>${(S.data.files.imaging?.rows || []).length} ›</b></a>
    <a class="li" href="#visits" style="color:inherit;text-decoration:none"><span>Visit notes</span><b>${(S.data.files.visits?.rows || []).length} ›</b></a>
    <a class="li" href="#profile" style="color:inherit;text-decoration:none"><span>Allergies, meds and care team</span><b>›</b></a>
    <a class="li" href="#redflags" style="color:inherit;text-decoration:none"><span>When to get same-day care</span><b>›</b></a>
    <a class="li" href="#weight" style="color:inherit;text-decoration:none"><span>Weight history</span><b>›</b></a>
    <a class="li" href="#bp" style="color:inherit;text-decoration:none"><span>BP history</span><b>›</b></a>
    <a class="li" href="#settings" style="color:inherit;text-decoration:none"><span>Settings and sync</span><b>›</b></a>
  </div>
  ${aiChatCard()}
  <div class="card"><h2>Ask Claude</h2><p class="muted">${ON('food') ? 'Meal estimates and label photos are on the Food tab, lab' : 'Lab'} reports, scan reports and visit notes under Records › Add a document. For "can I order this?", recipes and workouts, use the Claude app: Code › health-assistant. It logs to the same files you see here.</p>
    <a class="btn" href="https://claude.ai/code" target="_blank" rel="noopener">Open Claude</a></div>`;
}
function scrSchedule() {
  const t = today(), rows = S.data.files.appts.rows.filter(r => open(r.status));
  const orders = rows.filter(r => r.status.toLowerCase() === 'open'), past = rows.filter(r => r.status.toLowerCase() !== 'open' && pdate(r.date) && pdate(r.date) < t);
  const card = r => `<div class="li"><span><strong>${esc(r.item)}</strong><small>${esc(nice(pdate(r.date)))}${r.time ? ' · ' + esc(r.time) : ''}${r.location ? ' · ' + esc(r.location) : ''}</small>${clean(r.notes) ? `<small>${esc(clean(r.notes))}</small>` : ''}</span>
    <button class="btn small" data-act="apptDone" data-date="${esc(r.date)}" data-item="${esc(r.item)}">Done</button></div>`;
  return `${backTo('more', 'Records')}<h1>Appointments</h1>
  ${past.length ? `<div class="card"><h3 class="warn">Date passed: done?</h3><div class="list">${past.map(card).join('')}</div></div>` : ''}
  <div class="card"><h3>Coming up</h3><div class="list">${upcoming().map(card).join('') || '<p class="muted">Nothing scheduled.</p>'}</div></div>
  ${orders.length ? `<div class="card"><h3>Open orders (no date yet)</h3><div class="list">${orders.map(card).join('')}</div></div>` : ''}
  <div class="row"><a class="btn" href="#upload">From a screenshot</a><a class="btn" href="${esc(LIFE_HUB)}" target="_blank" rel="noopener">Open Life Hub</a></div>
  <p class="muted">Add or change appointments in Life Hub with the category Medical. They show up here within a few minutes of opening this app.</p>`;
}
function scrTalk() {
  const t = A().doctorTalk || {};
  const provs = t.providers || [];
  const openItems = S.data.files.items.rows.filter(r => (r.status || '').toLowerCase() === 'open');
  return `${backTo('more', 'Records')}<h1>Talk to my doctor</h1>
  <p class="muted">Questions for each provider, from your latest labs and history. Updated ${esc(nice(pdate(t.updated || '')))}. Tick items off as you go; ticks reset when you leave the page.</p>
  ${(() => { const a = fRows().filter(r => r.level === 'ask' && (r.status || 'new') !== 'seen'); return a.length ? `<div class="card"><h3>From your new findings</h3><div class="list">${a.map(r => `<label class="li" style="align-items:flex-start"><input type="checkbox" style="margin-top:4px"><span>${esc(r.title)}${r.next_step ? `<small>${esc(r.next_step)}</small>` : ''}</span></label>`).join('')}</div></div>` : ''; })()}
  ${provs.map(p => `<details class="card"><summary><strong>${esc(p.name)}</strong> <small class="muted">${esc(p.role || '')}</small></summary><div class="list">${[...(p.items || []), ...openItems.filter(r => p.match && new RegExp(p.match, 'i').test(r.owner || '')).map(r => r.item)].map(q => { const m = String(q).match(/^(.{1,90}?[.?:])\s+(.*)$/s); const head = m ? m[1] : String(q).slice(0, 90); const rest = m ? m[2] : (String(q).length > 90 ? String(q).slice(90) : ''); return `<label class="li" style="align-items:flex-start"><input type="checkbox" style="margin-top:4px"><span><strong>${esc(head)}</strong>${rest ? `<small>${esc(rest)}</small>` : ''}</span></label>`; }).join('')}</div></details>`).join('') || '<p class="muted">Nothing here yet.</p>'}`;
}
function scrQuestions() {
  const rows = S.data.files.items.rows.filter(r => (r.status || '').toLowerCase() === 'open');
  const groups = {}; rows.forEach(r => (groups[r.owner || 'Other'] = groups[r.owner || 'Other'] || []).push(r));
  return `${backTo('more', 'Records')}<h1>Questions and to-dos</h1>
  ${Object.entries(groups).map(([o, list]) => `<details class="card"><summary><strong>${esc(o)}</strong> · ${list.length} open</summary><div class="list">${list.map(r => `<div class="li"><span>${esc(r.item)}${clean(r.notes) ? `<small>${esc(clean(r.notes))}</small>` : ''}</span><button class="btn small" data-act="closeItem" data-id="${esc(r.id)}">Answered</button></div>`).join('')}</div></details>`).join('') || '<p class="muted">Nothing open.</p>'}`;
}
function scrProfile() {
  const P = S.data.files.profile.rows, meds = S.data.files.meds.rows.filter(r => (r.status || '').toLowerCase() === 'active');
  const get = f => P.find(r => r.field === f);
  const top = ['Allergies', 'Do not give'].map(get).filter(Boolean);
  return `${backTo('more', 'Records')}<h1>Allergies, meds and care team</h1>
  <div class="card" style="border-color:#5A2A3A">${top.map(r => `<h3 class="bad">${esc(r.field)}</h3><p><strong>${esc(r.value)}</strong></p>${r.notes ? `<small>${esc(r.notes)}</small>` : ''}`).join('')}</div>
  <div class="card"><h3>Current medicines</h3><div class="list">${meds.map(r => `<div class="li"><span>${esc(r.name)}<small>${esc(r.purpose)}</small></span><b>${esc([r.dose, r.frequency].filter(Boolean).join(' · '))}</b></div>`).join('')}</div></div>
  <div class="card"><div class="list">${P.filter(r => !['Allergies', 'Do not give'].includes(r.field)).map(r => `<div class="li"><span>${esc(r.field)}<small>${esc(r.value)}</small></span></div>`).join('')}</div></div>
  <p class="muted">Show this screen to any new provider or ER.</p>`;
}
function scrImaging() {
  const rows = [...(S.data.files.imaging?.rows || [])].sort((a, b) => (pdate(b.date) || '').localeCompare(pdate(a.date) || ''));
  return `${backTo('more', 'Records')}<h1>Scans and X-rays</h1>
  ${rows.map(r => `<details class="card"><summary><strong>${esc(r.exam)}</strong><br><small>${esc(nice(pdate(r.date)))}${r.facility ? ' · ' + esc(r.facility) : ''}</small><p><b>${esc(r.result)}</b></p></summary>
    ${r.impression ? `<h3>Impression</h3><p>${esc(r.impression)}</p>` : ''}${r.findings ? `<h3>Findings</h3><p class="muted">${esc(r.findings)}</p>` : ''}
    <small>${[r.ordered_by && 'Ordered by ' + r.ordered_by, r.read_by && 'Read by ' + r.read_by, clean(r.notes)].filter(Boolean).map(esc).join(' · ')}</small>
    <div class="chips">${fRows().some(f => f.source === 'imaging' && pdate(f.date) === pdate(r.date) && sameText(f.ref, r.exam)) ? '<a class="btn small" href="#findings">Plain-words explanation</a>' : ''}${/^knowledge\//.test(r.source) ? `<button class="btn small" data-act="hxOpen" data-p="${esc(r.source)}">Original report</button>` : ''}</div></details>`).join('') || '<p class="muted">None on file yet.</p>'}
  <p class="muted">Full reports are kept with your records. Tap a scan to see the details.</p>`;
}
function scrRedFlags() {
  return `${backTo('today', 'Today')}<h1>Get same-day care</h1>
  <div class="card" style="border-color:#5A2A3A"><p><strong>Call 911 if it's severe.</strong> ${esc(A().careContact || 'Otherwise get same-day care.')}</p><ul class="flags">${(A().redFlags || GENERIC_FLAGS).map(f => `<li>${esc(f)}</li>`).join('')}</ul>
  <a class="btn" href="tel:911" style="border-color:#5A2A3A;color:#FF8FAE">Call 911</a></div>
  <p class="muted">Everything else can wait for a message or the next visit.</p>`;
}
function scrSettings() {
  const left = S.exp ? daysBetween(today(), S.exp) : null;
  return `${backTo('more', 'Records')}<h1>Settings</h1>
  <div class="card"><h2>GitHub access on this device</h2>
    <p class="muted">${S.token ? 'Connected' + (S.exp ? ` · token expires ${esc(nice(S.exp))}${left != null && left <= 14 ? ' (<span class="warn">soon</span>)' : ''}` : '') : 'Not connected.'}${DEMO ? ' · DEMO MODE (reads local files, saves nothing)' : ''}</p>
    <form data-form="token"><label>Token (fine-grained: Contents read and write on ${esc(CFG.repo)} only)<input name="t" type="password" autocomplete="off" placeholder="github_pat_…"></label>
    <label>Expires<input name="e" type="date" value="${esc(S.exp || '')}"></label><button class="btn primary">Save on this device</button></form>
    ${S.token ? '<button class="btn" data-act="forget">Remove token from this device</button>' : ''}</div>
  ${aiSettingsCard()}
  <div class="card"><h2>Sync</h2><p class="muted">Last loaded ${S.loadedAt ? new Date(S.loadedAt).toLocaleString('en-US', { timeZone: CFG.tz }) : 'never'}. ${S.queue.length} waiting to send.</p>
    <button class="btn" data-act="reload">Reload from GitHub</button>
    ${S.failed.length ? `<h3 class="bad">Not saved</h3><div class="list">${S.failed.map((f, i) => `<div class="li"><span>${esc(f.label || f.msg)}<small>${esc(f.why)}</small></span><button class="btn small" data-act="dropFailed" data-i="${i}">Dismiss</button></div>`).join('')}</div>` : ''}</div>
  <p class="muted">Health Hub reads and writes the private ${esc(CFG.repo)} repo directly. Nothing is stored anywhere else except a copy on this device for offline use. Life Hub and the shared page sync automatically, usually within a few minutes.</p>`;
}
function scrSetup() {
  return `<div class="card"><h2>Connect Health Hub</h2>
  <p class="muted">Open your setup link on this device, or paste a token below. Make one at github.com › Settings › Developer settings › Fine-grained tokens: only the <strong>${esc(CFG.repo)}</strong> repo, permission <strong>Contents: Read and write</strong>.</p>
  <form data-form="token"><label>Token<input name="t" type="password" autocomplete="off" required></label><label>Expires<input name="e" type="date"></label><button class="btn primary">Connect</button></form></div>`;
}

// ---------- render ----------
const SCREENS = { saved: scrSaved, water: scrWater, today: scrToday, food: scrFood, labs: scrLabs, labadd: scrLabAdd, move: scrMove, weight: scrWeight, bp: scrBp, more: scrMore,
  schedule: scrSchedule, imaging: scrImaging, health: scrHealth, findings: scrFindings, upload: scrUpload, visits: scrVisits, questions: scrQuestions, talk: scrTalk, profile: scrProfile, redflags: scrRedFlags, settings: scrSettings };
const TAB = { health: 'more', findings: 'more', saved: 'food', water: 'today', labadd: 'labs', upload: 'more', visits: 'more', weight: 'more', bp: 'more', schedule: 'more', imaging: 'more', questions: 'more', talk: 'more', profile: 'more', redflags: 'more', settings: 'more' };
let lastRoute = '';
function render() {
  const r = route()[0], now = azNow();
  $('#date').textContent = new Date().toLocaleDateString('en-US', { timeZone: CFG.tz, weekday: 'long', month: 'short', day: 'numeric' });
  document.querySelectorAll('nav a').forEach(a => { a.classList.toggle('on', a.dataset.tab === (TAB[r] || r)); a.hidden = !!(S.data && OFF_SCREENS[a.dataset.tab] && !ON(OFF_SCREENS[a.dataset.tab])) });
  const st = $('#status');
  st.className = S.error ? 'err' : '';
  st.textContent = S.error || (S.busy ? 'Saving…' : S.loading && !S.data ? 'Loading your data…' : S.queue.length ? `${S.queue.length} change(s) waiting to send` : '');
  const m = $('#main');
  // Don't redraw over a form someone is typing in
  if (m.contains(document.activeElement) && /INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName) && lastRoute === location.hash) return;
  if (!S.token && !DEMO) { m.innerHTML = r === 'redflags' ? scrRedFlags() : scrSetup(); lastRoute = location.hash; return }
  if (!S.data) { m.innerHTML = r === 'redflags' ? scrRedFlags() : r === 'settings' ? scrSettings() : '<p class="muted">Loading…</p>'; return }
  try { m.innerHTML = (OFF_SCREENS[r] && !ON(OFF_SCREENS[r]) ? scrToday : SCREENS[r] || scrToday)(); aiAfterRender(); quickAfterRender() } catch (e) { m.innerHTML = `<div class="card"><p class="bad">This screen hit a problem: ${esc(e.message)}</p><a class="btn" href="#today">Back to Today</a></div>`; console.error(e) }
  if (lastRoute !== location.hash) window.scrollTo(0, 0);
  lastRoute = location.hash;
}
window.addEventListener('hashchange', () => { lastRoute = ''; render() });

// ---------- actions ----------
document.addEventListener('click', e => {
  const b = e.target.closest('[data-act]'); if (!b) return;
  const a = b.dataset.act;
  if (a.startsWith('wk')) return wkAction(a, b);
  if (a.startsWith('ai')) return aiAction(a, b);
  if (a.startsWith('doc')) return docAction(a, b);
  if (a.startsWith('hx')) return hxAction(a, b);
  if (/^q[A-Z]/.test(a)) return quickAction(a, b);
  if (a === 'refood') {
    const r = recentFoods()[+b.dataset.i], f = b.closest('form');
    ['item', 'servings', 'calories', 'protein_g', 'fiber_g', 'sodium_mg', 'sat_fat_g', 'carbs_g'].forEach(k => f.elements.namedItem(k).value = k === 'servings' ? (r.servings || '1') : r[k] || '');
    if (['label', 'menu', 'estimate'].includes(r.confidence)) f.elements.confidence.value = r.confidence;
    foodPreview(f);
  } else if (a === 'apptDone') {
    save({ file: 'appts', kind: 'update', match: { date: b.dataset.date, item: b.dataset.item }, set: { status: 'done' }, msg: `appointments: done ${b.dataset.item}`, label: 'Marked done' });
  } else if (a === 'closeItem') {
    const note = prompt('What was the answer or outcome? (saved with the question)'); if (note == null) return;
    const r = S.data.files.items.rows.find(x => x.id === b.dataset.id);
    save({ file: 'items', kind: 'update', match: { id: b.dataset.id }, set: { status: 'closed', notes: `${r.notes ? r.notes + ' | ' : ''}Closed ${today()}: ${note.trim() || 'answered'}` }, msg: `open-items: close #${b.dataset.id}`, label: 'Closed' });
  } else if (a === 'reload') { loadAll() }
  else if (a === 'forget') { if (confirm('Remove the GitHub token, Gemini key and all saved data from this device?' + (S.queue.length ? ` ${S.queue.length} change(s) not sent yet will be lost.` : ''))) { ['token', 'exp', 'gem', 'data', 'loadedAt', 'queue', 'failed'].forEach(k => store.set(k, null)); S.gem = null; S.token = S.exp = S.data = S.loadedAt = null; S.queue = []; S.failed = []; render() } }
  else if (a === 'dropFailed') { S.failed.splice(+b.dataset.i, 1); persist(); render() }
});
document.addEventListener('input', e => {
  const f = e.target.closest('form'); if (!f) return;
  if (f.dataset.form === 'food') foodPreview(f);
  if (f.dataset.form === 'lab') {
    const fd = new FormData(f), last = S.data.files.labs.rows.filter(r => r.test === fd.get('test')).pop();
    if (e.target.name === 'test' && last && !f.elements.unit.value) { f.elements.unit.value = last.unit; f.elements.ref_low.value = last.ref_low; f.elements.ref_high.value = last.ref_high }
    $('#labCheck').textContent = fd.get('test') && fd.get('value') ? `Reads as: ${fd.get('test')} ${fd.get('value')} ${f.elements.unit.value} on ${nice(fd.get('date'))}.${last ? ` Last time: ${last.value} ${last.unit} (${nice(pdate(last.date))}).` : ' New test name: check the spelling matches the report.'}` : '';
  }
});
document.addEventListener('submit', e => {
  const f = e.target, k = f.dataset.form; if (!k) return; e.preventDefault();
  if (document.activeElement) document.activeElement.blur();
  const fd = Object.fromEntries(new FormData(f)), now = azNow();
  const n = x => { const v = num(x); return v == null ? '' : String(v) };
  if (k.startsWith('ai')) return aiSubmit(k, f, fd);
  if (k.startsWith('doc')) return docSubmit(k, f, fd);
  if (/^q(water|drink|code)$/.test(k)) return quickSubmit(k, f, fd);
  if (k === 'token') {
    const t = (fd.t || '').trim(); if (t) { S.token = t; store.set('token', t) }
    S.exp = fd.e || null; store.set('exp', S.exp); S.error = ''; toast('Saved on this device'); location.hash = '#today'; loadAll(); return;
  }
  if (k === 'label') { const bad = labelCheck(fd.ing); $('#labelOut').innerHTML = !fd.ing.trim() ? '' : bad.length ? `<p class="warn">${bad.map(esc).join('<br>')}</p>` : '<p class="good">Nothing on your avoid list found. Still check sodium and protein per serving.</p>'; return }
  if (k === 'food') {
    if (num(fd.sodium_mg) == null) return toast('Sodium is needed: it is the number that matters most.', true);
    const row = { date: fd.date, time: fd.date === now.date ? now.time : '', meal: fd.meal, item: fd.item.trim(), servings: n(fd.servings) || '1',
      calories: n(fd.calories), protein_g: n(fd.protein_g), fiber_g: n(fd.fiber_g), sodium_mg: n(fd.sodium_mg), sat_fat_g: n(fd.sat_fat_g), carbs_g: n(fd.carbs_g),
      confidence: fd.confidence, source: 'Health Hub app', notes: '' };
    logRows('food', [row], `log: ${fd.meal} ${fd.date}`, row.item);
    return;
  }
  if (k === 'weight') {
    const w = num(fd.w); if (w == null || w < 100 || w > 400) return toast(`${fd.w} lb looks wrong; not saved.`, true);
    save({ file: 'vitals', kind: 'append', row: { date: now.date, time: now.time, weight_lb: String(w), source: 'scale', notes: fd.notes || '' }, msg: `log: weight ${now.date}`, label: `Weight ${w} lb` });
    const F = runChecks(S.data, now.date); [...F.urgent, ...F.action].filter(x => /Weight up/.test(x)).forEach(x => setTimeout(() => toast(x, true), 1500));
    return;
  }
  if (k === 'bp') {
    const s = num(fd.s), d = num(fd.d);
    if (s == null || d == null || s < 60 || s > 260 || d < 30 || d > 160 || s <= d) return toast(`${fd.s}/${fd.d} looks wrong; not saved.`, true);
    save({ file: 'vitals', kind: 'append', row: { date: now.date, time: now.time, systolic: String(s), diastolic: String(d), heart_rate: n(fd.hr), source: 'home cuff', notes: fd.notes || '' }, msg: `log: bp ${now.date}`, label: `BP ${s}/${d}` });
    setTimeout(() => { const o = $('#bpOut'); if (!o) return;
      o.innerHTML = s >= 180 || d >= 120 ? '<div class="banner urgent"><span class="dot"></span><span><strong>180/120 or higher.</strong> Sit 5 minutes and recheck. If still high: same-day care. Call 911 with headache, chest pain, vision change or weakness.</span></div>'
        : s < 90 ? `<div class="banner action"><span class="dot"></span><span><strong>Under 90.</strong> ${esc(A().bpLowNote || 'If dizzy, lie down and contact your care team.')}</span></div>` : '' }, 50);
    return;
  }
  if (k === 'finish') return finishSession(fd, f);
  if (k === 'rhr') {
    const h = num(fd.hr); if (h == null || h < 30 || h > 130) return toast(`${fd.hr} looks wrong; not saved.`, true);
    save({ file: 'vitals', kind: 'append', row: { date: now.date, time: now.time, heart_rate: String(h), source: 'watch resting', notes: '' }, msg: `log: resting HR ${now.date}`, label: `Resting HR ${h}` });
    return;
  }
  if (k === 'lab') {
    if (num(fd.value) == null) return toast('Value must be a number. For results like "negative", ask Claude to add it.', true);
    const row = { date: fd.date, test: fd.test.trim(), value: fd.value.trim(), unit: fd.unit.trim(), ref_low: fd.ref_low, ref_high: fd.ref_high, flag: '',
      lab: fd.lab, ordered_by: '', source: 'Health Hub app (typed)', notes: '' };
    const v = num(row.value); if (row.ref_high && v > num(row.ref_high)) row.flag = 'H'; else if (row.ref_low && v < num(row.ref_low)) row.flag = 'L';
    save({ file: 'labs', kind: 'append', row, msg: `labs: ${row.test} ${row.date}`, label: row.test });
    location.hash = '#labs';
  }
});

// ---------- start ----------
document.addEventListener('visibilitychange', () => { if (!document.hidden && Date.now() - (S.loadedAt || 0) > 5 * 60 * 1000) loadAll() });
if ('serviceWorker' in navigator && !DEMO) navigator.serviceWorker.register('sw.js').catch(() => { });
render(); loadAll(); flush();
