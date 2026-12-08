import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { discoveryProfile } from '../src/discovery.ts';
import { openSnapshotStore } from '../src/snapshot-store.ts';
const scope = JSON.parse(readFileSync(new URL('../examples/unqualified.profile.json',import.meta.url),'utf8')).scope;
function input(at: string, refs: string[], adapterId = 'fixture') {
  return { schemaVersion:'discovery-snapshot/v1',adapterId,expiresAt:'2026-12-01T13:00:00.000Z',
    profile:discoveryProfile(adapterId,scope,'p',{inventories:{models:{state:'complete',refs,source:'protocol'}}},at),resources:[] };
}
const t1='2026-12-01T10:00:00.000Z',t2='2026-12-01T11:00:00.000Z';
test('SQLite persists and deduplicates immutable snapshots',()=>{
  const dir=mkdtempSync(join(tmpdir(),'ir-store-')); const path=join(dir,'registry.db');
  try {
    const a=openSnapshotStore(path);
    const first=a.append(input(t1,['a']));
    assert.equal(first.inserted,true); assert.equal(a.append(input(t1,['a'])).inserted,false);
    a.close();
    const b=openSnapshotStore(path);
    try { assert.deepEqual(b.get(first.snapshot.snapshotId),first.snapshot); }
    finally { b.close(); }
  } finally { rmSync(dir,{recursive:true,force:true}); }
});
test('latest observations retain ties and isolate scopes',()=>{
  const store=openSnapshotStore(':memory:');
  try {
    const a=store.append(input(t1,['a'])).snapshot;
    store.append(input(t2,['b'])); store.append(input(t2,['c'])); store.append(input(t1,['d'],'other'));
    assert.equal(store.latest(a.scopeKey,Date.parse(t1)).length,2);
    assert.equal(store.latest(a.scopeKey,Date.parse(t2)).length,3);
    const x=input(t2,['e']); x.profile.scope.workspaceRef='other';
    const b=store.append(x).snapshot;
    assert.equal(store.latest(b.scopeKey,Date.parse(t2)).length,1);
    assert.equal(store.latest(a.scopeKey,Date.parse('2026-12-01T14:00:00Z')).length,3);
  } finally { store.close(); }
});
test('refresh claims expire, cap at four and migrate a version 1 file',()=>{
  const dir=mkdtempSync(join(tmpdir(),'ir-lease-')); const path=join(dir,'registry.db');
  const key=(n:number)=>n.toString(16).padStart(64,'0');
  const now=Date.parse('2026-12-08T12:00:00.000Z');
  const legacy=new DatabaseSync(path);
  legacy.exec(`BEGIN IMMEDIATE;
    CREATE TABLE discovery_snapshots (
      id TEXT PRIMARY KEY, scope_key TEXT NOT NULL, adapter_id TEXT NOT NULL,
      observed_at TEXT NOT NULL, expires_at TEXT NOT NULL, payload TEXT NOT NULL
    ) STRICT;
    CREATE INDEX discovery_scope_idx ON discovery_snapshots(scope_key, adapter_id, observed_at DESC);
    PRAGMA user_version=1; COMMIT;`);
  legacy.close();
  const store=openSnapshotStore(path);
  try {
    assert.equal(store.claimRefresh(key(1),'owner-a',15000,now),true);
    assert.equal(store.claimRefresh(key(1),'owner-b',15000,now),false);
    assert.equal(store.refreshClaimed(key(1),now+14999),true);
    store.releaseRefresh(key(1),'owner-b');
    assert.equal(store.refreshClaimed(key(1),now),true);
    assert.equal(store.refreshClaimed(key(1),now+15000),false);
    assert.equal(store.claimRefresh(key(1),'owner-b',15000,now+15000),true);
    store.releaseRefresh(key(1),'owner-a');
    assert.equal(store.refreshClaimed(key(1),now+15000),true);
    store.releaseRefresh(key(1),'owner-b');
    for (let n=1;n<=4;n++) assert.equal(store.claimRefresh(key(n),'owner-a',15000,now),true);
    assert.equal(store.claimRefresh(key(5),'owner-a',15000,now),false);
    store.releaseRefresh(key(1),'owner-a');
    assert.equal(store.claimRefresh(key(5),'owner-b',15000,now),true);
    assert.throws(()=>store.claimRefresh('zz','owner-a',15000,now),/invalid refresh claim/);
    assert.throws(()=>store.claimRefresh(key(1),'',15000,now),/invalid refresh claim/);
    assert.throws(()=>store.releaseRefresh(key(1),'nope!'),/invalid refresh claim/);
    store.close();
    const check=new DatabaseSync(path);
    assert.equal(Number(check.prepare('PRAGMA user_version').get().user_version),2);
    check.close();
    const broken=join(dir,'broken.db');
    const old=new DatabaseSync(broken);
    old.exec('PRAGMA user_version=9');
    old.close();
    assert.throws(()=>openSnapshotStore(broken),/unsupported store version/);
  } finally { try { store.close(); } catch { /* already closed */ } rmSync(dir,{recursive:true,force:true}); }
});
