const { DatabaseSync } = require('node:sqlite');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const bcrypt = require('bcryptjs');

// In the bundled .exe (Node SEA) __dirname is the exe's dir; in dev it's the project dir.
const APP_ROOT = fs.existsSync(path.join(__dirname, 'db.js')) ? __dirname : path.dirname(process.execPath);
const DB_PATH = path.join(APP_ROOT, 'data.db');
const db = new DatabaseSync(DB_PATH);
db.exec('PRAGMA journal_mode = WAL;');
db.exec('PRAGMA foreign_keys = ON;');

// ---------- schema ----------
db.exec(`
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  username TEXT UNIQUE NOT NULL,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL CHECK(role IN ('engineer','operator')),
  email TEXT,
  full_name TEXT
);

CREATE TABLE IF NOT EXISTS tools (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  serial_number TEXT UNIQUE NOT NULL,
  tool_type TEXT NOT NULL CHECK(tool_type IN ('Torque Wrench','Screwdriver')),
  brand TEXT,
  model TEXT,
  torque_min REAL,
  torque_max REAL,
  unit TEXT DEFAULT 'N·m',
  last_calibration TEXT,
  next_calibration TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active','inactive')),
  notes TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS calibration_logs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  serial_number TEXT NOT NULL,
  torque_value REAL NOT NULL,
  result TEXT NOT NULL CHECK(result IN ('pass','fail')),
  calibrated_by TEXT,
  calibrated_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY(serial_number) REFERENCES tools(serial_number)
);

CREATE TABLE IF NOT EXISTS alert_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  sent_at TEXT NOT NULL DEFAULT (datetime('now')),
  subject TEXT,
  recipients TEXT,
  tools_count INTEGER,
  success INTEGER,
  error TEXT
);

CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
`);

// ---------- settings ----------
const setSetting = db.prepare(`
  INSERT INTO settings(key,value) VALUES(?,?)
  ON CONFLICT(key) DO UPDATE SET value=excluded.value`);

function getSetting(key, def) {
  const r = db.prepare('SELECT value FROM settings WHERE key=?').get(key);
  return r ? r.value : def;
}
function setSettings(entries) {
  for (const [k, v] of Object.entries(entries)) setSetting.run(k, String(v));
}

// seed defaults
setSettings({
  smtp_host: getSetting('smtp_host', 'smtp.office365.com'),
  smtp_port: getSetting('smtp_port', '587'),
  smtp_user: getSetting('smtp_user', ''),
  smtp_pass: getSetting('smtp_pass', ''),
  notify_to: getSetting('notify_to', ''),
  soon_days: getSetting('soon_days', '15'),
  notify_channel: getSetting('notify_channel', 'email'),
  teams_webhook: getSetting('teams_webhook', ''),
});

// ---------- alert_log schema upgrade (safe on new and old DBs) ----------
try { db.exec(`ALTER TABLE alert_log ADD COLUMN channel TEXT DEFAULT 'email'`); } catch { /* column already exists */ }

// ---------- users ----------
const seedAdmin = db.prepare('SELECT id FROM users WHERE username=?').get('admin');
if (!seedAdmin) {
  const hash = bcrypt.hashSync('admin123', 10);
  db.prepare('INSERT INTO users(username,password_hash,role,email,full_name) VALUES(?,?,?,?,?)')
    .run('admin', hash, 'engineer', '', 'System Admin');
}

// ---------- serial numbers ----------
function generateSerial() {
  const ts = Date.now().toString(36).toUpperCase();
  const rand = crypto.randomBytes(3).toString('hex').toUpperCase();
  return `TQ-${ts}-${rand}`;
}

// ---------- status helpers ----------
function daysUntil(dateStr) {
  const d = new Date(dateStr + 'T00:00:00');
  const now = new Date(); now.setHours(0, 0, 0, 0);
  return Math.round((d - now) / 86400000);
}

function statusOf(tool) {
  if (tool.status === 'inactive') return 'inactive';
  const days = daysUntil(tool.next_calibration);
  const soon = parseInt(getSetting('soon_days', '15'), 10);
  if (days < 0) return 'overdue';
  if (days <= soon) return `due_in_${days}`;
  return 'active';
}

module.exports = { db, dbPath: DB_PATH, getSetting, setSettings, generateSerial, daysUntil, statusOf };
