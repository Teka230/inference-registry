import {test} from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {fileURLToPath} from 'node:url';
import {readFileSync} from 'node:fs';
import {createDiscoveryApi,openSnapshotStore,modelsDevAdapter} from '../src/index.ts';
const scope={...JSON.parse(readFileSync(new URL('../examples/unqualified.profile.json',import.meta.url),'utf8')).scope,
  providerId:'fixture',modelId:'a'};
const token='fixture-token-not-a-real-credential-0000';
test('real MCP subprocess reads persisted catalog over authenticated loopback',{timeout:15000},async()=>{
  const store=openSnapshotStore(':memory:');
  const adapter=modelsDevAdapter({fixture:{models:{a:{modalities:{output:['text']},limit:{context:16384}}}}});
  let calls=0;
  const server=createDiscoveryApi(store,[{id:'fixture',scope,ttlMs:60000,adapter:{
    id:adapter.id,async discover(context){calls++;return adapter.discover(context);}
  }}],token);
  await new Promise<void>(r=>server.listen(0,'127.0.0.1',r));
  const port=(server.address() as {port:number}).port;
  const child=spawn(process.execPath,['--experimental-strip-types',fileURLToPath(new URL('../src/mcp-stdio.ts',import.meta.url))],{
    env:{...process.env,IR_MCP_TOKEN:token,IR_MCP_PORT:String(port),IR_MCP_SCOPE:JSON.stringify({consumerRef:scope.consumerRef,workspaceRef:scope.workspaceRef})},
    stdio:['pipe','pipe','pipe']
  });
  const closed=once(child,'close');
  let stderr='';child.stderr.setEncoding('utf8');child.stderr.on('data',s=>{stderr+=s;});
  let output='';child.stdout.setEncoding('utf8');child.stdout.on('data',s=>{output+=s;});
  const req=(id:number,method:string,params?:unknown)=>({jsonrpc:'2.0',id,method,params});
  try {
    assert.equal((await fetch('http://127.0.0.1:'+port+'/v1/discovery/sources/fixture/refresh',
      {method:'POST',headers:{authorization:'Bearer '+token}})).status,200);
    child.stdin.end([
      req(1,'initialize',{protocolVersion:'2025-11-25',capabilities:{},clientInfo:{name:'fixture',version:'1'}}),
      {jsonrpc:'2.0',method:'notifications/initialized'},
      req(2,'tools/list'),
      req(3,'tools/call',{name:'registry_search',arguments:{required:['output.text'],limits:{minContextTokens:8192}}}),
      req(4,'tools/call',{name:'registry_compare',arguments:{capabilityIds:['output.text'],scope:{consumerRef:'other'}}})
    ].map(v=>JSON.stringify(v)).join('\n')+'\n');
    const [code]=await closed;
    assert.equal(code,0);assert.ok(!stderr.includes(token));assert.ok(!output.includes(token));
    const messages=output.trim().split('\n').map(s=>JSON.parse(s));
    assert.deepEqual(messages.map(m=>m.id),[1,2,3,4]);
    assert.equal(messages[1].result.tools.length,3);
    const result=messages[2].result.structuredContent.results[0];
    assert.equal(result.status,'candidate');assert.equal(result.eligible,false);
    assert.equal(result.required.find((c:any)=>c.id==='minContextTokens').value,16384);
    assert.equal(messages[3].result.isError,true);assert.equal(calls,1);
  } finally {
    child.kill();await closed.catch(()=>{});
    server.closeAllConnections();await new Promise<void>(r=>server.close(()=>r()));store.close();
  }
});
