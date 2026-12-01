import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { discoveryProfile } from '../src/discovery.ts';
import { makeSnapshot } from '../src/snapshot.ts';
const scope = JSON.parse(readFileSync(new URL('../examples/unqualified.profile.json', import.meta.url),'utf8')).scope;
const at = '2026-12-01T10:00:00.000Z';
function fixture() {
  return { schemaVersion: 'discovery-snapshot/v1', adapterId: 'fixture', expiresAt: '2026-12-01T11:00:00.000Z',
    profile: discoveryProfile('fixture',scope,'p',{ inventories: {
      models: { state:'complete',refs:['a'],source:'protocol' }
    }},at), resources:[{kind:'models',ref:'a',metadata:{contextTokens:8192}}] };
}
test('snapshot content identity is stable and scope is separate', () => {
  const x = fixture(); const a = makeSnapshot(x);
  assert.equal(a.snapshotId,makeSnapshot({...x,resources:[{metadata:{contextTokens:8192},ref:'a',kind:'models'}]}).snapshotId);
  x.profile.scope.workspaceRef = 'other';
  assert.notEqual(makeSnapshot(x).scopeKey,a.scopeKey);
});
test('descriptors must be listed and metadata typed', () => {
  const x = fixture(); x.resources[0].ref = 'unknown';
  assert.throws(()=>makeSnapshot(x),/unlisted/);
  const y = fixture(); y.resources[0].metadata.contextTokens = -1;
  assert.throws(()=>makeSnapshot(y),/metadata/);
});
test('snapshot rejects injected rights, provenance and expired lifetime', () => {
  const x = fixture(); x.profile.resourceInventories.models.evidence[0].ref = 'raw-secret';
  assert.throws(()=>makeSnapshot(x),/provenance/);
  const y = fixture(); y.expiresAt = at;
  assert.throws(()=>makeSnapshot(y),/lifetime/);
  const z = fixture(); z.profile.capabilities['output.text'] = {support:'native',availability:'available',
    authorization:'allowed',qualification:'untested',constraints:{},evidence:z.profile.resourceInventories.models.evidence};
  assert.throws(()=>makeSnapshot(z),/rights/);
});
