import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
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
