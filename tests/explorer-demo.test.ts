import {test} from 'node:test';
import assert from 'node:assert/strict';
import {explorerAssets} from '../src/explorer.ts';
import {createExplorerServer} from '../src/explorer-server.ts';
test('real Explorer assets are same-origin, contain no credentials and serve valid MIME types',async()=>{
  const token='fixture-token-not-a-real-credential-0000';
  const server=createExplorerServer({token,scope:{consumerRef:'fixture',workspaceRef:null}},explorerAssets());
  await new Promise<void>(r=>server.listen(0,'127.0.0.1',r));
  const url='http://127.0.0.1:'+(server.address() as {port:number}).port;
  try{
    for(const [path,mime] of [['/','text/html'],['/style.css','text/css'],['/app.js','text/javascript']]){
      const res=await fetch(url+path);assert.equal(res.status,200);assert.ok(res.headers.get('content-type')?.startsWith(mime));
      const body=await res.text();assert.ok(body.length>100);assert.ok(!body.includes(token));
    }
    assert.equal((await fetch(url+'/src/core.ts')).status,404);
  }finally{server.closeAllConnections();await new Promise<void>(r=>server.close(()=>r()));}
});
