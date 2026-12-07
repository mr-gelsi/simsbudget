import { compute, mergeBudget, mergeSettings, money } from './calc.js';
import { esc, dashboardHTML, bindPieHover, netWorthCard, txTable, toast, storage } from './ui.js';

const TOKEN_KEY = 'sims_budget_token';
let token = storage(TOKEN_KEY);
let state = { student: null, budget: null, settings: null, tx: [] };
let view = 'dashboard', stepIdx = 0, saveTimer = null;

const $ = (s) => document.querySelector(s);

async function api(path, opts = {}) {
  const res = await fetch('/api/' + path, {
    method: opts.method || 'GET',
    headers: { 'content-type': 'application/json', ...(token ? { authorization: 'Bearer ' + token } : {}) },
    body: opts.body ? JSON.stringify(opts.body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) { const e = new Error(data.error || 'Something went wrong'); e.status = res.status; throw e; }
  return data;
}

// ---------------- Budget steps ----------------
const link = (url, text) => `<a href="${url}" target="_blank" rel="noopener">${text}</a>`;
const STEPS = [
  { key: 'about', title: 'About You', icon: '👤', intro: 'Who lives in your household? Many costs go up with family size.',
    fields: [
      { k: 'family', label: 'People in your family', hint: 'Count yourself as 1.', unit: 'people', int: true, min: 1 },
      { k: 'pets', label: 'How many pets?', hint: 'Pets need food and vet visits.', unit: 'pets', int: true },
    ],
    lines: (c, b) => [['Family size', `${Math.max(1, b.family)} ${Math.max(1, b.family) === 1 ? 'person' : 'people'}`], ['Pets', String(b.pets || 0)]] },
  { key: 'income', title: 'Income', icon: '💼', intro: 'Enter how much you earn in a whole year. We divide by 12 to get your monthly pay.',
    fields: [
      { k: 'salary', label: 'Salary / Wages', hint: 'Your main job, per year. Look up the career you want!', unit: '$/yr', money: true },
      { k: 'second_job', label: 'Part-time 2nd job', hint: 'Optional extra income, per year.', unit: '$/yr', money: true },
    ],
    lines: (c, b, s) => [['Salary per month', money(c.income.salary, true)], ['2nd job per month', money(c.income.second, true)],
      ...(s.tax_rate > 0 ? [[`Income tax (${s.tax_rate}%)`, money(-c.income.tax, true)]] : []), ['Monthly take-home', money(c.income.takeHome, true), true]] },
  { key: 'home', title: 'Home', icon: '🏠', cat: 'home', intro: 'Find a place to live, then pick your services.',
    fields: [
      { k: 'rent', label: 'Mortgage / Rent', hint: () => `Look up a place to live on ${link('https://www.zillow.com', 'zillow.com')}. Monthly cost.`, unit: '$/mo', money: true },
      { k: 'sqft', label: 'Square feet', hint: (s) => `Size of the home. Utilities (electricity, gas, water) cost about $${s.utilities_per_sqft} per sq ft.`, unit: 'sq ft', int: true },
      { k: 'cable', label: 'Cable / Satellite', hint: 'Monthly TV plan. Put 0 if you skip cable.', unit: '$/mo', money: true },
      { k: 'phone', label: 'Phone', hint: 'Monthly cell phone plan.', unit: '$/mo', money: true },
      { k: 'internet', label: 'Internet', hint: 'Monthly home internet plan.', unit: '$/mo', money: true },
    ] },
  { key: 'food', title: 'Food', icon: '🛒', cat: 'food', intro: 'Groceries are multiplied by the number of people in your family.',
    fields: [
      { k: 'food_type', label: 'Grocery style', hint: (s) => `Per person each month: Budget $${s.grocery_budget} · Mid $${s.grocery_mid} · Expensive $${s.grocery_expensive}`, options: ['Budget', 'Mid', 'Expensive'] },
      { k: 'meals_out', label: 'Meals out per week', hint: (s) => `About $${s.meal_out_cost} per person each time, plus a ${s.meal_tip_pct}% tip.`, unit: 'per week', int: true },
    ] },
  { key: 'transport', title: 'Transportation', icon: '🚗', cat: 'transport', intro: 'Choose a car and how much you will drive.',
    fields: [
      { k: 'car_price', label: 'Total cost of your car', hint: (s) => `Find a car on ${link('https://www.cars.com', 'cars.com')}. Paid with a ${s.car_loan_months}-month loan at ${s.car_interest_rate}% interest. Put 0 for no car.`, unit: '$', money: true },
      { k: 'insurance_type', label: 'Auto insurance', hint: (s) => `Minimum $${s.insurance_minimum}/mo · Full $${s.insurance_full}/mo. If you get a loan, you have to get Full.`, options: ['Minimum', 'Full'] },
      { k: 'miles_week', label: 'Miles you drive each week', hint: (s) => `Gas is $${s.gas_price}/gallon and the car gets ${s.mpg} miles per gallon.`, unit: 'miles', int: true },
    ] },
  { key: 'health', title: 'Health', icon: '🩺', cat: 'health', intro: 'Health insurance is priced per person in your family.',
    fields: [
      { k: 'health_type', label: 'Health insurance plan', hint: (s) => `Per person: Low Cost $${s.health_low} · Mid $${s.health_mid} · The Best $${s.health_best}`, options: ['Low Cost', 'Mid', 'The Best'] },
      { k: 'gym', label: 'Gym membership', hint: 'Monthly cost. Put 0 if none.', unit: '$/mo', money: true },
    ] },
  { key: 'personal', title: 'Personal Items', icon: '👕', cat: 'personal', intro: 'How much do you spend on yourself each month?',
    fields: [
      { k: 'clothing', label: 'Clothing', hint: 'Shoes and clothes.', unit: '$/mo', money: true },
      { k: 'salon', label: 'Salon / Barber', hint: 'Haircuts, nails and hair.', unit: '$/mo', money: true },
      { k: 'accessories', label: 'Personal accessories', hint: 'Deodorant, perfume/cologne, toothpaste, soap.', unit: '$/mo', money: true },
    ] },
  { key: 'fun', title: 'Entertainment', icon: '🎬', cat: 'fun', intro: 'Fun money! Some costs are multiplied by your family size.',
    fields: [
      { k: 'streaming', label: 'Streaming subscriptions', hint: 'Add up Netflix, Disney+, Max, etc.', unit: '$/mo', money: true },
      { k: 'music', label: 'Music streaming', hint: 'Apple Music, Spotify, etc.', unit: '$/mo', money: true },
      { k: 'movies', label: 'Movie theater trips', hint: (s) => `Times per month. About $${s.movie_ticket} per person each trip.`, unit: 'per month', int: true },
      { k: 'tickets', label: 'Sports tickets / amusement parks', hint: 'Cost of one ticket (Disneyland, games). Multiplied by family size.', unit: '$', money: true },
      { k: 'other', label: 'Other', hint: 'Video games, hobbies, anything else.', unit: '$/mo', money: true },
    ] },
  { key: 'pet', title: 'Pets', icon: '🐾', cat: 'pet', intro: 'Only counts if you said you have pets in Step 1.',
    fields: [
      { k: 'pet_food', label: 'Cost of one bag/can of pet food', hint: (s) => `You buy about ${s.pet_food_buys} per pet each month. Vet visits are about $${s.vet_per_pet} per pet.`, unit: '$', money: true },
    ] },
];

function stepTotal(step, c) {
  if (step.cat) return money(c.categories.find((k) => k.key === step.cat).total);
  if (step.key === 'income') return money(c.income.takeHome);
  return '';
}

function renderSteps(c) {
  return STEPS.map((s, i) => `<button class="step ${i === stepIdx ? 'active' : ''}" data-i="${i}">
      <span class="n">${i + 1}</span><span class="t">${s.title}</span><span class="c">${stepTotal(s, c)}</span></button>`).join('');
}

function fieldHTML(f) {
  const s = state.settings, b = state.budget;
  const hint = typeof f.hint === 'function' ? f.hint(s) : esc(f.hint);
  let ctl;
  if (f.options) {
    ctl = `<div class="seg" data-k="${f.k}">${f.options.map((o) => `<button type="button" class="${b[f.k] === o ? 'on' : ''}" data-v="${esc(o)}">${esc(o)}</button>`).join('')}</div>`;
  } else {
    const pre = f.money ? '<span>$</span>' : '';
    const post = f.unit && f.unit !== '$' ? `<span>${esc(f.unit.replace('$', ''))}</span>` : '';
    ctl = `<div class="input">${pre}<input type="number" inputmode="decimal" min="${f.min ?? 0}" step="${f.int ? 1 : 'any'}" data-k="${f.k}" value="${b[f.k] || ''}" placeholder="0">${post}</div>`;
  }
  return `<div class="field"><label>${esc(f.label)}</label><div class="hint">${hint}</div><div class="ctl">${ctl}</div></div>`;
}

function calcLines(step, c) {
  let lines;
  if (step.cat) {
    const cat = c.categories.find((k) => k.key === step.cat);
    lines = [...cat.items.map((i) => [i.label, money(i.monthly, true)]), [`${cat.name} total per month`, money(cat.total, true), true]];
  } else lines = step.lines(c, state.budget, state.settings);
  let extra = '';
  if (step.key === 'transport' && state.budget.car_price > 0 && state.budget.insurance_type === 'Minimum')
    extra = `<div class="tip bad">You are paying for your car with a loan, so the bank requires <b>Full</b> insurance.</div>`;
  if (step.key === 'pet' && !(state.budget.pets > 0))
    extra = `<div class="tip info">You have 0 pets, so pet costs are $0. Change it in Step 1.</div>`;
  return `<div class="calc-lines">${lines.map(([l, v, tot]) => `<div class="line ${tot ? 'tot' : ''}"><span>${esc(l)}</span><span class="num">${v}</span></div>`).join('')}</div>${extra}`;
}

function summaryHTML(c) {
  const used = c.income.takeHome > 0 ? Math.min(100, (c.expenses / c.income.takeHome) * 100) : (c.expenses > 0 ? 100 : 0);
  return `<div class="card">
    <div class="label muted small" style="font-weight:600;text-transform:uppercase;letter-spacing:.06em">Left over each month</div>
    <div class="big ${c.net >= 0 ? 'pos' : 'neg'}">${money(c.net)}</div>
    <div class="meter"><div style="width:${used}%;background:${used >= 100 ? 'var(--red)' : used > 85 ? 'var(--gold)' : 'var(--green)'}"></div></div>
    <div class="muted small">${Math.round(used)}% of your income is spent</div>
    <div style="margin-top:12px">
      <div class="row"><span>Monthly revenue</span><b class="num pos">${money(c.income.takeHome)}</b></div>
      ${c.categories.map((k) => `<div class="row"><span><span class="dot" style="background:${k.color}"></span>${esc(k.name)}</span><span class="num">${money(k.total)}</span></div>`).join('')}
      <div class="row"><span><b>Total expenses</b></span><b class="num neg">${money(c.expenses)}</b></div>
    </div>
    ${c.income.takeHome === 0 ? '<div class="tip info">Start with Step 2 — enter your yearly salary.</div>'
      : c.net < 0 ? '<div class="tip bad">You are spending more than you earn. Try cutting costs.</div>'
      : '<div class="tip good">Nice! Your budget is balanced.</div>'}
  </div>`;
}

function renderBudget() {
  const el = $('#view-budget');
  const c = compute(state.budget, state.settings);
  const step = STEPS[stepIdx];
  el.innerHTML = `
    <div class="page-title"><div><h1>My Budget</h1><p>Work through each step. Everything saves automatically.</p></div></div>
    <div class="editor">
      <div class="steps" id="steps">${renderSteps(c)}</div>
      <div class="card section-card">
        <h2><span>${step.icon}</span> Step ${stepIdx + 1}: ${step.title}</h2>
        <p class="intro">${step.intro}</p>
        ${step.fields.map(fieldHTML).join('')}
        <div id="calcBox">${calcLines(step, c)}</div>
        <div class="nav-btns">
          <button class="btn ghost" id="prevStep" ${stepIdx === 0 ? 'disabled' : ''}>← Back</button>
          ${stepIdx < STEPS.length - 1 ? `<button class="btn" id="nextStep">Next: ${STEPS[stepIdx + 1].title} →</button>` : `<button class="btn gold" id="toDash">See my dashboard →</button>`}
        </div>
      </div>
      <div class="summary" id="summary">${summaryHTML(c)}</div>
    </div>`;

  el.querySelectorAll('.step').forEach((b) => b.addEventListener('click', () => { stepIdx = +b.dataset.i; renderBudget(); }));
  el.querySelector('#prevStep').addEventListener('click', () => { stepIdx--; renderBudget(); window.scrollTo(0, 0); });
  el.querySelector('#nextStep')?.addEventListener('click', () => { stepIdx++; renderBudget(); window.scrollTo(0, 0); });
  el.querySelector('#toDash')?.addEventListener('click', () => show('dashboard'));
  el.querySelectorAll('input[data-k]').forEach((inp) => inp.addEventListener('input', () => {
    const v = parseFloat(inp.value);
    state.budget[inp.dataset.k] = Number.isFinite(v) ? Math.max(0, v) : 0;
    refreshLive();
  }));
  el.querySelectorAll('.seg').forEach((seg) => seg.querySelectorAll('button').forEach((btn) => btn.addEventListener('click', () => {
    state.budget[seg.dataset.k] = btn.dataset.v;
    seg.querySelectorAll('button').forEach((x) => x.classList.toggle('on', x === btn));
    refreshLive();
  })));
}

function refreshLive() {
  const c = compute(state.budget, state.settings);
  $('#calcBox').innerHTML = calcLines(STEPS[stepIdx], c);
  $('#summary').innerHTML = summaryHTML(c);
  $('#steps').innerHTML = renderSteps(c);
  $('#steps').querySelectorAll('.step').forEach((b) => b.addEventListener('click', () => { stepIdx = +b.dataset.i; renderBudget(); }));
  queueSave();
}

function queueSave() {
  $('#saveState').textContent = 'Saving…';
  clearTimeout(saveTimer);
  saveTimer = setTimeout(async () => {
    try { await api('budget', { method: 'PUT', body: { budget: state.budget } }); $('#saveState').textContent = '✓ Saved'; }
    catch (e) { $('#saveState').textContent = 'Not saved — check connection'; if (e.status === 401) logout(); }
  }, 700);
}

// ---------------- Dashboard & Bank ----------------
function renderDashboard() {
  const el = $('#view-dashboard');
  const c = compute(state.budget, state.settings);
  const empty = c.income.gross === 0;
  el.innerHTML = `<div class="page-title"><div><h1>Welcome, ${esc(state.student.first_name || 'Student')}</h1>
      <p>Your monthly budget at a glance.</p></div><button class="btn" id="goBudget">${empty ? 'Start my budget →' : 'Edit my budget'}</button></div>
    ${empty ? `<div class="card" style="text-align:center;padding:40px 24px">
        <div class="brand-mark" style="width:56px;height:56px;font-size:1.6rem;margin:0 auto 14px">$</div>
        <h2 style="font-size:1.4rem">Let's build your first budget</h2>
        <p class="muted" style="max-width:520px;margin:0 auto 18px">You'll pick a job, find a place to live, choose a car, and decide how to spend your money. Your dashboard, pie chart and projected wealth will appear here once you enter your salary.</p>
        <div style="display:flex;gap:10px;justify-content:center;flex-wrap:wrap;margin-bottom:20px">
          ${['💼 Income', '🏠 Home', '🛒 Food', '🚗 Car', '🩺 Health', '🎬 Fun'].map((t) => `<span class="tip info" style="margin:0">${t}</span>`).join('')}</div>
        <div class="muted small">Money in the bank right now: <b>${money(state.student.bank_balance, true)}</b></div>
      </div>` : dashboardHTML(state.student, state.budget, state.settings)}`;
  el.querySelector('#goBudget').addEventListener('click', () => show('budget'));
  bindPieHover(el);
}

function renderBank() {
  const el = $('#view-bank');
  const s = state.student;
  el.innerHTML = `<div class="page-title"><div><h1>Bank Account</h1><p>Your teacher runs <b>payday</b> to add your paycheck and pay your bills.</p></div></div>
    <div class="bank-hero">
      <div><div class="label">Available balance</div><div class="amt ${s.bank_balance < 0 ? '' : ''}">${money(s.bank_balance, true)}</div>
        <div class="acct">CHECKING •••• ${esc(String(s.student_id).slice(-4))}</div></div>
      <div style="text-align:right"><div class="label">Months completed</div><div class="amt">${s.months_closed}</div>
        <div class="small" style="color:#B9C7DA">Savings interest: ${state.settings.savings_rate}% per year</div></div>
    </div>
    ${s.bank_balance < 0 ? '<div class="tip bad">Your account is overdrawn. Cut your expenses so your balance can recover.</div>' : ''}
    <div class="grid two" style="margin-top:16px">
      <div class="card"><div class="card-head"><h2>Transactions</h2></div>${txTable(state.tx)}</div>
      ${netWorthCard(s, state.budget, state.settings)}
    </div>`;
}

function show(v) {
  view = v;
  document.querySelectorAll('#nav button').forEach((b) => b.classList.toggle('active', b.dataset.view === v));
  ['dashboard', 'budget', 'bank'].forEach((x) => $('#view-' + x).classList.toggle('hidden', x !== v));
  if (v === 'dashboard') renderDashboard();
  if (v === 'budget') renderBudget();
  if (v === 'bank') { renderBank(); load(true); }
  window.scrollTo(0, 0);
}

async function load(quiet) {
  const d = await api('me');
  state.student = d.student;
  state.settings = mergeSettings(d.settings);
  if (!quiet) state.budget = mergeBudget(d.student.budget);
  state.tx = d.transactions;
  if (quiet && view === 'bank') renderBank();
}

function logout() {
  api('logout', { method: 'POST' }).catch(() => {});
  token = null; storage(TOKEN_KEY, null);
  $('#app').classList.add('hidden'); $('#login').classList.remove('hidden');
}

async function start() {
  if (!token) { $('#login').classList.remove('hidden'); return; }
  try {
    await load();
    $('#whoName').textContent = `${state.student.first_name} ${state.student.last_name}`.trim();
    $('#login').classList.add('hidden'); $('#app').classList.remove('hidden');
    show('dashboard');
  } catch (e) {
    token = null; storage(TOKEN_KEY, null);
    $('#login').classList.remove('hidden');
    if (e.status !== 401) $('#loginErr').textContent = e.message;
  }
}

$('#loginForm').addEventListener('submit', async (ev) => {
  ev.preventDefault();
  $('#loginErr').textContent = '';
  try {
    const d = await api('login', { method: 'POST', body: { class_code: $('#code').value, student_id: $('#sid').value } });
    token = d.token; storage(TOKEN_KEY, token);
    start();
  } catch (e) { $('#loginErr').textContent = e.message; }
});
$('#nav').addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) show(b.dataset.view); });
$('#logout').addEventListener('click', logout);
start();
