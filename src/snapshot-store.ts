import { DatabaseSync } from 'node:sqlite';
import { makeSnapshot, type Snapshot } from './snapshot.ts';

const validKey = (v: string) => /^[a-f0-9]{64}$/.test(v);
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
    if (version === 0) db.exec(`BEGIN IMMEDIATE;
      CREATE TABLE IF NOT EXISTS discovery_snapshots (
        id TEXT PRIMARY KEY, scope_key TEXT NOT NULL, adapter_id TEXT NOT NULL,
        observed_at TEXT NOT NULL, expires_at TEXT NOT NULL, payload TEXT NOT NULL
      ) STRICT;
      CREATE INDEX IF NOT EXISTS discovery_scope_idx
        ON discovery_snapshots(scope_key, adapter_id, observed_at DESC);
      PRAGMA user_version=1;
      COMMIT;`);
    else if (version !== 1) throw new Error('unsupported store version');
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
    close() { db.close(); }
  };
}
export type SnapshotStore = ReturnType<typeof openSnapshotStore>;
