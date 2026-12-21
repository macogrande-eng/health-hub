// Warning checks: the same rules as scripts/report.py, read from config/thresholds.json and config/targets.json.
// Levels: urgent = same-day contact, action = this week, info = FYI. Keep in step with report.py.
'use strict';

const FOOD_FIELDS = ['calories', 'protein_g', 'fiber_g', 'sodium_mg', 'sat_fat_g', 'carbs_g'];
const OPEN = ['scheduled', 'due', 'planned', 'open'];

// Totals per day for the food log: {date: {calories,...,items, missing:Set}}
function foodDays(rows) {
  const days = {};
  for (const r of rows) {
    const d = pdate(r.date); if (!d) continue;
    const t = days[d] || (days[d] = Object.fromEntries(FOOD_FIELDS.map(f => [f, 0])));
    t.items = (t.items || 0) + 1; t.missing = t.missing || new Set();
    const mult = num(r.servings) ?? 1;
    for (const f of FOOD_FIELDS) { const v = num(r[f]); if (v == null) t.missing.add(f); else t[f] += v * mult }
  }
  return days;
}

// Labs grouped by test, oldest first: {test: [{date, value, row}]}
function labsByTest(rows, today) {
  const by = {};
  for (const r of rows) {
    const d = pdate(r.date), v = num(r.value);
    if (!d || v == null || d > today) continue;
    (by[r.test.trim()] = by[r.test.trim()] || []).push({ date: d, value: v, row: r });
  }
  Object.values(by).forEach(a => a.sort((x, y) => x.date < y.date ? -1 : 1));
  return by;
}

function runChecks(D, today) {
  const F = { urgent: [], action: [], info: [] };
  const add = (lvl, t) => { if (!F[lvl].includes(t)) F[lvl].push(t) };
  const T = D.json.targets, R = D.json.rules;

  // Bad dates are never silently dropped
  for (const [k, t] of Object.entries(D.files)) for (const r of t.rows) {
    for (const c of ['date', 'opened']) if (r[c] && r[c].trim() && !pdate(r[c])) add('info', `${FILES[k]}: can't read ${c} "${r[c]}" (use YYYY-MM-DD).`);
  }

  const on = k => ((D.json.app || {}).features || {})[k] !== false; // sections switched off in config/app.json

  // Food, last 7 days
  const days = on('food') ? foodDays(D.files.food.rows) : {};
  const week = Object.entries(days).filter(([d]) => daysBetween(d, today) >= 0 && daysBetween(d, today) < 7);
  const sod = T.sodium_mg, prot = T.protein_g;
  if (!on('food')) { /* food section off */ }
  else if (!week.length) add('info', 'No food logged in the last 7 days, so sodium and protein can\'t be checked.');
  else {
    const n = week.length, avg = f => week.reduce((s, [, t]) => s + t[f], 0) / n;
    const flex = week.filter(([, t]) => t.sodium_mg > sod.normal_day_max);
    if (avg('sodium_mg') > sod.weekly_avg_max) add('action', `Sodium average ${fmt(avg('sodium_mg'))} mg is above the ${fmt(sod.weekly_avg_max)} mg weekly target. ${(D.json.app || {}).sodiumNote || ''}`);
    if (flex.length > sod.flex_days_per_week) add('action', `${flex.length} flex days this week (max ${sod.flex_days_per_week}).`);
    week.filter(([, t]) => t.sodium_mg > sod.flex_day_max).forEach(([d, t]) => add('info', `${nice(d)}: sodium ${fmt(t.sodium_mg)} mg, over the ${fmt(sod.flex_day_max)} mg flex-day max.`));
    if (avg('protein_g') > prot.max) add('action', `Protein average ${fmt(avg('protein_g'))} g is above the ${prot.max} g cap.`);
    week.filter(([, t]) => t.protein_g > prot.flag_day_above).forEach(([d, t]) => add('info', `${nice(d)}: protein ${fmt(t.protein_g)} g (cap ${prot.max}).`));
  }

  // Labs: most severe matching threshold per test, plus change rules
  const rank = { urgent: 0, action: 1, info: 2 };
  const by = labsByTest(D.files.labs.rows, today);
  for (const [test, vals] of Object.entries(by)) {
    const { date, value } = vals[vals.length - 1];
    const hits = R.labs.filter(r => r.test === test && (('above' in r && value > r.above) || ('below' in r && value < r.below)));
    if (hits.length) { const r = hits.sort((a, b) => rank[a.level] - rank[b.level])[0]; add(r.level, `${r.message} (${test} ${value} on ${nice(date)})`) }
    if (vals.length >= 2) {
      const p = vals[vals.length - 2];
      for (const r of R.lab_changes.filter(r => r.test === test)) {
        const hit = ('rise_pct' in r && p.value > 0 && (value - p.value) / p.value * 100 > r.rise_pct)
          || ('drop_pct' in r && p.value > 0 && (p.value - value) / p.value * 100 > r.drop_pct)
          || ('drop_abs' in r && p.value - value >= r.drop_abs);
        if (hit) add(r.level, `${r.message} (${test} ${p.value} → ${value})`);
      }
    }
  }

  // Weight and BP
  const V = R.vitals;
  const vit = D.files.vitals.rows.map(r => ({ ...r, d: pdate(r.date) })).filter(r => r.d).sort((a, b) => (a.d + a.time < b.d + b.time ? -1 : 1));
  const w = vit.filter(r => num(r.weight_lb) != null);
  if (w.length) {
    const last = w[w.length - 1], lw = num(last.weight_lb);
    if (daysBetween(last.d, today) <= 7) for (const [key, n] of [['weight_gain_lb_7d', 7], ['weight_gain_lb_3d', 3]]) {
      const win = w.filter(r => r.d >= addDays(last.d, -n) && r.d < last.d).map(r => num(r.weight_lb));
      if (win.length && lw - Math.min(...win) >= V[key].value) { add(V[key].level, `${V[key].message} (+${fmt(lw - Math.min(...win), 1)} lb)`); break }
    }
  }
  const bps = vit.filter(r => num(r.systolic) != null && num(r.diastolic) != null && daysBetween(r.d, today) >= 0 && daysBetween(r.d, today) < 7);
  for (const b of bps) {
    const s = num(b.systolic), di = num(b.diastolic);
    if (s >= V.bp_crisis.systolic || di >= V.bp_crisis.diastolic) add('urgent', `${V.bp_crisis.message} (${s}/${di}, ${nice(b.d)})`);
    else if (s < V.bp_low.systolic) add('action', `${V.bp_low.message} (${s}/${di}, ${nice(b.d)})`);
  }
  if (bps.length >= 3) {
    const sa = bps.reduce((t, b) => t + num(b.systolic), 0) / bps.length, da = bps.reduce((t, b) => t + num(b.diastolic), 0) / bps.length;
    const a = V.bp_avg_7d_above; if (sa > a.systolic || da > a.diastolic) add(a.level, `${a.message} (average ${fmt(sa)}/${fmt(da)})`);
  }

  // Schedule
  for (const r of D.files.appts.rows) {
    const d = pdate(r.date), st = (r.status || '').toLowerCase();
    if (!d || !OPEN.includes(st)) continue;
    if (st !== 'open' && d < today) add('action', `Past date still marked "${r.status}": ${r.item} (${nice(d)}). Done? Mark it in Schedule.`);
  }
  dayLimits(D, today).filter(x => x.alert).forEach(x => add('action', x.text));
  if (on('workouts')) workoutChecks(D, today, add);
  return F;
}

