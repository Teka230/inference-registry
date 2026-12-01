import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Readable,Writable} from 'node:stream';
import {createRegistryTools} from '../src/mcp-tools.ts';
import {createMcpSession,serveStdio} from '../src/mcp-stdio.ts';
const tools=()=>createRegistryTools({scope:{consumerRef:'fixture',workspaceRef:null},token:'fixture-token-not-a-real-credential-0000'});
const request=(id:number,method:string,params?:unknown)=>({jsonrpc:'2.0',id,method,params});
const init=request(1,'initialize',{protocolVersion:'2025-11-25',capabilities:{},clientInfo:{name:'test',version:'1'}});
const ready={jsonrpc:'2.0',method:'notifications/initialized'};
test('handshake gates tools, preserves ids and advertises a read-only tool surface',async()=>{
  const send=createMcpSession(tools());
  assert.equal((await send(request(0,'tools/list')))?.error?.code,-32000);
  const response=await send(init);
  assert.equal(response?.id,1);assert.equal(response?.result?.protocolVersion,'2025-11-25');
  assert.equal(await send(ready),null);
  const listed=await send(request(2,'tools/list'));
  assert.equal(listed?.result?.tools.length,3);
  assert.equal((await send(request(3,'tools/call',{name:'registry_taxonomy'})))?.result?.content[0].type,'text');
  assert.equal((await send(request(4,'tools/call',{name:'registry_refresh'})))?.result?.isError,true);
  assert.equal((await send(request(5,'resources/list')))?.error?.code,-32601);
});
test('stdio handles split frames, parse errors and notification silence',async()=>{
  const lines=[JSON.stringify(init),JSON.stringify(ready),'{bad',JSON.stringify(request(2,'ping'))].join('\n')+'\n';
  let output='';
  const sink=new Writable({write(chunk,_encoding,callback){output+=chunk.toString();callback();}});
  await serveStdio(Readable.from([Buffer.from(lines.slice(0,20)),Buffer.from(lines.slice(20))]),sink,tools());
  const messages=output.trim().split('\n').map(line=>JSON.parse(line));
  assert.equal(messages.length,3);
  assert.equal(messages[1].error.code,-32700);
  assert.equal(messages[2].id,2);
});
test('oversized and unfinished frames fail without echoing input',async()=>{
  const sink=new Writable({write(_chunk,_encoding,callback){callback();}});
  await assert.rejects(serveStdio(Readable.from([Buffer.alloc(65537,65)]),sink,tools()),/frame too large/);
  await assert.rejects(serveStdio(Readable.from([Buffer.from('{}')]),sink,tools()),/incomplete MCP frame/);
});
