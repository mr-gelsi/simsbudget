-- Optional: the app creates these tables automatically on first use.
CREATE TABLE IF NOT EXISTS students (
  student_id TEXT PRIMARY KEY,
  first_name TEXT DEFAULT '', last_name TEXT DEFAULT '', period TEXT DEFAULT '',
  bank_balance REAL DEFAULT 0, months_closed INTEGER DEFAULT 0,
  budget TEXT DEFAULT '{}', updated_at TEXT, last_login TEXT);

CREATE TABLE IF NOT EXISTS transactions (
  id INTEGER PRIMARY KEY AUTOINCREMENT, student_id TEXT, created_at TEXT,
  description TEXT, amount REAL, balance REAL);

CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT);

CREATE TABLE IF NOT EXISTS sessions (token TEXT PRIMARY KEY, role TEXT, student_id TEXT, created_at TEXT);

CREATE INDEX IF NOT EXISTS idx_tx_student ON transactions(student_id);
