import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { hashPassword } from './auth.js';

const SCHEMA = `
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  username TEXT NOT NULL UNIQUE,
  password TEXT NOT NULL,
  must_change INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  csrf TEXT NOT NULL,
  ip TEXT,
  user_agent TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  expires_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS apps (
  name TEXT PRIMARY KEY,
  manifest TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'stopped',
  pid INTEGER,
  installed_at TEXT
);

CREATE TABLE IF NOT EXISTS audit (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  at TEXT NOT NULL DEFAULT (datetime('now')),
  actor TEXT,
  action TEXT NOT NULL,
  detail TEXT,
  ip TEXT
);
`;

export function openDb(home) {
  const db = new DatabaseSync(path.join(home, 'panel.db'));
  db.exec('PRAGMA journal_mode = WAL');
  db.exec('PRAGMA foreign_keys = ON');
  db.exec(SCHEMA);

  const existing = db.prepare('SELECT COUNT(*) AS n FROM users').get();
  if (existing.n === 0) {
    db.prepare('INSERT INTO users (username, password, must_change) VALUES (?, ?, 1)')
      .run('admin', hashPassword('admin123'));
  }

  return { db, close: () => db.close() };
}

export function audit(db, { actor = null, action, detail = null, ip = null }) {
  db.prepare('INSERT INTO audit (actor, action, detail, ip) VALUES (?, ?, ?, ?)')
    .run(actor, action, detail, ip);
}
