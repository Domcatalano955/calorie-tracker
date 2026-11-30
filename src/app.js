import {
  MEALS, ACTIVITY, RATES, MACRO_PRESETS, calorieGoal, macroGrams, entryNutrients, unitsFor, per100g, perServing,
  dayTotals, sumNutrients, weightTrend,
} from './nutrition.js';
import { todayKey, addDays, formatDay, formatShortDate, isDateKey } from './dates.js';
import {
  load, save, getDay, addEntry, replaceEntry, removeEntry, findEntry, copyMeal, rememberFood, recentFoods,
  findFoodByBarcode, setWeight, exportBackup, importBackup, newId,
} from './store.js';
import { lookupBarcode, searchFoods } from './off.js';
import { weightChartSvg } from './chart.js';
import { cameraAvailable, startScanner } from './scanner.js';

const app = document.getElementById('app');
let state = load();

// Session-only memory (not saved).
const sessionFoods = new Map();
let lastSearch = { query: '', results: [], loading: false, error: '' };
let scan = { stop: null, status: '', message: '', barcode: '' };
let rangeDays = 30;
let flash = '';
let renderedDay = '';

// ---------- helpers ----------

function persist() {
  save(state);
}

function esc(value) {
  return String(value ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
}

function fmt(n, digits = 0) {
  return Number(n).toLocaleString('en-AU', { maximumFractionDigits: digits, minimumFractionDigits: 0 });
}

function num(value) {
  if (value === null || value === undefined || String(value).trim() === '') return null;
  const n = Number(String(value).replace(',', '.'));
  return Number.isFinite(n) ? n : null;
}

function route() {
  const hash = location.hash.replace(/^#/, '') || '/today';
  const [path, query = ''] = hash.split('?');
  return { path, params: Object.fromEntries(new URLSearchParams(query)) };
}

function href(path, params = {}) {
  const query = new URLSearchParams(Object.entries(params).filter(([, v]) => v !== undefined && v !== null && v !== '')).toString();
  return `#${path}${query ? `?${query}` : ''}`;
}

function go(path, params) {
  const target = href(path, params);
  if (location.hash === target) render();
  else location.hash = target;
}

function dateParam(params) {
  return isDateKey(params.date) ? params.date : todayKey();
}

function mealParam(params) {
  return MEALS.some((m) => m.id === params.meal) ? params.meal : 'breakfast';
}

function mealLabel(id) {
  return MEALS.find((m) => m.id === id)?.label ?? 'Meal';
}

function amountLabel(entry) {
  if (entry.unit === 'g') return `${fmt(entry.amount, 1)} g`;
  if (entry.unit === 'serving') {
    const count = fmt(entry.amount, 2);
    if (entry.servingLabel && entry.amount === 1) return entry.servingLabel;
    return entry.servingLabel ? `${count} × ${entry.servingLabel}` : `${count} serving${entry.amount === 1 ? '' : 's'}`;
  }
  return '';
}

function findFood(id) {
  return state.foods[id] ?? sessionFoods.get(id) ?? null;
}

function macroLine(n) {
  return `P ${fmt(n.p, 1)} g · C ${fmt(n.c, 1)} g · F ${fmt(n.f, 1)} g`;
}

function stopScanner() {
  if (scan.stop) {
    scan.stop();
    scan.stop = null;
  }
}

// ---------- views ----------

function tabBar(active) {
  const tab = (path, label, icon) =>
    `<a href="#${path}" class="${active === path ? 'active' : ''}" ${active === path ? 'aria-current="page"' : ''}><span aria-hidden="true">${icon}</span>${label}</a>`;
  return `<nav class="tabbar">${tab('/today', 'Diary', '◎')}${tab('/progress', 'Progress', '↗')}${tab('/goals', 'Goals', '⚙')}</nav>`;
}

function ring(eaten, goal) {
  const r = 52;
  const c = 2 * Math.PI * r;
  const frac = goal > 0 ? Math.min(eaten / goal, 1) : 0;
  const over = eaten > goal;
  const left = Math.round(goal - eaten);
  return `<svg class="ring ${over ? 'over' : ''}" viewBox="0 0 120 120" aria-hidden="true">
      <circle class="ring-bg" cx="60" cy="60" r="${r}"/>
      ${frac > 0 ? `<circle class="ring-fg" cx="60" cy="60" r="${r}" stroke-dasharray="${(frac * c).toFixed(1)} ${c.toFixed(1)}" transform="rotate(-90 60 60)"/>` : ''}
      <text x="60" y="58" class="ring-num">${fmt(Math.abs(left))}</text>
      <text x="60" y="78" class="ring-label">${over ? 'kcal over' : 'kcal left'}</text>
    </svg>`;
}

function macroBar(label, value, target, cls) {
  const pct = target > 0 ? Math.min((value / target) * 100, 100) : 0;
  return `<div class="macro ${cls}">
      <div class="macro-head"><span>${label}</span><span>${fmt(value)} / ${fmt(target)} g</span></div>
      <div class="bar"><div style="width:${pct.toFixed(1)}%"></div></div>
    </div>`;
}

function todayView(params) {
  const date = dateParam(params);
  const day = getDay(state, date);
  const yesterday = getDay(state, addDays(date, -1));
  const totals = dayTotals(day);
  const goal = state.goals.kcal;
  const targets = macroGrams(state.goals);

  const meals = MEALS.map((meal) => {
    const entries = day[meal.id] ?? [];
    const subtotal = sumNutrients(entries).kcal;
    const items = entries
      .map((e) => {
        const body = `<span class="entry-name">${esc(e.name)}</span><small>${esc([e.brand, amountLabel(e)].filter(Boolean).join(' · '))}</small>`;
        const main = e.foodId && findFood(e.foodId)
          ? `<a class="entry-main" href="${href('/food', { date, meal: meal.id, id: e.foodId, entry: e.id })}">${body}</a>`
          : `<div class="entry-main">${body}</div>`;
        return `<li>${main}<span class="entry-kcal">${fmt(e.kcal)}</span>
          <button class="icon-btn" data-action="remove-entry" data-meal="${meal.id}" data-entry="${esc(e.id)}" aria-label="Remove ${esc(e.name)}">×</button></li>`;
      })
      .join('');
    const canCopy = entries.length === 0 && (yesterday[meal.id] ?? []).length > 0;
    return `<section class="card meal">
        <div class="meal-head"><h2>${meal.label}</h2><span>${fmt(subtotal)} kcal</span></div>
        ${items ? `<ul class="entries">${items}</ul>` : ''}
        <div class="meal-actions">
          <a class="btn small" href="${href('/add', { date, meal: meal.id })}">+ Add food</a>
          ${canCopy ? `<button class="btn small ghost" data-action="copy-yesterday" data-meal="${meal.id}">Copy yesterday's ${meal.label.toLowerCase()}</button>` : ''}
        </div>
      </section>`;
  }).join('');

  return `<header class="topbar">
      <button class="icon-btn" data-action="day" data-date="${addDays(date, -1)}" aria-label="Previous day">‹</button>
      <button class="title-btn" data-action="day" data-date="${todayKey()}">${formatDay(date)}</button>
      <button class="icon-btn" data-action="day" data-date="${addDays(date, 1)}" aria-label="Next day">›</button>
    </header>
    <main>
      ${flash ? `<p class="flash">${esc(flash)}</p>` : ''}
      <section class="card summary">
        ${ring(totals.kcal, goal)}
        <div class="equation">
          <div><b>${fmt(goal)}</b><small>Goal</small></div><span>−</span>
          <div><b>${fmt(totals.kcal)}</b><small>Food</small></div><span>=</span>
          <div><b class="${totals.kcal > goal ? 'over-text' : ''}">${fmt(goal - totals.kcal)}</b><small>Remaining</small></div>
        </div>
        ${macroBar('Protein', totals.p, targets.p, 'protein')}
        ${macroBar('Carbs', totals.c, targets.c, 'carbs')}
        ${macroBar('Fat', totals.f, targets.f, 'fat')}
      </section>
      ${meals}
    </main>
    ${tabBar('/today')}`;
}

function foodRow(food, date, meal) {
  const base = per100g(food);
  const serving = perServing(food);
  const info = base ? `${fmt(base.kcal)} kcal per 100 g` : serving ? `${fmt(serving.kcal)} kcal per serving` : '';
  return `<li><a class="entry-main" href="${href('/food', { date, meal, id: food.id })}">
      <span class="entry-name">${esc(food.name)}</span>
      <small>${esc([food.brand, info].filter(Boolean).join(' · '))}${food.australian ? ' · <span class="tag">AU</span>' : ''}</small>
    </a></li>`;
}

function addView(params) {
  const date = dateParam(params);
  const meal = mealParam(params);
  const tab = ['search', 'scan', 'quick', 'new'].includes(params.tab) ? params.tab : 'search';
  const tabs = [
    ['search', 'Search'],
    ['scan', 'Scan'],
    ['quick', 'Quick add'],
    ['new', 'New food'],
  ]
    .map(([id, label]) => `<a href="${href('/add', { date, meal, tab: id })}" class="${tab === id ? 'active' : ''}">${label}</a>`)
    .join('');

  let body = '';
  if (tab === 'search') {
    const recents = recentFoods(state);
    let results = '';
    if (lastSearch.loading) results = `<p class="muted center">Searching…</p>`;
    else if (lastSearch.error) results = `<p class="error">${esc(lastSearch.error)}</p>`;
    else if (lastSearch.query && lastSearch.results.length === 0) {
      results = `<p class="muted center">No foods found for “${esc(lastSearch.query)}”.<br>Try fewer words, or use <a href="${href('/add', { date, meal, tab: 'quick' })}">Quick add</a> or <a href="${href('/add', { date, meal, tab: 'new' })}">New food</a>.</p>`;
    } else if (lastSearch.results.length) {
      results = `<ul class="entries list">${lastSearch.results.map((f) => foodRow(f, date, meal)).join('')}</ul>`;
    }
    body = `<form class="search" data-form="search">
        <input type="search" name="q" placeholder="e.g. weet-bix, banana, Tim Tam" value="${esc(lastSearch.query)}" enterkeyhint="search" autocomplete="off">
        <button class="btn" ${lastSearch.loading ? 'disabled' : ''}>Search</button>
      </form>
      ${results}
      ${!lastSearch.query && recents.length ? `<h3 class="section-title">Recent foods</h3><ul class="entries list">${recents.map((f) => foodRow(f, date, meal)).join('')}</ul>` : ''}
      ${!lastSearch.query && !recents.length ? `<p class="muted center">Search the Open Food Facts database, or scan a barcode.</p>` : ''}`;
  } else if (tab === 'scan') {
    const camera = cameraAvailable();
    body = `${camera
        ? `<div class="scanner ${scan.status === 'scanning' ? 'live' : ''}"><video id="scan-video" playsinline muted></video><div class="scan-frame"></div></div>
           ${scan.status === 'scanning'
             ? `<button class="btn ghost wide" data-action="stop-scan">Stop camera</button>`
             : `<button class="btn wide" data-action="start-scan">Start camera</button>`}`
        : `<p class="muted center">The camera needs the secure (https) version of this app.</p>`}
      ${scan.message ? `<div class="notice">${scan.message}</div>` : ''}
      <form class="search" data-form="barcode">
        <input name="barcode" inputmode="numeric" pattern="[0-9]*" placeholder="Or type the barcode number" autocomplete="off">
        <button class="btn">Look up</button>
      </form>`;
  } else if (tab === 'quick') {
    body = `<form class="form" data-form="quick">
        <label>Name <input name="name" placeholder="Quick add" autocomplete="off"></label>
        <label>Calories (kcal) <input name="kcal" inputmode="decimal" required></label>
        <div class="row3">
          <label>Protein g <input name="p" inputmode="decimal"></label>
          <label>Carbs g <input name="c" inputmode="decimal"></label>
          <label>Fat g <input name="f" inputmode="decimal"></label>
        </div>
        <button class="btn wide">Add to ${mealLabel(meal)}</button>
      </form>`;
  } else {
    body = `<form class="form" data-form="newfood">
        <label>Food name <input name="name" required autocomplete="off"></label>
        <label>Brand (optional) <input name="brand" autocomplete="off"></label>
        <label>Barcode (optional) <input name="barcode" inputmode="numeric" value="${esc(params.barcode ?? '')}" autocomplete="off"></label>
        <label>Nutrition values are for
          <select name="basis"><option value="serving">one serving</option><option value="100g">100 g</option></select>
        </label>
        <div class="row2">
          <label>Serving name <input name="servingLabel" placeholder="e.g. 1 slice"></label>
          <label>Serving weight g <input name="servingGrams" inputmode="decimal" placeholder="optional"></label>
        </div>
        <label>Calories (kcal) <input name="kcal" inputmode="decimal" required></label>
        <div class="row3">
          <label>Protein g <input name="p" inputmode="decimal"></label>
          <label>Carbs g <input name="c" inputmode="decimal"></label>
          <label>Fat g <input name="f" inputmode="decimal"></label>
        </div>
        <button class="btn wide">Save food</button>
      </form>`;
  }

  return `<header class="topbar">
      <a class="back" href="${href('/today', { date })}">‹ Diary</a>
      <h1>Add to ${mealLabel(meal)}</h1><span></span>
    </header>
    <nav class="tabs">${tabs}</nav>
    <main>${body}</main>
    ${tabBar('/today')}`;
}

function foodView(params) {
  const date = dateParam(params);
  const meal = mealParam(params);
  const food = findFood(params.id);
  const entry = params.entry ? findEntry(state, date, meal, params.entry) : null;
  const back = entry ? href('/today', { date }) : href('/add', { date, meal });
  if (!food) {
    return `<header class="topbar"><a class="back" href="${back}">‹ Back</a><h1>Food</h1><span></span></header>
      <main><p class="muted center">This food is no longer available. Search for it again.</p></main>${tabBar('/today')}`;
  }
  const units = unitsFor(food);
  const unit = entry && units.includes(entry.unit) ? entry.unit : units[0];
  const amount = entry ? entry.amount : unit === 'serving' ? 1 : 100;
  const unitOptions = units
    .map((u) => `<option value="${u}" ${u === unit ? 'selected' : ''}>${u === 'g' ? 'grams' : esc(`serving${food.serving?.label ? ` (${food.serving.label})` : ''}`)}</option>`)
    .join('');
  const mealOptions = MEALS.map((m) => `<option value="${m.id}" ${m.id === meal ? 'selected' : ''}>${m.label}</option>`).join('');
  const base = per100g(food);

  return `<header class="topbar"><a class="back" href="${back}">‹ Back</a><h1>${entry ? 'Edit entry' : 'Add food'}</h1><span></span></header>
    <main>
      <section class="card">
        <h2 class="food-name">${esc(food.name)}</h2>
        ${food.brand ? `<p class="muted">${esc(food.brand)}</p>` : ''}
        <form class="form" data-form="food">
          <div class="row2">
            <label>Amount <input name="amount" inputmode="decimal" value="${esc(amount)}" required></label>
            <label>Unit <select name="unit">${unitOptions}</select></label>
          </div>
          <label>Meal <select name="meal">${mealOptions}</select></label>
          <div class="preview" id="preview"></div>
          <button class="btn wide">${entry ? 'Save' : `Add to diary`}</button>
          ${entry ? `<button type="button" class="btn ghost wide danger" data-action="delete-entry">Remove from diary</button>` : ''}
        </form>
        ${base ? `<p class="muted small">Per 100 g: ${fmt(base.kcal)} kcal · ${macroLine(base)}</p>` : ''}
        ${food.source === 'off' ? `<p class="muted small">Nutrition from <a href="https://world.openfoodfacts.org/product/${esc(food.barcode)}" target="_blank" rel="noopener">Open Food Facts</a>. Check the label if it looks wrong.</p>` : ''}
      </section>
    </main>
    ${tabBar('/today')}`;
}

function progressView() {
  const today = todayKey();
  const trend = weightTrend(state.weights);
  const latest = trend.at(-1);
  const start = addDays(today, -(rangeDays - 1));
  const inRange = trend.filter((p) => p.date >= start);
  const change = inRange.length >= 2 ? inRange.at(-1).trend - inRange[0].trend : null;
  const ranges = [[7, '1W'], [30, '1M'], [90, '3M'], [365, '1Y']]
    .map(([d, label]) => `<button data-action="range" data-days="${d}" class="${rangeDays === d ? 'active' : ''}">${label}</button>`)
    .join('');
  const weighIns = [...trend].reverse()
    .map((p) => `<li><span>${formatDay(p.date)}</span><span>${fmt(p.kg, 1)} kg</span>
      <button class="icon-btn" data-action="remove-weight" data-date="${p.date}" aria-label="Remove weigh-in on ${formatShortDate(p.date)}">×</button></li>`)
    .join('');

  const days = [];
  for (let i = 0; i < 14; i += 1) {
    const date = addDays(today, -i);
    const total = dayTotals(getDay(state, date)).kcal;
    const pct = state.goals.kcal > 0 ? Math.min((total / state.goals.kcal) * 100, 100) : 0;
    days.push(`<li><a href="${href('/today', { date })}" class="day-row">
        <span>${formatDay(date)}</span>
        <span class="day-bar"><span class="${total > state.goals.kcal ? 'over' : ''}" style="width:${pct.toFixed(1)}%"></span></span>
        <span class="day-kcal">${total ? fmt(total) : '–'}</span></a></li>`);
  }
  const logged = Array.from({ length: 7 }, (_, i) => dayTotals(getDay(state, addDays(today, -i))).kcal).filter((k) => k > 0);
  const avg = logged.length ? Math.round(logged.reduce((a, b) => a + b, 0) / logged.length) : null;

  return `<header class="topbar"><span></span><h1>Progress</h1><span></span></header>
    <main>
      <section class="card">
        <h2>Weight</h2>
        <form class="search" data-form="weight">
          <input name="kg" inputmode="decimal" placeholder="Today's weight (kg)" value="${state.weights[today] ?? ''}" aria-label="Today's weight in kg">
          <button class="btn">Save</button>
        </form>
        <div class="stats">
          <div><b>${latest ? `${fmt(latest.kg, 1)}` : '–'}</b><small>Latest kg</small></div>
          <div><b>${latest ? `${fmt(latest.trend, 1)}` : '–'}</b><small>Trend kg</small></div>
          <div><b>${change === null ? '–' : `${change > 0 ? '+' : ''}${fmt(change, 1)}`}</b><small>Change kg</small></div>
        </div>
        <div class="segmented">${ranges}</div>
        ${weightChartSvg(trend, rangeDays, today)}
        <p class="muted small">Dots are weigh-ins; the line is your smoothed trend, which evens out day-to-day water swings.</p>
        ${weighIns ? `<details><summary>All weigh-ins</summary><ul class="weighins">${weighIns}</ul></details>` : ''}
      </section>
      <section class="card">
        <h2>Last 14 days</h2>
        ${avg !== null ? `<p class="muted">Average over the days you logged this week: <b>${fmt(avg)}</b> kcal (goal ${fmt(state.goals.kcal)})</p>` : ''}
        <ul class="days">${days.join('')}</ul>
      </section>
    </main>
    ${tabBar('/progress')}`;
}

function goalsView() {
  const latestKg = weightTrend(state.weights).at(-1)?.kg;
  const p = state.profile
    ? { ...state.profile, weightKg: latestKg ?? state.profile.weightKg }
    : { sex: 'female', age: '', heightCm: '', weightKg: '', activity: 'light', ratePerWeekKg: -0.5 };
  const g = state.goals ?? { kcal: '', proteinPct: 30, carbsPct: 40, fatPct: 30, custom: false };
  const first = !state.goals;
  const radio = (value, label) => `<label class="chip"><input type="radio" name="sex" value="${value}" ${p.sex === value ? 'checked' : ''}> ${label}</label>`;
  const activity = Object.entries(ACTIVITY).map(([id, a]) => `<option value="${id}" ${p.activity === id ? 'selected' : ''}>${a.label}</option>`).join('');
  const rates = RATES.map((r) => `<option value="${r.value}" ${p.ratePerWeekKg === r.value ? 'selected' : ''}>${r.label}</option>`).join('');
  const presets = MACRO_PRESETS.map((m) => `<button type="button" class="btn small ghost" data-action="preset" data-preset="${m.id}">${m.label}</button>`).join('');

  return `<header class="topbar"><span></span><h1>${first ? 'Welcome' : 'Goals'}</h1><span></span></header>
    <main>
      ${first ? `<section class="card intro"><h2>Let's set your daily goal</h2><p>Answer a few questions and the app works out a daily calorie target. Everything stays on this phone.</p></section>` : ''}
      <form class="card form" data-form="goals">
        <h2>About you</h2>
        <fieldset class="chips"><legend>Sex (for the calorie formula)</legend>${radio('female', 'Female')}${radio('male', 'Male')}</fieldset>
        <div class="row3">
          <label>Age <input name="age" inputmode="numeric" value="${esc(p.age)}" required></label>
          <label>Height cm <input name="heightCm" inputmode="decimal" value="${esc(p.heightCm)}" required></label>
          <label>Weight kg <input name="weightKg" inputmode="decimal" value="${esc(p.weightKg)}" required></label>
        </div>
        <label>Activity <select name="activity">${activity}</select></label>
        <label>Goal <select name="rate">${rates}</select></label>
        <div class="notice" id="goal-calc"></div>
        <label class="check"><input type="checkbox" name="custom" ${g.custom ? 'checked' : ''}> Set my own calorie goal instead</label>
        <label class="custom-kcal">Daily calories (kcal) <input name="customKcal" inputmode="numeric" value="${g.custom ? esc(g.kcal) : ''}"></label>

        <h2>Protein, carbs and fat</h2>
        <div class="presets">${presets}</div>
        <div class="row3">
          <label>Protein % <input name="proteinPct" inputmode="numeric" value="${esc(g.proteinPct)}" required></label>
          <label>Carbs % <input name="carbsPct" inputmode="numeric" value="${esc(g.carbsPct)}" required></label>
          <label>Fat % <input name="fatPct" inputmode="numeric" value="${esc(g.fatPct)}" required></label>
        </div>
        <div class="muted small" id="macro-calc"></div>
        <p class="error" id="goals-error" hidden></p>
        <button class="btn wide">${first ? 'Start tracking' : 'Save goals'}</button>
      </form>
      ${first ? '' : `<section class="card">
        <h2>Backup</h2>
        <p class="muted">Your diary lives only on this phone. Save a backup now and then, for example to iCloud Drive.</p>
        <div class="row2">
          <button class="btn ghost" data-action="export">Save backup</button>
          <label class="btn ghost file-btn">Restore backup<input type="file" accept="application/json,.json" data-action="import" class="sr-only"></label>
        </div>
      </section>`}
      <footer class="attribution">Food data from <a href="https://world.openfoodfacts.org" target="_blank" rel="noopener">Open Food Facts</a>, available under the <a href="https://opendatacommons.org/licenses/odbl/1-0/" target="_blank" rel="noopener">Open Database Licence</a>. Calorie estimates use the Mifflin-St Jeor formula and are a guide, not medical advice.</footer>
    </main>
    ${first ? '' : tabBar('/goals')}`;
}

// ---------- render ----------

function render() {
  stopScanner();
  scan.status = scan.status === 'scanning' ? '' : scan.status;
  const { path, params } = route();
  if (!state.goals && path !== '/goals') {
    location.replace(href('/goals'));
    return;
  }
  const views = { '/today': todayView, '/add': addView, '/food': foodView, '/progress': progressView, '/goals': goalsView };
  const view = views[path] ?? todayView;
  app.innerHTML = view(params);
  renderedDay = todayKey();
  flash = '';
  if (path === '/food') updateFoodPreview();
  if (path === '/goals') updateGoalsCalc();
}

// ---------- live form updates ----------

function updateFoodPreview() {
  const form = app.querySelector('[data-form="food"]');
  const out = app.querySelector('#preview');
  if (!form || !out) return;
  const food = findFood(route().params.id);
  const n = food && entryNutrients(food, num(form.amount.value), form.unit.value);
  out.innerHTML = n
    ? `<b>${fmt(n.kcal)} kcal</b><span>${macroLine(n)}</span>`
    : `<span class="muted">Enter an amount above zero.</span>`;
}

function readProfile(form) {
  return {
    sex: form.sex.value === 'male' ? 'male' : 'female',
    age: num(form.age.value),
    heightCm: num(form.heightCm.value),
    weightKg: num(form.weightKg.value),
    activity: form.activity.value,
    ratePerWeekKg: Number(form.rate.value),
  };
}

function profileProblem(p) {
  if (!(p.age >= 15 && p.age <= 100)) return 'Enter an age between 15 and 100.';
  if (!(p.heightCm >= 100 && p.heightCm <= 250)) return 'Enter your height in centimetres (100–250).';
  if (!(p.weightKg >= 30 && p.weightKg <= 300)) return 'Enter your weight in kilograms (30–300).';
  return '';
}

function updateGoalsCalc() {
  const form = app.querySelector('[data-form="goals"]');
  if (!form) return;
  const profile = readProfile(form);
  const calc = app.querySelector('#goal-calc');
  const custom = form.custom.checked;
  app.querySelector('.custom-kcal').hidden = !custom;
  let kcal = custom ? num(form.customKcal.value) : null;
  if (profileProblem(profile)) {
    calc.textContent = 'Fill in your details to see your suggested daily calories.';
  } else {
    const goal = calorieGoal(profile);
    if (!custom) kcal = goal.kcal;
    calc.innerHTML = `You burn about <b>${fmt(goal.tdee)}</b> kcal a day. Suggested goal: <b>${fmt(goal.kcal)}</b> kcal.${
      goal.floored ? ` <br><small>Raised to the ${fmt(goal.floor)} kcal minimum; a slower rate is safer.</small>` : ''}`;
  }
  const pcts = { proteinPct: num(form.proteinPct.value) ?? 0, carbsPct: num(form.carbsPct.value) ?? 0, fatPct: num(form.fatPct.value) ?? 0 };
  const total = pcts.proteinPct + pcts.carbsPct + pcts.fatPct;
  const macroOut = app.querySelector('#macro-calc');
  if (total !== 100) macroOut.innerHTML = `<span class="over-text">These add up to ${fmt(total)}%; they need to add up to 100%.</span>`;
  else if (kcal > 0) {
    const grams = macroGrams({ kcal, ...pcts });
    macroOut.textContent = `That's ${grams.p} g protein, ${grams.c} g carbs and ${grams.f} g fat a day.`;
  } else macroOut.textContent = '';
}

// ---------- actions ----------

async function runSearch(query) {
  if (lastSearch.loading) return;
  lastSearch = { query, results: [], loading: true, error: '' };
  render();
  try {
    const results = await searchFoods(query);
    results.forEach((f) => sessionFoods.set(f.id, f));
    lastSearch = { query, results, loading: false, error: '' };
  } catch (err) {
    lastSearch = { query, results: [], loading: false, error: err.message };
  }
  if (route().path === '/add') render();
}

async function handleBarcode(code) {
  const { params } = route();
  const date = dateParam(params);
  const meal = mealParam(params);
  const clean = String(code).replace(/\D/g, '');
  if (!clean) return;
  const local = findFoodByBarcode(state, clean);
  if (local) {
    go('/food', { date, meal, id: local.id });
    return;
  }
  scan.message = `Looking up ${esc(clean)}…`;
  render();
  try {
    const result = await lookupBarcode(clean);
    if (result.status === 'found') {
      sessionFoods.set(result.food.id, result.food);
      scan.message = '';
      go('/food', { date, meal, id: result.food.id });
      return;
    }
    const create = href('/add', { date, meal, tab: 'new', barcode: clean });
    scan.message = result.status === 'no_nutrition'
      ? `Found “${esc(result.name || clean)}” but it has no calorie information yet. <a href="${create}">Add it yourself</a>.`
      : `Barcode ${esc(clean)} isn't in the food database. <a href="${create}">Add it as a new food</a> and it will be found next time.`;
  } catch (err) {
    scan.message = esc(err.message);
  }
  if (route().path === '/add') render();
}

async function startScan() {
  const video = app.querySelector('#scan-video');
  if (!video) return;
  scan.message = '';
  try {
    scan.status = 'scanning';
    app.querySelector('.scanner')?.classList.add('live');
    const button = app.querySelector('[data-action="start-scan"]');
    if (button) {
      button.textContent = 'Stop camera';
      button.dataset.action = 'stop-scan';
      button.classList.add('ghost');
    }
    scan.stop = await startScanner(video, (code) => {
      scan.stop = null;
      scan.status = '';
      if (navigator.vibrate) navigator.vibrate(60);
      handleBarcode(code);
    });
  } catch (err) {
    scan.status = '';
    scan.message = err?.name === 'NotAllowedError'
      ? 'Camera access was blocked. Allow camera access for this app in Settings, or type the barcode below.'
      : "The camera couldn't start. You can type the barcode number below.";
    render();
  }
}

function saveFoodEntry(form) {
  const { params } = route();
  const date = dateParam(params);
  const oldMeal = mealParam(params);
  const food = findFood(params.id);
  if (!food) return;
  const amount = num(form.amount.value);
  const unit = form.unit.value;
  const n = entryNutrients(food, amount, unit);
  if (!n) {
    updateFoodPreview();
    form.amount.focus();
    return;
  }
  const meal = MEALS.some((m) => m.id === form.meal.value) ? form.meal.value : oldMeal;
  const entry = {
    id: params.entry || newId(),
    foodId: food.id,
    name: food.name,
    brand: food.brand || '',
    amount,
    unit,
    servingLabel: unit === 'serving' ? food.serving?.label ?? '' : '',
    ...n,
  };
  rememberFood(state, food);
  if (params.entry && findEntry(state, date, oldMeal, params.entry)) {
    if (meal === oldMeal) replaceEntry(state, date, meal, params.entry, entry);
    else {
      removeEntry(state, date, oldMeal, params.entry);
      addEntry(state, date, meal, entry);
    }
  } else {
    addEntry(state, date, meal, entry);
  }
  persist();
  flash = `Added ${food.name} to ${mealLabel(meal).toLowerCase()}.`;
  if (params.entry) flash = 'Entry updated.';
  lastSearch = { query: '', results: [], loading: false, error: '' };
  go('/today', { date: date === todayKey() ? undefined : date });
}

function saveQuickAdd(form) {
  const { params } = route();
  const date = dateParam(params);
  const meal = mealParam(params);
  const kcal = num(form.kcal.value);
  if (!(kcal > 0)) {
    form.kcal.focus();
    return;
  }
  addEntry(state, date, meal, {
    id: newId(),
    foodId: null,
    name: form.elements.namedItem('name').value.trim() || 'Quick add',
    brand: '',
    amount: null,
    unit: null,
    servingLabel: '',
    kcal: Math.round(kcal),
    p: num(form.p.value) ?? 0,
    c: num(form.c.value) ?? 0,
    f: num(form.f.value) ?? 0,
  });
  persist();
  flash = `Added ${Math.round(kcal)} kcal to ${mealLabel(meal).toLowerCase()}.`;
  go('/today', { date: date === todayKey() ? undefined : date });
}

function saveNewFood(form) {
  const { params } = route();
  const kcal = num(form.kcal.value);
  const name = form.elements.namedItem('name').value.trim();
  if (!name || kcal === null || kcal < 0) return;
  const values = { kcal, p: num(form.p.value) ?? 0, c: num(form.c.value) ?? 0, f: num(form.f.value) ?? 0 };
  const grams = num(form.servingGrams.value);
  const label = form.servingLabel.value.trim();
  const barcode = form.barcode.value.replace(/\D/g, '');
  const perServingBasis = form.basis.value === 'serving';
  const food = {
    id: `custom:${newId()}`,
    source: 'custom',
    barcode: barcode || null,
    name,
    brand: form.brand.value.trim(),
    per100g: perServingBasis ? null : values,
    perServing: perServingBasis ? values : null,
    serving: perServingBasis
      ? { label: label || '1 serving', grams: grams > 0 ? grams : null }
      : grams > 0 ? { label: label || `${fmt(grams, 1)} g`, grams } : null,
  };
  rememberFood(state, food);
  persist();
  go('/food', { date: params.date, meal: params.meal, id: food.id });
}

function saveGoals(form) {
  const profile = readProfile(form);
  const error = app.querySelector('#goals-error');
  const pcts = { proteinPct: num(form.proteinPct.value), carbsPct: num(form.carbsPct.value), fatPct: num(form.fatPct.value) };
  const custom = form.custom.checked;
  const customKcal = num(form.customKcal.value);
  let problem = profileProblem(profile);
  if (!problem && custom && !(customKcal >= 800 && customKcal <= 6000)) problem = 'Enter your own calorie goal between 800 and 6,000 kcal.';
  if (!problem && Object.values(pcts).some((v) => v === null || v < 0)) problem = 'Enter a percentage for protein, carbs and fat.';
  if (!problem && pcts.proteinPct + pcts.carbsPct + pcts.fatPct !== 100) problem = 'Protein, carbs and fat need to add up to 100%.';
  if (problem) {
    error.textContent = problem;
    error.hidden = false;
    return;
  }
  const first = !state.goals;
  state.profile = profile;
  state.goals = { kcal: custom ? Math.round(customKcal) : calorieGoal(profile).kcal, custom, ...pcts };
  const today = todayKey();
  if (!state.weights[today]) setWeight(state, today, profile.weightKg);
  persist();
  flash = first ? "You're set. Add your first food below." : 'Goals saved.';
  go('/today');
}

async function exportData() {
  const name = `calorie-tracker-backup-${todayKey()}.json`;
  const file = new File([exportBackup(state)], name, { type: 'application/json' });
  if (navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title: 'Calorie tracker backup' });
      return;
    } catch (err) {
      if (err?.name === 'AbortError') return;
    }
  }
  const url = URL.createObjectURL(file);
  const a = Object.assign(document.createElement('a'), { href: url, download: name });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

async function importData(input) {
  const file = input.files?.[0];
  input.value = '';
  if (!file) return;
  try {
    const next = importBackup(await file.text());
    const days = Object.keys(next.days).length;
    if (!confirm(`Replace everything on this phone with this backup (${days} day${days === 1 ? '' : 's'} of food)?`)) return;
    state = next;
    persist();
    flash = 'Backup restored.';
    go(state.goals ? '/today' : '/goals');
  } catch (err) {
    alert(err.message);
  }
}

// ---------- event wiring ----------

app.addEventListener('click', (event) => {
  const el = event.target.closest('[data-action]');
  if (!el || el.tagName === 'INPUT') return;
  const { action } = el.dataset;
  const { params } = route();
  const date = dateParam(params);
  if (action === 'day') {
    go('/today', { date: el.dataset.date === todayKey() ? undefined : el.dataset.date });
  } else if (action === 'remove-entry') {
    removeEntry(state, date, el.dataset.meal, el.dataset.entry);
    persist();
    render();
  } else if (action === 'copy-yesterday') {
    const count = copyMeal(state, addDays(date, -1), date, el.dataset.meal);
    persist();
    flash = `Copied ${count} item${count === 1 ? '' : 's'} from yesterday.`;
    render();
  } else if (action === 'delete-entry') {
    removeEntry(state, date, mealParam(params), params.entry);
    persist();
    flash = 'Entry removed.';
    go('/today', { date: date === todayKey() ? undefined : date });
  } else if (action === 'start-scan') {
    startScan();
  } else if (action === 'stop-scan') {
    scan.status = '';
    render();
  } else if (action === 'range') {
    rangeDays = Number(el.dataset.days);
    render();
  } else if (action === 'remove-weight') {
    setWeight(state, el.dataset.date, null);
    persist();
    render();
  } else if (action === 'preset') {
    const preset = MACRO_PRESETS.find((m) => m.id === el.dataset.preset);
    const form = app.querySelector('[data-form="goals"]');
    if (preset && form) {
      form.proteinPct.value = preset.proteinPct;
      form.carbsPct.value = preset.carbsPct;
      form.fatPct.value = preset.fatPct;
      updateGoalsCalc();
    }
  } else if (action === 'export') {
    exportData();
  }
});

app.addEventListener('change', (event) => {
  if (event.target.matches('[data-action="import"]')) importData(event.target);
});

app.addEventListener('input', (event) => {
  const form = event.target.closest('form');
  if (form?.dataset.form === 'food') updateFoodPreview();
  if (form?.dataset.form === 'goals') updateGoalsCalc();
});

app.addEventListener('submit', (event) => {
  const form = event.target;
  event.preventDefault();
  const kind = form.dataset.form;
  if (kind === 'search') {
    const q = form.q.value.trim();
    if (q) runSearch(q);
    else {
      lastSearch = { query: '', results: [], loading: false, error: '' };
      render();
    }
  } else if (kind === 'barcode') handleBarcode(form.barcode.value);
  else if (kind === 'food') saveFoodEntry(form);
  else if (kind === 'quick') saveQuickAdd(form);
  else if (kind === 'newfood') saveNewFood(form);
  else if (kind === 'goals') saveGoals(form);
  else if (kind === 'weight') {
    const kg = num(form.kg.value);
    if (kg >= 30 && kg <= 300) {
      setWeight(state, todayKey(), Math.round(kg * 10) / 10);
      persist();
      render();
    } else form.kg.focus();
  }
});

window.addEventListener('hashchange', () => {
  scan.message = '';
  render();
});

// A day may have rolled over while the app sat in the background.
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && !scan.stop && renderedDay !== todayKey()) render();
  if (document.visibilityState === 'hidden') {
    stopScanner();
    scan.status = '';
  }
});

// Another tab changed the data.
window.addEventListener('storage', (event) => {
  if (event.key === null || event.key.startsWith('calorie-tracker:v1')) {
    state = load();
    render();
  }
});

render();

if ('serviceWorker' in navigator && location.protocol === 'https:') {
  navigator.serviceWorker.register('./sw.js').catch(() => {});
}
