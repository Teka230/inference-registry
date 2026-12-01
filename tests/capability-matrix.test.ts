import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { discoveryProfile } from '../src/discovery.ts';
import { makeSnapshot } from '../src/snapshot.ts';
import { resolveSnapshots } from '../src/resolve-snapshots.ts';
import { compareCatalog, discoveryEntry, trustedEntry } from '../src/capability-matrix.ts';
const example=JSON.parse(readFileSync(new URL('../examples/unqualified.profile.json',import.meta.url),'utf8'));
const scope=example.scope, at='2026-12-01T10:00:00.000Z', now=Date.parse(at);
const query={scope:{consumerRef:scope.consumerRef,workspaceRef:scope.workspaceRef}};
function observed(id='observed', source:'catalog'|'protocol'='protocol') {
  const p=discoveryProfile('fixture',scope,id,{capabilities:{'output.text':{support:'native',availability:'available',source}}},at);
  const s=makeSnapshot({schemaVersion:'discovery-snapshot/v1',adapterId:'fixture',profile:p,resources:[],expiresAt:'2026-12-01T11:00:00.000Z'});
  return discoveryEntry(resolveSnapshots([s],id,now)!);
}
function qualified() {
  const p=structuredClone(example);p.id='qualified';p.capabilities['output.text']={
    support:'native',availability:'available',authorization:'allowed',qualification:'passed',constraints:{},
    evidence:[{kind:'contract_test',ref:'fixture',scopeFingerprint:scope.fingerprint,observedAt:at,expiresAt:'2026-12-01T11:00:00.000Z'}]};
  return trustedEntry(p);
}
test('matrix compares all 89 capabilities without treating discovery as qualified',()=>{
  const matrix=compareCatalog([observed(),observed('catalog','catalog'),qualified()],query,now);
  assert.equal(matrix.rows.length,89);
  const row=matrix.rows.find(r=>r.id==='output.text')!;
  assert.deepEqual(row.cells.map(c=>c.status),['discovered','declared','qualified']);
  assert.deepEqual(row.cells.map(c=>c.eligible),[false,false,true]);
  assert.equal(matrix.rows.find(r=>r.id==='output.image')!.cells[0].status,'unknown');
});
test('matrix scope and profile selection never expose other workspaces',()=>{
  const q=qualified();q.profile.scope.workspaceRef='other';
  const matrix=compareCatalog([observed(),q],{...query,profileIds:['qualified','observed'],capabilityIds:['output.text']},now);
  assert.deepEqual(matrix.columns.map(c=>c.profileId),['observed']);
  assert.equal(matrix.rows.length,1);
});
test('invalid requests and duplicate IDs are rejected',()=>{
  assert.throws(()=>compareCatalog([],{...query,capabilityIds:['bogus']},now));
  assert.throws(()=>compareCatalog([],{...query,capabilityIds:null},now));
  assert.throws(()=>compareCatalog([observed(),observed()],query,now),/duplicate profile/);
  assert.throws(()=>compareCatalog([],{...query,scope:{}},now));
});
test('expired trusted proof is not qualified; returned data is detached',()=>{
  const entry=qualified();
  const result=compareCatalog([entry],{...query,capabilityIds:['output.text']},Date.parse('2026-12-01T12:00:00Z'));
  assert.equal(result.rows[0].cells[0].eligible,false);
  assert.ok(result.rows[0].cells[0].reasons.includes('no_fresh_scoped_proof'));
  result.columns[0].scope.consumerRef='changed';
  assert.equal(entry.profile.scope.consumerRef,scope.consumerRef);
});
