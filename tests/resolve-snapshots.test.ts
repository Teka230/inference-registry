import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { discoveryProfile } from '../src/discovery.ts';
import { makeSnapshot } from '../src/snapshot.ts';
import { resolveSnapshots } from '../src/resolve-snapshots.ts';
const scope=JSON.parse(readFileSync(new URL('../examples/unqualified.profile.json',import.meta.url),'utf8')).scope;
const at='2026-12-01T10:00:00.000Z', end='2026-12-01T13:00:00.000Z', now=Date.parse('2026-12-01T12:00:00Z');
function snapshot(id:string,support:'native'|'unsupported',refs:string[],observed=at,expires=end) {
  return makeSnapshot({schemaVersion:'discovery-snapshot/v1',adapterId:id,expiresAt:expires,
    profile:discoveryProfile(id,scope,'p',{capabilities:{'output.text':{support,availability:'unknown',source:'protocol'}},
      inventories:{models:{state:'complete',refs,source:'protocol'}}},observed),resources:[]});
}
test('contradictory claims stay unknown; conflicting complete lists become partial',()=>{
  const r=resolveSnapshots([snapshot('a','native',['a']),snapshot('b','unsupported',['b'])],'p',now)!;
  assert.equal(r.profile.capabilities['output.text'].support,'unknown');
  assert.equal(r.profile.resourceInventories.models.state,'partial');
  assert.deepEqual(r.profile.resourceInventories.models.refs,['a','b']);
  assert.ok(r.conflicts.includes('output.text:support'));
  assert.equal(r.profile.capabilities['output.text'].authorization,'unknown');
});
test('expired latest never resurrects an older observation',()=>{
  const r=resolveSnapshots([snapshot('a','native',['a']),snapshot('a','unsupported',[],
    '2026-12-01T10:30:00.000Z','2026-12-01T11:00:00.000Z')],'p',now)!;
  assert.deepEqual(Object.keys(r.profile.capabilities),[]);
  assert.equal(r.snapshotIds.length,0);
});
test('future snapshots and conflicting scope are not silently accepted',()=>{
  const a=snapshot('a','native',['a']), b=snapshot('a','unsupported',[],'2026-12-01T12:30:00.000Z');
  assert.equal(resolveSnapshots([a,b],'p',now)!.profile.capabilities['output.text'].support,'native');
  const {snapshotId,scopeKey,...raw}=b; raw.profile.scope.workspaceRef='other';
  assert.throws(()=>resolveSnapshots([a,makeSnapshot(raw)],'p',now),/mixed snapshot scopes/);
});
