import { pathToFileURL } from 'node:url';
import { createRegistryTools } from './mcp-tools.ts';
import type { Readable, Writable } from 'node:stream';

const VERSION='2025-11-25';
const object=(v:unknown):v is Record<string,any>=>v!==null&&typeof v==='object'&&!Array.isArray(v);
const MAX_LINE=65536;
export function createMcpSession(tools:ReturnType<typeof createRegistryTools>) {
  let phase:'new'|'initializing'|'ready'='new';
  return async (message:unknown) => {
    const m=object(message)?message:{};
    const hasId=Object.hasOwn(m,'id');
    const validId=typeof m.id==='string'||Number.isSafeInteger(m.id);
    const id=validId?m.id:null;
    const error=(code:number,text:string)=>({jsonrpc:'2.0',id,error:{code,message:text}});
    const result=(value:unknown)=>({jsonrpc:'2.0',id,result:value});
    if(m.jsonrpc!=='2.0'||typeof m.method!=='string'||(hasId&&!validId))
      return error(-32600,'Invalid Request');
    if(!hasId) {
      if(m.method==='notifications/initialized'&&phase==='initializing')phase='ready';
      return null;
    }
    if(m.method==='ping')return result({});
    if(m.method==='initialize') {
      if(phase!=='new'||!object(m.params)||typeof m.params.protocolVersion!=='string'||
        !object(m.params.capabilities)||!object(m.params.clientInfo)||
        typeof m.params.clientInfo.name!=='string'||typeof m.params.clientInfo.version!=='string')
        return error(-32602,'Invalid initialization');
      phase='initializing';
      return result({protocolVersion:VERSION,capabilities:{tools:{listChanged:false}},
        serverInfo:{name:'inference-registry',version:'0.1.0-alpha.0'},
        instructions:'Read-only catalog. Candidates and declared capabilities are not execution authorization.'});
    }
    if(m.method!=='tools/list'&&m.method!=='tools/call')return error(-32601,'Method not found');
    if(phase!=='ready')return error(-32000,'Not initialized');
    if(m.method==='tools/list') {
      if(m.params!==undefined&&(!object(m.params)||m.params.cursor!==undefined))return error(-32602,'Invalid list parameters');
      return result({tools:tools.list()});
    }
    if(!object(m.params)||typeof m.params.name!=='string'||
      (m.params.arguments!==undefined&&!object(m.params.arguments)))
      return error(-32602,'Invalid tool parameters');
    try {return result(await tools.call(m.params.name,m.params.arguments??{}));}
    catch {return error(-32603,'Internal error');}
  };
}

export async function serveStdio(input:Readable,output:Writable,tools:ReturnType<typeof createRegistryTools>) {
  const dispatch=createMcpSession(tools);
  let pending=Buffer.alloc(0);
  const write=async(message:unknown)=>{
    if(message!==null)await new Promise<void>((resolve,reject)=>{
      output.write(JSON.stringify(message)+'\n',error=>error?reject(error):resolve());
    });
  };
  for await(const raw of input) {
    const chunk=Buffer.isBuffer(raw)?raw:Buffer.from(raw);
    let offset=0;
    while(offset<chunk.length) {
      const newline=chunk.indexOf(10,offset);
      const end=newline===-1?chunk.length:newline;
      if(pending.length+end-offset>MAX_LINE)throw new Error('MCP frame too large');
      pending=Buffer.concat([pending,chunk.subarray(offset,end)]);
      offset=end+(newline===-1?0:1);
      if(newline===-1)break;
      const line=pending;pending=Buffer.alloc(0);
      if(!line.length)continue;
      let message:unknown;
      try {message=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(line));}
      catch {await write({jsonrpc:'2.0',id:null,error:{code:-32700,message:'Parse error'}});continue;}
      await write(await dispatch(message));
    }
  }
  if(pending.length)throw new Error('incomplete MCP frame');
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href) {
  try {
    const scope=JSON.parse(process.env.IR_MCP_SCOPE??'null');
    const token=process.env.IR_MCP_TOKEN??'';
    const port=Number(process.env.IR_MCP_PORT??'8789');
    await serveStdio(process.stdin,process.stdout,createRegistryTools({scope,token,port}));
  } catch {
    // stdout is reserved for protocol messages; never echo config or tokens.
    process.stderr.write('Inference Registry MCP: configuration or transport failure\n');
    process.exitCode=1;
  }
}
