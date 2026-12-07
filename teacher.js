import { compute, netWorth, mergeBudget, mergeSettings, money, SETTINGS_FIELDS } from './calc.js';
import { esc, dashboardHTML, bindPieHover, txTable, toast, storage } from './ui.js';

const TOKEN_KEY = 'sims_teacher_token';
let token = storage(TOKEN_KEY);
let students = [], settings = null, view = 'students', filter = { q: '', period: '' }, parsedRows = [];
const $ = (s) => document.querySelector(s);

async function api(path, opts = {}) {
  const res = await fetch('/api/' + path, {
    method: opts.method || 'GET',
    headers: { 'content-type': 'application/json', ...(token ? { authorization: 'Bearer ' + token } : {}) },
    body: opts.body ? JSON.stringify(opts.body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    if (res.status === 401 && path !== 'teacher/login') { logout(); }
    throw new Error(data.error || 'Something went wrong');
  }
  return data;
}

async function loadStudents() {
  const d = await api('teacher/students');
  students = d.students; settings = mergeSettings(d.settings);
}

const fullName = (s) => `${s.first_name || ''} ${s.last_name || ''}`.trim() || '(no name)';
const periods = () => [...new Set(students.map((s) => s.period).filter(Boolean))].sort((a, b) => String(a).localeCompare(String(b), undefined, { numeric: true }));
const filtered = () => students.filter((s) => (!filter.period || s.period === filter.period)
  && (!filter.q || (fullName(s) + ' ' + s.student_id).toLowerCase().includes(filter.q.toLowerCase())));

// ---------------- Students ----------------
function rowData(s) {
  const c = compute(s.budget, settings), nw = netWorth(s, s.budget, settings);
  return { c, nw };
}

function renderStudents() {
  const el = $('#view-students');
  const list = filtered();
  const rows = list.map((s) => { const { c, nw } = rowData(s); return { s, c, nw }; });
  const started = rows.filter((r) => r.c.income.gross > 0).length;
  const inRed = rows.filter((r) => r.c.net < 0).length;
  const avgNet = rows.length ? rows.reduce((a, r) => a + r.c.net, 0) / rows.length : 0;

  el.innerHTML = `<div class="page-title"><div><h1>Students</h1><p>Click a student to see their dashboard, adjust their bank account, or reset them.</p></div>
      <div style="display:flex;gap:8px;flex-wrap:wrap"><button class="btn ghost" id="addBtn">+ Add student</button><button class="btn ghost" id="reportBtn">Download class report</button></div></div>
    <div class="grid kpis" style="grid-template-columns:repeat(4,1fr)">
      <div class="card kpi"><div class="label">Students</div><div class="value">${rows.length}</div><div class="sub">${filter.period ? 'Period ' + esc(filter.period) : 'All periods'}</div></div>
      <div class="card kpi"><div class="label">Budgets started</div><div class="value">${started}</div><div class="sub">${rows.length - started} not started</div></div>
      <div class="card kpi"><div class="label">Spending more than they earn</div><div class="value ${inRed ? 'neg' : ''}">${inRed}</div><div class="sub">Negative monthly net</div></div>
      <div class="card kpi feature"><div class="label">Average left over / month</div><div class="value">${money(avgNet)}</div><div class="sub">Class average</div></div>
    </div>
    <div class="card" style="margin-top:16px">
      <div style="display:flex;gap:10px;flex-wrap:wrap;margin-bottom:12px">
        <input class="text-input" id="q" placeholder="Search name or ID" value="${esc(filter.q)}" style="max-width:260px">
        <select class="text-input" id="per" style="max-width:180px"><option value="">All periods</option>${periods().map((p) => `<option ${p === filter.period ? 'selected' : ''} value="${esc(p)}">Period ${esc(p)}</option>`).join('')}</select>
      </div>
      ${rows.length ? `<div class="table-scroll"><table><thead><tr><th>Name</th><th>ID</th><th>Per.</th><th class="r">Revenue/mo</th><th class="r">Expenses/mo</th><th class="r">Net/mo</th><th class="r">Bank</th><th class="r">Net worth</th><th>Last saved</th></tr></thead><tbody>
        ${rows.map(({ s, c, nw }) => `<tr data-id="${esc(s.student_id)}" style="cursor:pointer">
          <td><b>${esc(fullName(s))}</b></td><td class="muted">${esc(s.student_id)}</td><td>${esc(s.period)}</td>
          <td class="r num">${money(c.income.takeHome)}</td><td class="r num">${money(c.expenses)}</td>
          <td class="r num ${c.net < 0 ? 'neg' : 'pos'}"><b>${money(c.net)}</b></td>
          <td class="r num ${s.bank_balance < 0 ? 'neg' : ''}">${money(s.bank_balance, true)}</td><td class="r num">${money(nw.total)}</td>
          <td class="muted small">${s.updated_at && s.last_login ? new Date(s.updated_at).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : '—'}</td></tr>`).join('')}
      </tbody></table></div>` : `<p class="muted">No students yet. Go to <b>Upload Roster</b> to add your class from a CSV file.</p>`}
    </div>`;

  el.querySelector('#q').addEventListener('input', (e) => { filter.q = e.target.value; renderStudents(); const q = $('#q'); q.focus(); q.setSelectionRange(q.value.length, q.value.length); });
  el.querySelector('#per').addEventListener('change', (e) => { filter.period = e.target.value; renderStudents(); });
  el.querySelectorAll('tr[data-id]').forEach((tr) => tr.addEventListener('click', () => openStudent(tr.dataset.id)));
  el.querySelector('#addBtn').addEventListener('click', openAdd);
  el.querySelector('#reportBtn').addEventListener('click', downloadReport);
}

function modal(html) {
  $('#modalRoot').innerHTML = `<div class="modal-bg"><div class="modal">${html}</div></div>`;
  const bg = $('#modalRoot .modal-bg');
  bg.addEventListener('click', (e) => { if (e.target === bg) closeModal(); });
  bg.querySelectorAll('[data-close]').forEach((b) => b.addEventListener('click', closeModal));
  return bg;
}
const closeModal = () => { $('#modalRoot').innerHTML = ''; };

async function openStudent(id) {
  const d = await api('teacher/students/' + encodeURIComponent(id));
  const s = d.student, b = mergeBudget(s.budget);
  const m = modal(`
    <div class="card-head"><div><h2 style="margin:0">${esc(fullName(s))}</h2><div class="muted small">ID ${esc(s.student_id)} · Period ${esc(s.period || '—')} · ${s.months_closed} month(s) completed</div></div>
      <button class="btn ghost sm" data-close>Close</button></div>
    ${dashboardHTML(s, b, settings)}
    <div class="grid two" style="margin-top:16px">
      <div class="card"><h2>Adjust bank account</h2>
        <p class="muted small" style="margin-top:-6px">Use a positive number to deposit (bonus, reward) or a negative number to charge (fine, surprise expense).</p>
        <div class="form-row"><label>Amount</label><div class="input"><span>$</span><input type="number" step="0.01" id="adjAmt" placeholder="e.g. 250 or -120"></div></div>
        <div class="form-row"><label>Description</label><input class="text-input" id="adjDesc" placeholder="e.g. Flat tire repair"></div>
        <button class="btn" id="adjBtn">Apply</button>
        <hr style="border:0;border-top:1px solid var(--line);margin:18px 0">
        <h3>Reset</h3>
        <div style="display:flex;gap:8px;flex-wrap:wrap">
          <button class="btn ghost sm" id="resetBudget">Clear budget</button>
          <button class="btn ghost sm" id="resetBank">Reset bank to ${money(settings.starting_balance)}</button>
          <button class="btn danger sm" id="delBtn">Remove student</button>
        </div>
        <div class="error" id="mErr"></div>
      </div>
      <div class="card"><h2>Transactions</h2>${txTable(d.transactions)}</div>
    </div>`);
  bindPieHover(m);
  const refresh = async (msg) => { toast(msg); await loadStudents(); renderStudents(); openStudent(id); };
  m.querySelector('#adjBtn').addEventListener('click', async () => {
    try { await api(`teacher/students/${encodeURIComponent(id)}/adjust`, { method: 'POST', body: { amount: $('#adjAmt').value, description: $('#adjDesc').value } }); refresh('Bank account updated'); }
    catch (e) { $('#mErr').textContent = e.message; }
  });
  const confirmBtn = (btn, fn) => btn.addEventListener('click', () => {
    if (btn.dataset.armed) return fn();
    btn.dataset.armed = '1'; const t = btn.textContent; btn.textContent = 'Click again to confirm';
    setTimeout(() => { delete btn.dataset.armed; btn.textContent = t; }, 3000);
  });
  confirmBtn(m.querySelector('#resetBudget'), async () => { await api(`teacher/students/${encodeURIComponent(id)}/reset`, { method: 'POST', body: { budget: true } }); refresh('Budget cleared'); });
  confirmBtn(m.querySelector('#resetBank'), async () => { await api(`teacher/students/${encodeURIComponent(id)}/reset`, { method: 'POST', body: { bank: true } }); refresh('Bank account reset'); });
  confirmBtn(m.querySelector('#delBtn'), async () => { await api(`teacher/students/${encodeURIComponent(id)}`, { method: 'DELETE' }); closeModal(); toast('Student removed'); await loadStudents(); renderStudents(); });
}

function openAdd() {
  const m = modal(`<div class="card-head"><h2 style="margin:0">Add a student</h2><button class="btn ghost sm" data-close>Close</button></div>
    <div class="form-row"><label>Student ID (their password)</label><input class="text-input" id="aId"></div>
    <div class="grid" style="grid-template-columns:1fr 1fr"><div class="form-row"><label>First name</label><input class="text-input" id="aFirst"></div>
    <div class="form-row"><label>Last name</label><input class="text-input" id="aLast"></div></div>
    <div class="form-row"><label>Period</label><input class="text-input" id="aPer" style="max-width:120px"></div>
    <div class="error" id="aErr"></div><button class="btn" id="aSave">Add student</button>`);
  m.querySelector('#aSave').addEventListener('click', async () => {
    try {
      await api('teacher/students', { method: 'POST', body: { student: { student_id: $('#aId').value, first_name: $('#aFirst').value, last_name: $('#aLast').value, period: $('#aPer').value } } });
      closeModal(); toast('Student added'); await loadStudents(); renderStudents();
    } catch (e) { $('#aErr').textContent = e.message; }
  });
}

function csvCell(v) { const t = String(v ?? ''); return /[",\n]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t; }
function download(name, text) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type: 'text/csv' })); a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
}
function downloadReport() {
  const head = ['Student ID', 'First', 'Last', 'Period', 'Monthly Revenue', 'Monthly Expenses', 'Monthly Net', 'Home', 'Food', 'Transportation', 'Health', 'Personal', 'Entertainment', 'Pets', 'Bank Balance', 'Net Worth', 'Months Completed'];
  const lines = [head.join(',')];
  for (const s of filtered()) {
    const { c, nw } = rowData(s);
    lines.push([s.student_id, s.first_name, s.last_name, s.period, c.income.takeHome.toFixed(2), c.expenses.toFixed(2), c.net.toFixed(2),
      ...c.categories.map((k) => k.total.toFixed(2)), Number(s.bank_balance).toFixed(2), nw.total.toFixed(2), s.months_closed].map(csvCell).join(','));
  }
  download('SIMS Budget class report.csv', lines.join('\n'));
}

