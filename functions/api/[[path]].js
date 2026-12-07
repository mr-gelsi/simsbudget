// Cloudflare Pages Function: handles every request to /api/*
// Needs a D1 binding named DB and an environment variable TEACHER_PASSWORD.
import { DEFAULT_SETTINGS, DEFAULT_BUDGET, mergeSettings, mergeBudget, compute } from '../../public/calc.js';

const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS students (
     student_id TEXT PRIMARY KEY,
     first_name TEXT DEFAULT '', last_name TEXT DEFAULT '', period TEXT DEFAULT '',
     bank_balance REAL DEFAULT 0, months_closed INTEGER DEFAULT 0,
     budget TEXT DEFAULT '{}', updated_at TEXT, last_login TEXT)`,
  `CREATE TABLE IF NOT EXISTS transactions (
     id INTEGER PRIMARY KEY AUTOINCREMENT, student_id TEXT, created_at TEXT,
     description TEXT, amount REAL, balance REAL)`,
  `CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT)`,
  `CREATE TABLE IF NOT EXISTS sessions (token TEXT PRIMARY KEY, role TEXT, student_id TEXT, created_at TEXT)`,
  `CREATE INDEX IF NOT EXISTS idx_tx_student ON transactions(student_id)`,
];
let schemaReady = false;

const json = (data, status = 200) => new Response(JSON.stringify(data), {
  status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' },
});
const err = (message, status = 400) => json({ error: message }, status);
const now = () => new Date().toISOString();
const round2 = (n) => Math.round(n * 100) / 100;
const normId = (v) => String(v ?? '').trim();

function newToken() {
  const a = new Uint8Array(24); crypto.getRandomValues(a);
  return [...a].map((x) => x.toString(16).padStart(2, '0')).join('');
}

async function ensureSchema(db) {
  if (schemaReady) return;
  await db.batch(SCHEMA.map((q) => db.prepare(q)));
  schemaReady = true;
}

async function getSettings(db) {
  const { results } = await db.prepare('SELECT key, value FROM settings').all();
  const s = { ...DEFAULT_SETTINGS };
  for (const r of results) {
    if (!(r.key in DEFAULT_SETTINGS)) continue;
    s[r.key] = typeof DEFAULT_SETTINGS[r.key] === 'number' ? Number(r.value) : r.value;
  }
  return s;
}

async function session(db, request) {
  const h = request.headers.get('authorization') || '';
  const token = h.startsWith('Bearer ') ? h.slice(7) : '';
  if (!token) return null;
  const row = await db.prepare('SELECT * FROM sessions WHERE token = ?').bind(token).first();
  if (!row) return null;
  // sessions last 30 days
  if (Date.now() - Date.parse(row.created_at) > 30 * 864e5) return null;
  return row;
}

function publicStudent(r) {
  return {
    student_id: r.student_id, first_name: r.first_name, last_name: r.last_name, period: r.period,
    bank_balance: r.bank_balance, months_closed: r.months_closed,
    budget: mergeBudget(safeParse(r.budget)), updated_at: r.updated_at, last_login: r.last_login,
  };
}
function safeParse(t) { try { return JSON.parse(t || '{}'); } catch { return {}; } }

function cleanBudget(input) {
  const out = {};
  for (const [k, def] of Object.entries(DEFAULT_BUDGET)) {
    const v = input?.[k];
    if (typeof def === 'number') {
      const n = parseFloat(v);
      out[k] = Number.isFinite(n) ? Math.max(0, Math.min(n, 100000000)) : def;
    } else {
      out[k] = typeof v === 'string' ? v.slice(0, 40) : def;
    }
  }
  return out;
}

async function addTx(db, id, description, amount, balance) {
  return db.prepare('INSERT INTO transactions (student_id, created_at, description, amount, balance) VALUES (?,?,?,?,?)')
    .bind(id, now(), description, round2(amount), round2(balance)).run();
}

export async function onRequest(context) {
  const { request, env } = context;
  const db = env.DB;
  if (!db) return err('Database not connected. Add a D1 binding named DB in Cloudflare Pages settings.', 500);
  try {
    await ensureSchema(db);
    const url = new URL(request.url);
    const parts = url.pathname.replace(/^\/api\/?/, '').split('/').filter(Boolean);
    const method = request.method;
    const body = ['POST', 'PUT'].includes(method) ? await request.json().catch(() => ({})) : {};
    const route = `${method} /${parts.join('/')}`;

    // ---------- Student ----------
    if (route === 'POST /login') {
      const settings = await getSettings(db);
      if (String(body.class_code || '').trim().toUpperCase() !== String(settings.class_code).trim().toUpperCase())
        return err('That class code is not right.', 401);
      const id = normId(body.student_id);
      const row = await db.prepare('SELECT * FROM students WHERE lower(student_id) = lower(?)').bind(id).first();
      if (!row) return err('Student ID not found. Ask your teacher to add you to the class list.', 401);
      const token = newToken();
      await db.batch([
        db.prepare('INSERT INTO sessions (token, role, student_id, created_at) VALUES (?,?,?,?)').bind(token, 'student', row.student_id, now()),
        db.prepare('UPDATE students SET last_login = ? WHERE student_id = ?').bind(now(), row.student_id),
      ]);
      return json({ token });
    }

    if (route === 'GET /me' || route === 'PUT /budget') {
      const sess = await session(db, request);
      if (!sess || sess.role !== 'student') return err('Please log in.', 401);
      if (route === 'PUT /budget') {
        await db.prepare('UPDATE students SET budget = ?, updated_at = ? WHERE student_id = ?')
          .bind(JSON.stringify(cleanBudget(body.budget)), now(), sess.student_id).run();
        return json({ ok: true, saved_at: now() });
      }
      const row = await db.prepare('SELECT * FROM students WHERE student_id = ?').bind(sess.student_id).first();
      if (!row) return err('Your account was removed. Ask your teacher.', 401);
      const { results: tx } = await db.prepare('SELECT * FROM transactions WHERE student_id = ? ORDER BY id DESC LIMIT 100').bind(sess.student_id).all();
      const settings = await getSettings(db);
      delete settings.class_code;
      return json({ student: publicStudent(row), settings, transactions: tx });
    }

    if (route === 'POST /logout') {
      const h = request.headers.get('authorization') || '';
      if (h.startsWith('Bearer ')) await db.prepare('DELETE FROM sessions WHERE token = ?').bind(h.slice(7)).run();
      return json({ ok: true });
    }

    // ---------- Teacher ----------
    if (route === 'POST /teacher/login') {
      if (!env.TEACHER_PASSWORD) return err('Teacher password is not set yet. Add TEACHER_PASSWORD in Cloudflare Pages settings.', 500);
      if (String(body.password || '') !== String(env.TEACHER_PASSWORD)) return err('Wrong password.', 401);
      const token = newToken();
      await db.prepare('INSERT INTO sessions (token, role, student_id, created_at) VALUES (?,?,?,?)').bind(token, 'teacher', null, now()).run();
      return json({ token });
    }

    if (parts[0] === 'teacher') {
      const sess = await session(db, request);
      if (!sess || sess.role !== 'teacher') return err('Please log in as the teacher.', 401);
      const settings = await getSettings(db);

      if (route === 'GET /teacher/settings') return json({ settings });

      if (route === 'PUT /teacher/settings') {
        const stmts = [];
        for (const k of Object.keys(DEFAULT_SETTINGS)) {
          if (!(k in (body.settings || {}))) continue;
          let v = body.settings[k];
          if (typeof DEFAULT_SETTINGS[k] === 'number') {
            v = parseFloat(v); if (!Number.isFinite(v)) continue;
          } else {
            v = String(v).trim().slice(0, 40); if (!v) continue;
          }
          stmts.push(db.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').bind(k, String(v)));
        }
        if (stmts.length) await db.batch(stmts);
        return json({ settings: await getSettings(db) });
      }

      if (route === 'GET /teacher/students') {
        const { results } = await db.prepare('SELECT * FROM students ORDER BY period, last_name, first_name').all();
        return json({ students: results.map(publicStudent), settings });
      }

      if (route === 'POST /teacher/students') {
        // single add
        const r = body.student || {};
        const id = normId(r.student_id);
        if (!id) return err('Student ID is required.');
        await db.prepare(`INSERT INTO students (student_id, first_name, last_name, period, bank_balance, budget, updated_at)
            VALUES (?,?,?,?,?,?,?) ON CONFLICT(student_id) DO UPDATE SET first_name=excluded.first_name, last_name=excluded.last_name, period=excluded.period`)
          .bind(id, r.first_name || '', r.last_name || '', String(r.period || ''), settings.starting_balance, JSON.stringify(DEFAULT_BUDGET), now()).run();
        return json({ ok: true });
      }

      if (route === 'POST /teacher/import') {
        const rows = Array.isArray(body.rows) ? body.rows.slice(0, 2000) : [];
        const valid = rows.map((r) => ({ ...r, student_id: normId(r.student_id) })).filter((r) => r.student_id);
        if (!valid.length) return err('No rows with a student ID were found in the file.');
        const stmts = [];
        if (body.replace) {
          const keep = valid.map((r) => r.student_id);
          const { results } = await db.prepare('SELECT student_id FROM students').all();
          for (const r of results) if (!keep.includes(r.student_id)) {
            stmts.push(db.prepare('DELETE FROM students WHERE student_id = ?').bind(r.student_id));
            stmts.push(db.prepare('DELETE FROM transactions WHERE student_id = ?').bind(r.student_id));
            stmts.push(db.prepare('DELETE FROM sessions WHERE student_id = ?').bind(r.student_id));
          }
        }
        const existing = new Set((await db.prepare('SELECT student_id FROM students').all()).results.map((r) => r.student_id));
        let added = 0, updated = 0;
        for (const r of valid) {
          if (existing.has(r.student_id)) updated++; else { added++; existing.add(r.student_id); }
          stmts.push(db.prepare(`INSERT INTO students (student_id, first_name, last_name, period, bank_balance, budget, updated_at)
              VALUES (?,?,?,?,?,?,?) ON CONFLICT(student_id) DO UPDATE SET first_name=excluded.first_name, last_name=excluded.last_name, period=excluded.period`)
            .bind(r.student_id, String(r.first_name || '').slice(0, 60), String(r.last_name || '').slice(0, 60), String(r.period || '').slice(0, 20),
              settings.starting_balance, JSON.stringify(DEFAULT_BUDGET), now()));
        }
        for (let i = 0; i < stmts.length; i += 90) await db.batch(stmts.slice(i, i + 90));
        return json({ ok: true, added, updated });
      }

      if (route === 'POST /teacher/payday') {
        // Close the month: add monthly interest + take-home pay - expenses to every (or selected) student
        const ids = Array.isArray(body.student_ids) && body.student_ids.length ? body.student_ids : null;
        const { results } = await db.prepare('SELECT * FROM students').all();
        const label = String(body.label || '').trim().slice(0, 40) || 'Month';
        const stmts = [];
        let count = 0, skipped = 0;
        for (const r of results) {
          if (ids && !ids.includes(r.student_id)) continue;
          const budget = safeParse(r.budget);
          const months = r.months_closed || 0;
          const c = compute(budget, settings, { carPaidOff: months >= settings.car_loan_months });
          if (c.income.gross <= 0) { skipped++; continue; } // budget not started yet
          let bal = r.bank_balance || 0;
          const interest = bal > 0 ? bal * settings.savings_rate / 100 / 12 : 0;
          const ins = [];
          if (interest > 0.004) { bal += interest; ins.push([`Interest earned (${label})`, interest, bal]); }
          bal += c.income.takeHome; ins.push([`Paycheck (${label})`, c.income.takeHome, bal]);
          bal -= c.expenses; ins.push([`Bills & expenses (${label})`, -c.expenses, bal]);
          for (const [d, a, b] of ins)
            stmts.push(db.prepare('INSERT INTO transactions (student_id, created_at, description, amount, balance) VALUES (?,?,?,?,?)').bind(r.student_id, now(), d, round2(a), round2(b)));
          stmts.push(db.prepare('UPDATE students SET bank_balance = ?, months_closed = ? WHERE student_id = ?').bind(round2(bal), months + 1, r.student_id));
          count++;
        }
        for (let i = 0; i < stmts.length; i += 90) await db.batch(stmts.slice(i, i + 90));
        return json({ ok: true, count, skipped });
      }

      const id = parts[2] ? decodeURIComponent(parts[2]) : '';
      if (parts[1] === 'students' && id) {
        const row = await db.prepare('SELECT * FROM students WHERE student_id = ?').bind(id).first();
        if (!row) return err('Student not found.', 404);

        if (method === 'GET' && parts.length === 3) {
          const { results: tx } = await db.prepare('SELECT * FROM transactions WHERE student_id = ? ORDER BY id DESC LIMIT 200').bind(id).all();
          return json({ student: publicStudent(row), transactions: tx, settings });
        }
        if (method === 'DELETE' && parts.length === 3) {
          await db.batch([
            db.prepare('DELETE FROM students WHERE student_id = ?').bind(id),
            db.prepare('DELETE FROM transactions WHERE student_id = ?').bind(id),
            db.prepare('DELETE FROM sessions WHERE student_id = ?').bind(id),
          ]);
          return json({ ok: true });
        }
        if (method === 'POST' && parts[3] === 'adjust') {
          const amt = parseFloat(body.amount);
          if (!Number.isFinite(amt) || amt === 0) return err('Enter an amount (use a minus sign to take money out).');
          const bal = round2((row.bank_balance || 0) + amt);
          await db.prepare('UPDATE students SET bank_balance = ? WHERE student_id = ?').bind(bal, id).run();
          await addTx(db, id, String(body.description || (amt > 0 ? 'Deposit from teacher' : 'Charge from teacher')).slice(0, 80), amt, bal);
          return json({ ok: true, bank_balance: bal });
        }
        if (method === 'POST' && parts[3] === 'reset') {
          const stmts = [];
          if (body.budget) stmts.push(db.prepare('UPDATE students SET budget = ? WHERE student_id = ?').bind(JSON.stringify(DEFAULT_BUDGET), id));
          if (body.bank) {
            stmts.push(db.prepare('UPDATE students SET bank_balance = ?, months_closed = 0 WHERE student_id = ?').bind(settings.starting_balance, id));
            stmts.push(db.prepare('DELETE FROM transactions WHERE student_id = ?').bind(id));
          }
          if (stmts.length) await db.batch(stmts);
          return json({ ok: true });
        }
      }
    }

    return err('Not found', 404);
  } catch (e) {
    return err('Server error: ' + (e && e.message ? e.message : String(e)), 500);
  }
}
