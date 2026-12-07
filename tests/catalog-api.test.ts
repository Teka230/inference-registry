import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createDiscoveryApi } from '../src/discovery-api.ts';
import { openSnapshotStore } from '../src/snapshot-store.ts';
const example=JSON.parse(readFileSync(new URL('../examples/unqualified.profile.json',import.meta.url),'utf8'));
const scope=example.scope;
test('catalog API is authenticated, scoped and read-only; refresh updates matrix',async()=>{
  const store=openSnapshotStore(':memory:');
  const token='fixture-token-not-a-real-credential-0000';
  let calls=0;
  const adapter={id:'fixture',async discover(){calls++;return {capabilities:{
    'output.text':{support:'native' as const,availability:'available' as const,source:'protocol' as const}
  }};}};
  const server=createDiscoveryApi(store,[{id:'one',scope,adapter,ttlMs:60000},
    {id:'other',scope:{...scope,workspaceRef:'other'},adapter,ttlMs:60000}],token);
  await new Promise<void>(r=>server.listen(0,'127.0.0.1',r));
  const url='http://127.0.0.1:'+(server.address() as {port:number}).port;
  const headers={authorization:'Bearer '+token,'content-type':'application/json'};
  const query={scope:{consumerRef:scope.consumerRef,workspaceRef:scope.workspaceRef}};
  const post=(path:string,body:unknown,extra={})=>fetch(url+path,{method:'POST',headers:{...headers,...extra},body:JSON.stringify(body)});
  try {
    assert.equal((await post('/v1/catalog/compare',query,{authorization:'wrong'})).status,401);
    assert.equal((await post('/v1/catalog/compare',query,{origin:'https://example.com'})).status,403);
    assert.equal((await post('/v1/catalog/compare',{scope:{}})).status,400);
    const before=await (await post('/v1/catalog/compare',{...query,capabilityIds:['output.text']})).json();
    assert.deepEqual(before.columns.map((c:any)=>c.profileId),['one']);
    assert.equal(before.rows[0].cells[0].status,'unknown');
    assert.equal(calls,0);
    assert.equal((await fetch(url+'/v1/discovery/sources/one/refresh',{method:'POST',headers})).status,200);
    const after=await (await post('/v1/catalog/search',{...query,required:['output.text']})).json();
    assert.equal(after.results[0].status,'candidate');
    assert.equal(after.results[0].eligible,false);
    assert.equal(calls,1);
    assert.equal((await post('/v1/catalog/compare',{...query,capabilityIds:['unknown']})).status,400);
    assert.equal((await post('/v1/catalog/compare',{pad:'x'.repeat(66000)})).status,413);
  } finally {server.closeAllConnections();await new Promise<void>(r=>server.close(()=>r()));store.close();}
});
test('catalog rejects trusted profile IDs colliding with discovery sources',()=>{
  const store=openSnapshotStore(':memory:');
  try {
    assert.throws(()=>createDiscoveryApi(store,[{id:example.id,scope,ttlMs:60000,
      adapter:{id:'fixture',async discover(){return {};}}}],'fixture-token-not-a-real-credential-0000',
      {trustedProfiles:[example]}),/duplicate catalog profile ID/);
  } finally {store.close();}
});