// ---------------- Upload roster ----------------
function parseCSV(text) {
  const rows = []; let row = [], cell = '', q = false;
  text = text.replace(/^﻿/, '');
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (q) {
      if (ch === '"' && text[i + 1] === '"') { cell += '"'; i++; }
      else if (ch === '"') q = false; else cell += ch;
    } else if (ch === '"') q = true;
    else if (ch === ',') { row.push(cell); cell = ''; }
    else if (ch === '\n' || ch === '\r') { if (ch === '\r' && text[i + 1] === '\n') i++; row.push(cell); rows.push(row); row = []; cell = ''; }
    else cell += ch;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows.filter((r) => r.some((c) => c.trim() !== ''));
}

function rosterFromCSV(text) {
  const rows = parseCSV(text);
  if (!rows.length) return [];
  const norm = (h) => h.toLowerCase().replace(/[^a-z]/g, '');
  const head = rows[0].map(norm);
  const find = (...names) => head.findIndex((h) => names.includes(h));
  let iId = find('studentid', 'id', 'sid', 'studentnumber', 'idnumber', 'password', 'permid', 'localid');
  let iFirst = find('firstname', 'first', 'fname', 'givenname');
  let iLast = find('lastname', 'last', 'lname', 'surname', 'familyname');
  let iName = find('name', 'studentname', 'fullname', 'student');
  let iPer = find('period', 'per', 'class', 'classperiod', 'section', 'block');
  let body = rows.slice(1);
  if (iId < 0) {
    // No header row we recognize: assume ID, First, Last, Period
    body = rows; iId = 0; iFirst = 1; iLast = 2; iPer = 3; iName = -1;
  }
  return body.map((r) => {
    let first = iFirst >= 0 ? r[iFirst] : '', last = iLast >= 0 ? r[iLast] : '';
    if (!first && !last && iName >= 0 && r[iName]) {
      const n = r[iName].trim();
      if (n.includes(',')) { [last, first] = n.split(',').map((x) => x.trim()); }
      else { const p = n.split(/\s+/); first = p.shift(); last = p.join(' '); }
    }
    return { student_id: (r[iId] || '').trim(), first_name: (first || '').trim(), last_name: (last || '').trim(), period: iPer >= 0 ? (r[iPer] || '').trim() : '' };
  }).filter((r) => r.student_id);
}

