import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createExplorerServer} from '../src/explorer-server.ts';
const token='fixture-token-not-a-real-credential-0000';
test('explorer pins scope, protects same-origin reads and hides token',async()=>{
  let calls=0;
  const server=createExplorerServer({token,scope:{consumerRef:'fixture',workspaceRef:null},fetcher:async(url,init)=>{
    calls++;assert.equal(url,'http://127.0.0.1:8789/v1/catalog/compare');
    assert.equal(new Headers(init?.headers).get('authorization'),'Bearer '+token);
    assert.deepEqual(JSON.parse(String(init?.body)).scope,{consumerRef:'fixture',workspaceRef:null});
    return Response.json({schemaVersion:'capability-matrix/v1',columns:[],rows:[]});
  }},{'/':{body:'<main>Explorer</main>',contentType:'text/html; charset=utf-8'}});
  await new Promise<void>(r=>server.listen(0,'127.0.0.1',r));
  const url='http://127.0.0.1:'+(server.address() as {port:number}).port;
  const post=(body:unknown,headers:Record<string,string>={})=>fetch(url+'/api/compare',{method:'POST',
    headers:{origin:url,'x-ir-explorer':'1','content-type':'application/json',...headers},body:JSON.stringify(body)});
  try {
    const html=await fetch(url);
    assert.equal(html.status,200);assert.ok(html.headers.get('content-security-policy')?.includes("frame-ancestors 'none'"));
    assert.ok(!(await html.text()).includes(token));
    assert.equal((await fetch(url+'/api/taxonomy')).status,200);
    assert.equal((await fetch(url,{headers:{origin:'https://example.com'}})).status,403);
    assert.equal((await post({capabilityIds:['output.text']},{origin:'https://example.com'})).status,403);
    assert.equal((await post({capabilityIds:['output.text']},{'x-ir-explorer':'0'})).status,403);
    assert.equal((await post({capabilityIds:['output.text'],scope:{consumerRef:'other'}})).status,400);
    assert.equal(calls,0);
    const good=await post({capabilityIds:['output.text']});
    assert.equal(good.status,200);assert.ok(!(await good.text()).includes(token));assert.equal(calls,1);
    assert.equal((await fetch(url+'/v1/discovery/sources/fixture/refresh',{method:'POST'})).status,404);
  }finally{server.closeAllConnections();await new Promise<void>(r=>server.close(()=>r()));}
});