// Workouts: warning signs logged at Finish, next-day soreness, pain pattern, hold cap, progression. Mirrors report.py.
function workoutChecks(D, today, add) {
  const W = (D.json.app || {}).workout || {}, routines = W.routines || {};
  const age = r => daysBetween(pdate(r.date), today);
  const wk = D.files.workouts.rows.filter(r => pdate(r.date) && age(r) >= 0);
  wk.filter(r => (r.symptoms || '').trim() && age(r) <= 1).forEach(r => add('urgent', `${r.symptoms} logged with ${r.session} (${nice(pdate(r.date))}). ${W.symptomNote || 'Get same-day care.'}`));
  wk.filter(r => /sore/i.test(r.next_day || '') && age(r) <= 3).forEach(r => add('action', `${W.soreNote || 'Very sore after a workout: rest today.'} (${r.session}, ${nice(pdate(r.date))})`));
  const pain = {};
  wk.filter(r => (r.pain_area || '').trim() && age(r) < 7).forEach(r => { const p = pain[r.pain_area] || (pain[r.pain_area] = { days: new Set(), worst: 0 }); p.days.add(pdate(r.date)); p.worst = Math.max(p.worst, num(r.pain_0_10) || 0) });
  for (const [area, p] of Object.entries(pain)) add(p.worst >= 7 ? 'action' : 'info', `${area} pain on ${p.days.size} of the last 7 days (worst ${p.worst}/10).`);
  const sets = (D.files.sets || { rows: [] }).rows.filter(r => pdate(r.date) && age(r) >= 0);
  const caps = {}; Object.values(routines).flat().forEach(e => { if (e.maxSec) caps[e.name] = e.maxSec });
  sets.filter(r => caps[r.exercise] && num(r.seconds) > caps[r.exercise] && age(r) < 7).forEach(r => add('info', `${r.exercise}: ${r.seconds} s hold on ${nice(pdate(r.date))}. ${W.holdCapNote || ''}`.trim()));
  const ready = [...new Set(Object.values(routines).flat().filter(e => e.kind === 'reps' || e.kind === 'carry' || e.kind === 'hold').map(e => e.name))].filter(n => readyToProgress(sets, n, today));
  if (ready.length) add('info', `Ready to progress: ${ready.join(', ')}. ${W.progressNote || ''}`.trim());
}

// Plan rule: every set at Easy (6/10 or under) in the last two sessions of an exercise, within two weeks
function readyToProgress(rows, name, day) {
  const mine = rows.filter(r => r.exercise === name && pdate(r.date) && pdate(r.date) <= day);
  const dates = [...new Set(mine.map(r => pdate(r.date)))].sort().slice(-2);
  if (dates.length < 2 || daysBetween(dates[0], day) > 14) return false;
  return dates.every(d => mine.filter(r => pdate(r.date) === d).every(r => num(r.effort) != null && num(r.effort) <= 6));
}

// Limits around appointments (config/app.json dayLimits), for example before a lab draw
function dayLimits(D, day) {
  const out = [];
  for (const r of D.files.appts.rows) {
    const d = pdate(r.date), st = (r.status || '').toLowerCase(); if (!d || st === 'open' || st === 'cancelled') continue;
    const n = daysBetween(day, d);
    for (const l of (D.json.app || {}).dayLimits || []) {
      if (r.kind === l.kind && n <= l.daysBefore && n >= -l.daysAfter && (OPEN.includes(st) || n <= 0)) out.push({ text: `${r.item} (${nice(d).toLowerCase()}): ${l.message}`, alert: !!l.alert && n >= 0 });
    }
  }
  return out;
}
const workoutLimits = (D, day) => dayLimits(D, day).map(x => x.text);

// Food label check (config/app.json labelRules)
function labelCheck(text) {
  return ((S.data.json.app || {}).labelRules || []).filter(r => new RegExp(r.match, 'i').test(String(text || ''))).map(r => r.message);
}