function renderUpload() {
  const el = $('#view-upload');
  el.innerHTML = `<div class="page-title"><div><h1>Upload Roster</h1><p>Add your students from a CSV file. Students log in with class code <b>${esc(settings.class_code)}</b> and their student ID.</p></div></div>
    <div class="grid two">
      <div class="card">
        <h2>1. Choose your CSV file</h2>
        <p class="muted small">Columns can be in any order. The app looks for headers like <b>Student ID</b>, <b>First Name</b>, <b>Last Name</b> (or one <b>Name</b> column), and <b>Period</b>. You can export this straight from Aeries or Google Sheets (File → Download → CSV).</p>
        <input type="file" id="file" accept=".csv,text/csv" class="text-input">
        <p class="small" style="margin-top:12px"><a href="#" id="tmpl">Download a blank template</a></p>
      </div>
      <div class="card">
        <h2>2. Import</h2>
        <label style="display:flex;gap:8px;align-items:flex-start;margin-bottom:12px"><input type="checkbox" id="replace" style="margin-top:4px">
          <span><b>Replace the whole roster</b><br><span class="muted small">Students not in this file will be removed (new semester). Leave unchecked to add new students and update names.</span></span></label>
        <button class="btn" id="importBtn" disabled>Import students</button>
        <div class="error" id="upErr"></div>
      </div>
    </div>
    <div class="card" style="margin-top:16px" id="preview"><h2>Preview</h2><p class="muted">Choose a file to see the students before importing.</p></div>`;

  el.querySelector('#tmpl').addEventListener('click', (e) => { e.preventDefault(); download('students template.csv', 'Student ID,First Name,Last Name,Period\n123456,Maria,Lopez,1\n123457,James,Nguyen,1\n'); });
  el.querySelector('#file').addEventListener('change', async (e) => {
    const f = e.target.files[0]; if (!f) return;
    parsedRows = rosterFromCSV(await f.text());
    const existing = new Set(students.map((s) => s.student_id));
    $('#importBtn').disabled = !parsedRows.length;
    $('#preview').innerHTML = `<h2>Preview — ${parsedRows.length} student${parsedRows.length === 1 ? '' : 's'} found</h2>
      ${parsedRows.length ? `<div class="table-scroll"><table><thead><tr><th>Student ID</th><th>First</th><th>Last</th><th>Period</th><th>Status</th></tr></thead><tbody>
      ${parsedRows.slice(0, 300).map((r) => `<tr><td>${esc(r.student_id)}</td><td>${esc(r.first_name)}</td><td>${esc(r.last_name)}</td><td>${esc(r.period)}</td>
        <td>${existing.has(r.student_id) ? '<span class="muted">Update</span>' : '<span class="pos">New</span>'}</td></tr>`).join('')}</tbody></table></div>`
      : '<p class="neg">No student IDs were found. Make sure the file has a "Student ID" column.</p>'}`;
  });
  el.querySelector('#importBtn').addEventListener('click', async () => {
    $('#upErr').textContent = '';
    try {
      const d = await api('teacher/import', { method: 'POST', body: { rows: parsedRows, replace: $('#replace').checked } });
      toast(`Imported: ${d.added} new, ${d.updated} updated`);
      await loadStudents(); show('students');
    } catch (e) { $('#upErr').textContent = e.message; }
  });
}

