import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createDiscoveryApi } from '../src/discovery-api.ts';
import { openSnapshotStore } from '../src/snapshot-store.ts';
import { modelsDevAdapter } from '../src/adapters/models-dev.ts';
const scope={...JSON.parse(readFileSync(new URL('../examples/unqualified.profile.json',import.meta.url),'utf8')).scope,
  providerId:'fixture',modelId:'a'};
test('catalog limits flow through refresh, SQLite, resolution and search',async()=>{
  const store=openSnapshotStore(':memory:');
  const token='fixture-token-not-a-real-credential-0000';
  const adapter=modelsDevAdapter({fixture:{models:{a:{modalities:{output:['text']},limit:{context:16384,output:2048}}}}});
  const server=createDiscoveryApi(store,[{id:'one',scope,adapter,ttlMs:60000}],token);
  await new Promise<void>(r=>server.listen(0,'127.0.0.1',r));
  const url='http://127.0.0.1:'+(server.address() as {port:number}).port;
  const headers={authorization:'Bearer '+token,'content-type':'application/json'};
  try {
    assert.equal((await fetch(url+'/v1/discovery/sources/one/refresh',{method:'POST',headers})).status,200);
    const search=async(minContextTokens:number)=>(await (await fetch(url+'/v1/catalog/search',{method:'POST',headers,
      body:JSON.stringify({scope:{consumerRef:scope.consumerRef,workspaceRef:scope.workspaceRef},
        required:['output.text'],limits:{minContextTokens}})})).json()).results[0];
    const result=await search(8192);
    assert.equal(result.status,'candidate');
    assert.equal(result.eligible,false);
    assert.equal(result.required.find((c:any)=>c.id==='minContextTokens').value,16384);
    assert.equal((await search(32768)).status,'excluded');
  } finally {server.closeAllConnections();await new Promise<void>(r=>server.close(()=>r()));store.close();}
});
