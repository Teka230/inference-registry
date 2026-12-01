import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createDiscoveryApi } from '../src/discovery-api.ts';
import { openSnapshotStore } from '../src/snapshot-store.ts';
const scope=JSON.parse(readFileSync(new URL('../examples/unqualified.profile.json',import.meta.url),'utf8')).scope;
test('authenticated explicit refresh persists and reads passive snapshots',async()=>{
  const store=openSnapshotStore(':memory:');
  const token='fixture-token-not-a-real-credential-0000';
  let calls=0,broken=false;
  const server=createDiscoveryApi(store,[{id:'fixture',scope,ttlMs:60000,adapter:{id:'fixture',async discover(){
    calls++; if(broken) throw new Error('private');
    return {inventories:{models:{state:'complete',refs:['a'],source:'protocol'}}};
  }}}],token);
  await new Promise<void>(r=>server.listen(0,'127.0.0.1',r));
  const url='http://127.0.0.1:'+(server.address() as {port:number}).port+'/v1/discovery/sources';
  const headers={authorization:'Bearer '+token};
  try {
    assert.equal((await fetch(url)).status,401);
    assert.equal((await fetch(url,{headers:{...headers,origin:'https://example.com'}})).status,403);
    assert.equal((await fetch(url+'/fixture',{headers})).status,200);
    assert.equal(calls,0);
    assert.equal((await fetch(url+'/fixture/refresh',{method:'POST',headers,body:'{}'})).status,400);
    assert.equal(calls,0);
    assert.equal((await fetch(url+'/fixture/refresh',{method:'POST',headers})).status,200);
    const resolved=await (await fetch(url+'/fixture',{headers})).json();
    assert.deepEqual(resolved.profile.resourceInventories.models.refs,['a']);
    assert.equal(calls,1);
    broken=true;
    await new Promise(r=>setTimeout(r,5));
    assert.equal((await fetch(url+'/fixture/refresh',{method:'POST',headers})).status,503);
    const failed=await (await fetch(url+'/fixture',{headers})).json();
    assert.deepEqual(Object.keys(failed.profile.resourceInventories),[]);
  } finally {server.closeAllConnections();await new Promise<void>(r=>server.close(()=>r()));store.close();}
});