// ---------------- Settings ----------------
function renderSettings() {
  const el = $('#view-settings');
  el.innerHTML = `<div class="page-title"><div><h1>Prices &amp; Rates</h1><p>Change these any time. Every student's budget updates instantly with the new prices.</p></div>
      <button class="btn gold" id="saveSet">Save changes</button></div>
    <div class="grid two">${SETTINGS_FIELDS.map((g) => `<div class="card"><h2>${g.group}</h2>
      ${g.fields.map((f) => `<div class="form-row"><label for="s_${f.k}">${esc(f.label)}</label>
        ${f.type === 'text' ? `<input class="text-input" id="s_${f.k}" data-k="${f.k}" value="${esc(settings[f.k])}" style="max-width:220px">`
        : `<div class="input" style="max-width:220px">${f.unit === '$' ? '<span>$</span>' : ''}<input type="number" step="${f.step || 'any'}" id="s_${f.k}" data-k="${f.k}" value="${settings[f.k]}">${f.unit && f.unit !== '$' ? `<span>${esc(f.unit)}</span>` : ''}</div>`}
        ${f.note ? `<div class="muted small">${esc(f.note)}</div>` : ''}</div>`).join('')}</div>`).join('')}</div>
    <div class="error" id="setErr"></div>`;
  el.querySelector('#saveSet').addEventListener('click', async () => {
    const out = {};
    el.querySelectorAll('[data-k]').forEach((i) => { out[i.dataset.k] = i.value; });
    try { const d = await api('teacher/settings', { method: 'PUT', body: { settings: out } }); settings = mergeSettings(d.settings); toast('Prices & rates saved'); renderSettings(); }
    catch (e) { $('#setErr').textContent = e.message; }
  });
}

