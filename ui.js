// Shared rendering for the student dashboard / bank (also reused in the teacher's student view)
import { compute, netWorth, project, money } from './calc.js';

export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const pct = (a, b) => (b > 0 ? Math.round((a / b) * 100) : 0);

export function pieSVG(cats, total, size = 200) {
  const r = 90, ir = 56, cx = 110, cy = 110;
  const live = cats.filter((c) => c.total > 0);
  let paths = '';
  if (!live.length) {
    paths = `<circle cx="${cx}" cy="${cy}" r="${(r + ir) / 2}" fill="none" stroke="#E1E7EF" stroke-width="${r - ir}"/>`;
  } else if (live.length === 1) {
    paths = `<circle class="pie-slice" data-k="${live[0].key}" cx="${cx}" cy="${cy}" r="${(r + ir) / 2}" fill="none" stroke="${live[0].color}" stroke-width="${r - ir}"><title>${esc(live[0].name)}: ${money(live[0].total)}</title></circle>`;
  } else {
    let a0 = -Math.PI / 2;
    for (const c of live) {
      const a1 = a0 + (c.total / total) * Math.PI * 2;
      const big = a1 - a0 > Math.PI ? 1 : 0;
      const p = (rad, ang) => `${cx + rad * Math.cos(ang)} ${cy + rad * Math.sin(ang)}`;
      paths += `<path class="pie-slice" data-k="${c.key}" fill="${c.color}" stroke="#fff" stroke-width="2"
        d="M ${p(r, a0)} A ${r} ${r} 0 ${big} 1 ${p(r, a1)} L ${p(ir, a1)} A ${ir} ${ir} 0 ${big} 0 ${p(ir, a0)} Z"><title>${esc(c.name)}: ${money(c.total)} (${pct(c.total, total)}%)</title></path>`;
      a0 = a1;
    }
  }
  return `<svg viewBox="0 0 220 220" width="${size}" height="${size}" role="img" aria-label="Pie chart of monthly expenses">
    ${paths}
    <text x="110" y="104" text-anchor="middle" font-size="11" fill="#5B6B7F" font-weight="600" letter-spacing="1">TOTAL / MONTH</text>
    <text x="110" y="128" text-anchor="middle" font-size="20" fill="#0B2545" font-weight="700">${money(total)}</text>
  </svg>`;
}

function pieCard(c) {
  const legend = c.categories.map((k) => `
    <div class="legend-row" data-k="${k.key}">
      <span class="dot" style="background:${k.color}"></span><span>${esc(k.name)}</span>
      <span class="num">${money(k.total)}</span><span class="pct num">${pct(k.total, c.expenses)}%</span>
    </div>`).join('');
  return `<div class="card">
    <div class="card-head"><h2>Where your money goes</h2><span class="muted small">Monthly expenses</span></div>
    <div class="pie-wrap">${pieSVG(c.categories, c.expenses)}<div class="legend">${legend}</div></div>
  </div>`;
}

function flowCard(c) {
  const max = Math.max(c.income.takeHome, c.expenses, 1);
  const bar = (label, amt, color, cls = '') => `
    <div class="flow-row"><div class="small" style="font-weight:600">${label}</div>
      <div class="bar-track"><div class="bar-fill" style="width:${Math.max(0, (Math.abs(amt) / max) * 100)}%;background:${color}"></div></div>
      <div class="amt ${cls}">${money(amt)}</div></div>`;
  const incomeRows = [
    ['Salary / Wages', c.income.salary], ['Part-time 2nd job', c.income.second],
    ...(c.income.tax > 0 ? [['Income tax', -c.income.tax]] : []),
  ].map(([l, v]) => `<tr><td>${l}</td><td class="r num ${v < 0 ? 'neg' : ''}">${money(v)}</td></tr>`).join('');
  const saveRate = c.income.takeHome > 0 ? Math.round((c.net / c.income.takeHome) * 100) : 0;
  return `<div class="card">
    <div class="card-head"><h2>Money in vs. money out</h2><span class="muted small">Each month</span></div>
    ${bar('Revenue', c.income.takeHome, 'var(--green)')}
    ${bar('Expenses', c.expenses, 'var(--red)')}
    ${bar(c.net >= 0 ? 'Left over' : 'Short by', c.net, c.net >= 0 ? 'var(--gold)' : '#D9544C', c.net >= 0 ? 'pos' : 'neg')}
    <table style="margin-top:10px"><tbody>${incomeRows}
      <tr class="total"><td>Take-home revenue</td><td class="r num">${money(c.income.takeHome)}</td></tr></tbody></table>
    ${c.income.takeHome > 0 ? `<div class="tip ${c.net >= 0 ? 'good' : 'bad'}">${c.net >= 0
      ? `You save <b>${saveRate}%</b> of your income each month. Many experts suggest saving at least 20%.`
      : `Your expenses are more than your income. Look for costs you can cut in <b>My Budget</b>.`}</div>` : ''}
  </div>`;
}

function breakdownCard(c) {
  const rows = c.categories.map((k) => `
    <tr class="cat-row"><td><span class="dot" style="background:${k.color}"></span>${esc(k.name)}</td><td class="r num">${money(k.total, true)}</td><td class="r num">${money(k.total * 12)}</td></tr>
    ${k.items.map((i) => `<tr><td style="padding-left:28px">${esc(i.label)}</td><td class="r num">${money(i.monthly, true)}</td><td class="r num muted">${money(i.monthly * 12)}</td></tr>`).join('')}`).join('');
  return `<div class="card"><div class="card-head"><h2>Expense breakdown</h2></div>
    <div class="table-scroll"><table><thead><tr><th>Item</th><th class="r">Monthly</th><th class="r">Yearly</th></tr></thead>
    <tbody>${rows}<tr class="total"><td>Total expenses</td><td class="r num">${money(c.expenses, true)}</td><td class="r num">${money(c.expenses * 12)}</td></tr></tbody></table></div></div>`;
}

