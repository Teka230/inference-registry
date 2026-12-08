import { DatabaseSync } from 'node:sqlite';
import { makeSnapshot, type Snapshot } from './snapshot.ts';

const validKey = (v: string) => /^[a-f0-9]{64}$/.test(v);
const validOwner = (v: string) => /^[A-Za-z0-9._~-]{1,64}$/.test(v);
function instant(now: number) {
  const at = new Date(now).toISOString();
  if (!Number.isFinite(Date.parse(at))) throw new Error('invalid refresh claim');
  return at;
}
function decode(row: any): Snapshot {
  const snapshot = makeSnapshot(JSON.parse(row.payload));
  if (snapshot.snapshotId !== row.id || snapshot.scopeKey !== row.scope_key ||
      snapshot.adapterId !== row.adapter_id || snapshot.profile.observedAt !== row.observed_at ||
      snapshot.expiresAt !== row.expires_at) throw new Error('snapshot integrity mismatch');
  return snapshot;
}
export function openSnapshotStore(path: string) {
  const db = new DatabaseSync(path);
  try {
    db.exec('PRAGMA busy_timeout=2000;');
    const version = Number(db.prepare('PRAGMA user_version').get()?.user_version);
    const snapshots = `CREATE TABLE IF NOT EXISTS discovery_snapshots (
        id TEXT PRIMARY KEY, scope_key TEXT NOT NULL, adapter_id TEXT NOT NULL,
        observed_at TEXT NOT NULL, expires_at TEXT NOT NULL, payload TEXT NOT NULL
      ) STRICT;
      CREATE INDEX IF NOT EXISTS discovery_scope_idx
        ON discovery_snapshots(scope_key, adapter_id, observed_at DESC);`;
    const leases = `CREATE TABLE IF NOT EXISTS refresh_leases (
        scope_key TEXT PRIMARY KEY, owner TEXT NOT NULL, expires_at TEXT NOT NULL
      ) STRICT;`;
    const migrate = (sql: string) => db.exec('BEGIN IMMEDIATE;'+sql+'PRAGMA user_version=2;COMMIT;');
    if (version === 0) migrate(snapshots+leases);
    else if (version === 1) migrate(leases);
    else if (version !== 2) throw new Error('unsupported store version');
  } catch (error) { db.close(); throw error; }
  const insert = db.prepare(`INSERT INTO discovery_snapshots
    (id,scope_key,adapter_id,observed_at,expires_at,payload)
    VALUES (?,?,?,?,?,?) ON CONFLICT(id) DO NOTHING`);
  const select = db.prepare('SELECT * FROM discovery_snapshots WHERE id=?');
  const latest = db.prepare(`SELECT s.* FROM discovery_snapshots s
    WHERE s.scope_key=? AND s.observed_at<=?
      AND NOT EXISTS (SELECT 1 FROM discovery_snapshots n
        WHERE n.scope_key=s.scope_key AND n.adapter_id=s.adapter_id
          AND n.observed_at<=? AND n.observed_at>s.observed_at)
    ORDER BY s.adapter_id,s.id LIMIT 1025`);
  return {
    append(input: unknown) {
      const snapshot = makeSnapshot(input);
      const { snapshotId, scopeKey, ...value } = snapshot;
      const payload = JSON.stringify(value);
      if (Buffer.byteLength(payload) > 2 * 1024 * 1024) throw new Error('snapshot too large');
      const inserted = Number(insert.run(snapshotId,scopeKey,snapshot.adapterId,
        snapshot.profile.observedAt,snapshot.expiresAt,payload).changes) === 1;
      return { snapshot: decode(select.get(snapshotId)), inserted };
    },
    get(id: string) {
      if (!validKey(id)) throw new Error('invalid snapshot id');
      const row = select.get(id);
      return row ? decode(row) : null;
    },
    latest(scopeKey: string, now = Date.now()) {
      if (!validKey(scopeKey) || !Number.isFinite(now)) throw new Error('invalid scope or time');
      const at = new Date(now).toISOString();
      const rows = latest.all(scopeKey,at,at);
      if (rows.length > 1024) throw new Error('too many current snapshots');
      return rows.map(decode);
    },
    claimRefresh(scopeKey: string, owner: string, ttlMs: number, now = Date.now()) {
      if (!validKey(scopeKey) || !validOwner(owner) || !Number.isSafeInteger(ttlMs) || ttlMs < 1000 || ttlMs > 30000 || !Number.isFinite(now))
        throw new Error('invalid refresh claim');
      const at = instant(now);
      db.exec('BEGIN IMMEDIATE');
      try {
        db.prepare('DELETE FROM refresh_leases WHERE expires_at<=?').run(at);
        if (db.prepare('SELECT owner FROM refresh_leases WHERE scope_key=?').get(scopeKey)) { db.exec('ROLLBACK'); return false; }
        if (Number(db.prepare('SELECT COUNT(*) AS n FROM refresh_leases').get().n) >= 4) { db.exec('ROLLBACK'); return false; }
        db.prepare('INSERT INTO refresh_leases (scope_key,owner,expires_at) VALUES (?,?,?)').run(scopeKey,owner,instant(now+ttlMs));
        db.exec('COMMIT');
        return true;
      } catch (error) { try { db.exec('ROLLBACK'); } catch { /* already closed */ } throw error; }
    },
    releaseRefresh(scopeKey: string, owner: string) {
      if (!validKey(scopeKey) || !validOwner(owner)) throw new Error('invalid refresh claim');
      db.prepare('DELETE FROM refresh_leases WHERE scope_key=? AND owner=?').run(scopeKey,owner);
    },
    refreshClaimed(scopeKey: string, now = Date.now()) {
      if (!validKey(scopeKey) || !Number.isFinite(now)) throw new Error('invalid refresh claim');
      return Boolean(db.prepare('SELECT 1 AS ok FROM refresh_leases WHERE scope_key=? AND expires_at>?').get(scopeKey,instant(now)));
    },
    close() { db.close(); }
  };
}
export type SnapshotStore = ReturnType<typeof openSnapshotStore>;