// ---------------- Payday ----------------
function renderPayday() {
  const el = $('#view-payday');
  const list = students.filter((s) => !filter.period || s.period === filter.period);
  el.innerHTML = `<div class="page-title"><div><h1>Payday</h1><p>Close out one month of the simulation.</p></div></div>
    <div class="grid two">
      <div class="card">
        <h2>Run payday</h2>
        <p>For each student this will:</p>
        <ol class="small" style="line-height:1.8;margin-top:0">
          <li>Add one month of savings interest (${settings.savings_rate}% per year) if their balance is positive</li>
          <li>Deposit their take-home paycheck</li>
          <li>Pay all of their monthly bills from their budget</li>
          <li>Count one more car loan payment toward paying off the car</li>
          <li>Skip students who haven't entered a salary yet</li>
        </ol>
        <div class="form-row"><label>Month label</label><input class="text-input" id="pdLabel" placeholder="e.g. Month 1 or January" style="max-width:260px"></div>
        <div class="form-row"><label>Which students?</label><select class="text-input" id="pdPer" style="max-width:260px"><option value="">All students (${students.length})</option>
          ${periods().map((p) => `<option value="${esc(p)}">Period ${esc(p)} (${students.filter((s) => s.period === p).length})</option>`).join('')}</select></div>
        <button class="btn gold" id="pdBtn">Run payday</button>
        <div class="error" id="pdErr"></div>
      </div>
      <div class="card"><h2>Tip</h2>
        <p class="muted">Run payday once per class "month" — for example, at the end of each week of the unit. Students can watch their bank account and net worth change on their <b>Bank Account</b> page.</p>
        <p class="muted">Want to add a surprise event? Open a student on the <b>Students</b> tab and use <b>Adjust bank account</b> (e.g. −$400 car repair, +$200 bonus).</p>
      </div>
    </div>`;
  const btn = el.querySelector('#pdBtn');
  btn.addEventListener('click', async () => {
    if (!btn.dataset.armed) { btn.dataset.armed = '1'; btn.textContent = 'Click again to confirm'; setTimeout(() => { delete btn.dataset.armed; btn.textContent = 'Run payday'; }, 3000); return; }
    const per = $('#pdPer').value;
    const ids = per ? students.filter((s) => s.period === per).map((s) => s.student_id) : [];
    btn.disabled = true;
    try {
      const d = await api('teacher/payday', { method: 'POST', body: { student_ids: ids, label: $('#pdLabel').value } });
      toast(`Payday complete for ${d.count} student${d.count === 1 ? '' : 's'}${d.skipped ? ` · ${d.skipped} skipped (no salary entered yet)` : ''}`);
      await loadStudents(); show('students');
    } catch (e) { $('#pdErr').textContent = e.message; btn.disabled = false; }
  });
}

