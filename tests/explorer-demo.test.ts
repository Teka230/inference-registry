import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {fileURLToPath} from 'node:url';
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
test('real demo launcher exposes synthetic catalog through the browser gateway',{timeout:15000},async()=>{
  const child=spawn(process.execPath,['--experimental-strip-types',fileURLToPath(new URL('../examples/explorer-demo.ts',import.meta.url))],
    {env:{...process.env,IR_EXPLORER_PORT:'0'},stdio:['ignore','pipe','pipe']});
  const closed=once(child,'close'); child.stderr.resume();
  let output='';
  try {
    const url=await new Promise<string>((resolve,reject)=>{
      child.once('error',reject);child.once('exit',()=>reject(new Error('demo exited before ready')));
      child.stdout.setEncoding('utf8');child.stdout.on('data',chunk=>{
        output+=chunk;
        const match=/Synthetic demo \(no live providers\): (http:\/\/127\.0\.0\.1:\d+)\n/.exec(output);
        if(match)resolve(match[1]);
      });
    });
    const page=await fetch(url);
    assert.ok((await page.text()).includes('SYNTHETIC DEMO · NO LIVE PROVIDERS'));
    const taxonomy=await (await fetch(url+'/api/taxonomy')).json();
    const headers={origin:url,'x-ir-explorer':'1','content-type':'application/json'};
    const post=async(path:string,body:unknown)=>{
      const r=await fetch(url+path,{method:'POST',headers,body:JSON.stringify(body)});
      assert.equal(r.status,200);return r.json();
    };
    const matrix=await post('/api/compare',{capabilityIds:taxonomy.definitions.map((d:any)=>d.id)});
    assert.equal(matrix.columns.length,4);assert.equal(matrix.rows.length,89);
    assert.ok(matrix.rows.every((row:any)=>row.cells.every((cell:any)=>!cell.eligible)));
    const model=matrix.columns.find((c:any)=>c.profileId==='demo-catalog');
    assert.equal(model.resources[0].metadata.contextTokens,32768);
    const search=async(minContextTokens:number)=>(await post('/api/search',{required:['output.text'],limits:{minContextTokens}}))
      .results.find((r:any)=>r.profileId==='demo-catalog');
    assert.equal((await search(8192)).status,'candidate');
    assert.equal((await search(65536)).status,'excluded');
  } finally {child.kill();await closed.catch(()=>{});}
});
