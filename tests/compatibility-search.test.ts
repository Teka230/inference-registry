import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { discoveryProfile } from '../src/discovery.ts';
import { makeSnapshot } from '../src/snapshot.ts';
import { resolveSnapshots } from '../src/resolve-snapshots.ts';
import { discoveryEntry, trustedEntry } from '../src/capability-matrix.ts';
import { searchCatalog } from '../src/compatibility-search.ts';
const example=JSON.parse(readFileSync(new URL('../examples/unqualified.profile.json',import.meta.url),'utf8'));
const scope={...example.scope,modelId:'a'}, at='2026-12-01T10:00:00.000Z', now=Date.parse(at);
const q={scope:{consumerRef:scope.consumerRef,workspaceRef:scope.workspaceRef},required:['output.text']};
function observed() {
  const profile=discoveryProfile('fixture',scope,'observed',{capabilities:{'output.text':{support:'native',availability:'unknown',source:'catalog'}},
    inventories:{models:{state:'complete',refs:['a','b'],source:'catalog'},tools:{state:'partial',refs:['read'],source:'protocol'}}},at);
  const s=makeSnapshot({schemaVersion:'discovery-snapshot/v1',adapterId:'fixture',profile,expiresAt:'2026-12-01T11:00:00.000Z',
    resources:[{kind:'models',ref:'a',metadata:{contextTokens:8192,outputTokens:2048}},{kind:'models',ref:'b',metadata:{contextTokens:65536}}]});
  return discoveryEntry(resolveSnapshots([s],'observed',now)!);
}
function qualified() {
  const p=structuredClone(example);p.id='qualified';p.capabilities['output.text']={
    support:'native',availability:'available',authorization:'allowed',qualification:'passed',constraints:{},
    evidence:[{kind:'contract_test',ref:'fixture',scopeFingerprint:example.scope.fingerprint,observedAt:at,expiresAt:'2026-12-01T11:00:00.000Z'}]};
  return trustedEntry(p);
}
test('search separates potential candidates from qualified eligibility',()=>{
  const entries=[observed(),qualified()];
  const results=searchCatalog(entries,q,now).results;
  assert.deepEqual(results.map(r=>r.status),['candidate','eligible']);
  assert.deepEqual(results.map(r=>r.eligible),[false,true]);
  assert.deepEqual(results.map(r=>r.scope),entries.map(e=>e.profile.scope));
});
test('limits use only selected model; missing measurements remain unknown',()=>{
  const e=observed();
  assert.equal(searchCatalog([e],{...q,limits:{minContextTokens:8192,minOutputTokens:2048}},now).results[0].status,'candidate');
  assert.equal(searchCatalog([e],{...q,limits:{minContextTokens:8193}},now).results[0].status,'excluded');
  const r=searchCatalog([e],{...q,limits:{maxLatencyMs:1000,minRemainingRequests:1}},now).results[0];
  assert.equal(r.status,'unknown');assert.ok(r.required.filter(c=>c.kind==='limit').every(c=>c.state==='unknown'));
});
test('resource presence is not invocation permission and partial absence is unknown',()=>{
  const e=observed();
  assert.equal(searchCatalog([e],{...q,resources:[{kind:'tools',ref:'read'}]},now).results[0].status,'candidate');
  assert.equal(searchCatalog([e],{...q,resources:[{kind:'tools',ref:'write'}]},now).results[0].status,'unknown');
  assert.equal(searchCatalog([e],{...q,resources:[{kind:'models',ref:'absent'}]},now).results[0].status,'excluded');
  assert.equal(searchCatalog([qualified()],{...q,resources:[{kind:'tools',ref:'read'}]},now).results[0].eligible,false);
});
test('known denial excludes candidates and bad constraints fail closed',()=>{
  const e=qualified();e.profile.capabilities['output.text'].authorization='denied';
  assert.equal(searchCatalog([e],q,now).results[0].status,'excluded');
  for(const limits of [{minContextTokens:-1},{maxLatencyMs:1.5},{bogus:1},null])
    assert.throws(()=>searchCatalog([], {...q,limits},now),/limits/);
  assert.throws(()=>searchCatalog([], {...q,preferred:['output.text']},now),/selection/);
});