function show(v) {
  view = v;
  document.querySelectorAll('#nav button').forEach((b) => b.classList.toggle('active', b.dataset.view === v));
  ['students', 'upload', 'settings', 'payday'].forEach((x) => $('#view-' + x).classList.toggle('hidden', x !== v));
  ({ students: renderStudents, upload: renderUpload, settings: renderSettings, payday: renderPayday })[v]();
  window.scrollTo(0, 0);
}

function logout() {
  api('logout', { method: 'POST' }).catch(() => {});
  token = null; storage(TOKEN_KEY, null);
  $('#app').classList.add('hidden'); $('#login').classList.remove('hidden'); closeModal();
}

async function start() {
  if (!token) { $('#login').classList.remove('hidden'); return; }
  try {
    await loadStudents();
    $('#login').classList.add('hidden'); $('#app').classList.remove('hidden');
    show('students');
  } catch (e) { $('#login').classList.remove('hidden'); $('#loginErr').textContent = token ? '' : e.message; }
}

$('#loginForm').addEventListener('submit', async (ev) => {
  ev.preventDefault(); $('#loginErr').textContent = '';
  try { const d = await api('teacher/login', { method: 'POST', body: { password: $('#pw').value } }); token = d.token; storage(TOKEN_KEY, token); start(); }
  catch (e) { $('#loginErr').textContent = e.message; }
});
$('#nav').addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) show(b.dataset.view); });
$('#logout').addEventListener('click', logout);
start();
