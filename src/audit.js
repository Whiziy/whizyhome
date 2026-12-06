export function listAudit(db, { limit = 100, offset = 0 } = {}) {
  const size = Math.min(Math.max(Number(limit) || 100, 1), 500);
  const skip = Math.max(Number(offset) || 0, 0);
  const rows = db
    .prepare('SELECT id, at, actor, action, detail, ip FROM audit ORDER BY id DESC LIMIT ? OFFSET ?')
    .all(size, skip);
  const total = db.prepare('SELECT COUNT(*) AS n FROM audit').get().n;
  return { entries: rows, total, limit: size, offset: skip };
}

export function pruneAudit(db, keep = 5000) {
  const total = db.prepare('SELECT COUNT(*) AS n FROM audit').get().n;
  if (total <= keep) return { removed: 0 };
  db.prepare(
    'DELETE FROM audit WHERE id <= (SELECT id FROM audit ORDER BY id DESC LIMIT 1 OFFSET ?)',
  ).run(keep);
  return { removed: total - keep };
}
