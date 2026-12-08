import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createDiscoveryApi } from '../src/discovery-api.ts';
import { discoveryProfile } from '../src/discovery.ts';
import { openSnapshotStore } from '../src/snapshot-store.ts';
import { makeSnapshot } from '../src/snapshot.ts';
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
    assert.equal((await fetch(url,{headers:{...headers,'sec-fetch-site':'cross-site'}})).status,403);
    assert.equal((await fetch(url,{headers:{'sec-fetch-site':'same-origin'}})).status,401);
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
test('rejects unroutable IDs and duplicate adapter scope bindings',()=>{
  const store=openSnapshotStore(':memory:');
  const token='fixture-token-not-a-real-credential-0000';
  const source={id:'fixture',scope,ttlMs:60000,adapter:{id:'fixture',async discover(){return {};}}};
  try {
    assert.throws(()=>createDiscoveryApi(store,[{...source,id:'a/b'}],token),/invalid configured source/);
    assert.throws(()=>createDiscoveryApi(store,[source,{...source,id:'another'}],token),/duplicate scope adapter binding/);
  } finally {store.close();}
});
test('overlapping refreshes on a configured scope are refused',async()=>{
  const store=openSnapshotStore(':memory:');
  const token='fixture-token-not-a-real-credential-0000';
  let release:()=>void=()=>{};
  let entered:()=>void=()=>{};
  const started=new Promise<void>(r=>{entered=r;});
  const gate=new Promise<void>(r=>{release=r;});
  const server=createDiscoveryApi(store,[{id:'fixture',scope,ttlMs:60000,adapter:{id:'fixture',async discover(){
    entered();await gate;return {};
  }}}],token);
  await new Promise<void>(r=>server.listen(0,'127.0.0.1',r));
  const url='http://127.0.0.1:'+(server.address() as {port:number}).port+'/v1/discovery/sources/fixture/refresh';
  const options={method:'POST',headers:{authorization:'Bearer '+token}};
  try {
    const first=fetch(url,options); await started;
    assert.equal((await fetch(url,options)).status,409);
    release(); assert.equal((await first).status,200);
  } finally {release();server.closeAllConnections();await new Promise<void>(r=>server.close(()=>r()));store.close();}
});
test('refresh claims are shared by processes that open the same file',{timeout:15000},async()=>{
  const dir=mkdtempSync(join(tmpdir(),'ir-refresh-')); const path=join(dir,'registry.db');
  const token='fixture-token-not-a-real-credential-0000';
  const at=new Date().toISOString();
  const scopeKey=makeSnapshot({schemaVersion:'discovery-snapshot/v1',adapterId:'fixture',
    profile:discoveryProfile('fixture',scope,'fixture',{},at),
    expiresAt:new Date(Date.parse(at)+60000).toISOString(),resources:[]}).scopeKey;
  const storeA=openSnapshotStore(path); const storeB=openSnapshotStore(path);
  let release:()=>void=()=>{}; let entered:()=>void=()=>{}; let callsA=0, callsB=0;
  const started=new Promise<void>(r=>{entered=r;});
  const gate=new Promise<void>(r=>{release=r;});
  const serverA=createDiscoveryApi(storeA,[{id:'fixture',scope,ttlMs:60000,adapter:{id:'fixture',async discover(){
    callsA++; entered(); await gate; return {};
  }}}],token);
  const serverB=createDiscoveryApi(storeB,[{id:'fixture',scope,ttlMs:60000,adapter:{id:'fixture',async discover(){
    callsB++; return {};
  }}}],token);
  await new Promise<void>(r=>serverA.listen(0,'127.0.0.1',r));
  await new Promise<void>(r=>serverB.listen(0,'127.0.0.1',r));
  const portA=(serverA.address() as {port:number}).port, portB=(serverB.address() as {port:number}).port;
  const headers={authorization:'Bearer '+token};
  const refresh=(port:number)=>fetch('http://127.0.0.1:'+port+'/v1/discovery/sources/fixture/refresh',{method:'POST',headers});
  const storeUrl=JSON.stringify(fileURLToPath(new URL('../src/snapshot-store.ts',import.meta.url)));
  let active: ReturnType<typeof spawn> | undefined;
  const claim=()=>new Promise<number>((resolve,reject)=>{
    const child=spawn(process.execPath,['--experimental-strip-types','--input-type=module','--eval',
      `import { openSnapshotStore } from ${storeUrl};
       const store=openSnapshotStore(process.env.IR_DB);
       const ok=store.claimRefresh(process.env.IR_KEY,'child',15000);
       if (ok) store.releaseRefresh(process.env.IR_KEY,'child');
       store.close(); process.exit(ok?0:2);`],
      {env:{...process.env,IR_DB:path,IR_KEY:scopeKey}});
    active=child;
    let stderr=''; child.stderr.setEncoding('utf8'); child.stderr.on('data',chunk=>{stderr+=chunk;});
    child.on('error',reject);
    child.on('close',code=>{ active=undefined; if (code===0||code===2) resolve(code); else reject(new Error(stderr||String(code))); });
  });
  try {
    const first=refresh(portA); await started;
    assert.equal(await claim(),2);
    assert.equal((await refresh(portB)).status,409);
    const listed=await (await fetch('http://127.0.0.1:'+portB+'/v1/discovery/sources',{headers})).json();
    assert.equal(listed[0].refreshing,true);
    assert.equal(callsB,0);
    release();
    assert.equal((await first).status,200);
    assert.equal(await claim(),0);
    assert.equal((await refresh(portB)).status,200);
    assert.equal(callsA,1);
    assert.equal(callsB,1);
    assert.equal((await (await fetch('http://127.0.0.1:'+portA+'/v1/discovery/sources',{headers})).json())[0].refreshing,false);
  } finally { release(); active?.kill(); serverA.closeAllConnections(); serverB.closeAllConnections();
    await new Promise<void>(r=>serverA.close(()=>r())); await new Promise<void>(r=>serverB.close(()=>r()));
    storeA.close(); storeB.close(); rmSync(dir,{recursive:true,force:true}); }
});