function projectionCard(student, budget, settings) {
  const p = project(student, budget, settings);
  const max = Math.max(...p.map((x) => Math.abs(x.amount)), 1);
  const cards = p.map((x) => `<div class="proj-card">
      <div class="proj-bar"><div class="${x.amount < 0 ? 'neg' : ''}" style="height:${Math.max(3, (Math.abs(x.amount) / max) * 90)}px"></div></div>
      <div class="amt ${x.amount < 0 ? 'neg' : ''}">${money(x.amount)}</div><div class="yrs">In ${x.years} years</div></div>`).join('');
  return `<div class="card">
    <div class="card-head"><h2>Projected wealth</h2><span class="muted small">Savings at ${settings.savings_rate}% interest</span></div>
    <div class="grid proj">${cards}</div>
    <p class="muted small" style="margin:12px 0 0">If you kept this same budget, this is how much money you would have in the bank. Interest is added every month, and your car payment stops once the loan is paid off.</p>
  </div>`;
}

export function kpiRow(student, budget, settings) {
  const c = compute(budget, settings);
  const nw = netWorth(student, budget, settings);
  return `<div class="grid kpis">
    <div class="card kpi"><div class="label">Monthly revenue</div><div class="value pos">${money(c.income.takeHome)}</div><div class="sub">${money(c.income.takeHome * 12)} per year</div></div>
    <div class="card kpi"><div class="label">Monthly expenses</div><div class="value neg">${money(c.expenses)}</div><div class="sub">${money(c.expenses * 12)} per year</div></div>
    <div class="card kpi"><div class="label">Left over each month</div><div class="value ${c.net >= 0 ? 'pos' : 'neg'}">${money(c.net)}</div><div class="sub">${c.net >= 0 ? 'Goes to savings' : 'Spending more than you earn'}</div></div>
    <div class="card kpi"><div class="label">Money in the bank</div><div class="value">${money(student.bank_balance, true)}</div><div class="sub">Checking &amp; savings</div></div>
    <div class="card kpi feature"><div class="label">Total net worth</div><div class="value">${money(nw.total)}</div><div class="sub">What you own − what you owe</div></div>
  </div>`;
}

export function dashboardHTML(student, budget, settings) {
  const c = compute(budget, settings);
  return `${kpiRow(student, budget, settings)}
    <div class="grid two" style="margin-top:16px">${flowCard(c)}${pieCard(c)}</div>
    <div style="margin-top:16px">${projectionCard(student, budget, settings)}</div>
    <div style="margin-top:16px">${breakdownCard(c)}</div>`;
}

export function bindPieHover(root) {
  root.querySelectorAll('.legend-row').forEach((row) => {
    const k = row.dataset.k;
    row.addEventListener('mouseenter', () => root.querySelectorAll('.pie-slice').forEach((s) => { s.style.opacity = s.dataset.k === k ? 1 : 0.3; }));
    row.addEventListener('mouseleave', () => root.querySelectorAll('.pie-slice').forEach((s) => { s.style.opacity = 1; }));
  });
}

export function netWorthCard(student, budget, settings) {
  const nw = netWorth(student, budget, settings);
  return `<div class="card"><div class="card-head"><h2>Net worth</h2><span class="muted small">Own − Owe</span></div>
    <div class="nw-line"><span>Money in the bank</span><span class="num">${money(nw.bank, true)}</span></div>
    <div class="nw-line"><span>Car value <span class="muted small">(loses value each year)</span></span><span class="num">${money(nw.carValue, true)}</span></div>
    <div class="nw-line"><span><b>What you own</b></span><span class="num"><b>${money(nw.assets, true)}</b></span></div>
    <div class="nw-line"><span>Car loan still owed</span><span class="num neg">${money(-nw.loan, true)}</span></div>
    <div class="nw-line tot"><span>Total net worth</span><span class="num ${nw.total >= 0 ? 'pos' : 'neg'}">${money(nw.total, true)}</span></div>
  </div>`;
}

export function txTable(tx) {
  if (!tx.length) return `<p class="muted">No transactions yet. When your teacher runs payday, your paycheck and bills will show up here.</p>`;
  return `<div class="table-scroll"><table><thead><tr><th>Date</th><th>Description</th><th class="r">Amount</th><th class="r">Balance</th></tr></thead><tbody>
    ${tx.map((t) => `<tr><td class="muted small">${new Date(t.created_at).toLocaleDateString()}</td><td>${esc(t.description)}</td>
      <td class="r num ${t.amount < 0 ? 'neg' : 'pos'}">${t.amount < 0 ? '' : '+'}${money(t.amount, true)}</td><td class="r num">${money(t.balance, true)}</td></tr>`).join('')}
  </tbody></table></div>`;
}

export function toast(msg) {
  const t = document.createElement('div'); t.className = 'toast'; t.textContent = msg;
  document.body.appendChild(t); setTimeout(() => t.remove(), 2600);
}

export function storage(key, val) {
  try {
    if (val === undefined) return localStorage.getItem(key);
    if (val === null) localStorage.removeItem(key); else localStorage.setItem(key, val);
  } catch { return null; }
}
