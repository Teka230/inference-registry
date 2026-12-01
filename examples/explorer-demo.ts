import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { modelsDevAdapter,ollamaAdapter,codexAdapter,acpAdapter,openSnapshotStore,createDiscoveryApi,runDiscovery } from '../src/index.ts';
import { createExplorerServer } from '../src/explorer-server.ts';
import { explorerAssets } from '../src/explorer.ts';

const port=Number(process.env.IR_EXPLORER_PORT??'8790');
if(!Number.isInteger(port)||port<0||port>65535)throw new Error('invalid Explorer port');
const token=randomBytes(32).toString('hex');
const base=JSON.parse(readFileSync(new URL('./unqualified.profile.json',import.meta.url),'utf8')).scope;
const scoped=(engineId:string,connectorId:string,modelId:string|null,providerId:string|null=null)=>({
  ...base,engineId,connectorId,modelId,providerId,fingerprint:'synthetic-'+engineId,profileId:'synthetic'
});
const configured=[
  {id:'demo-catalog',scope:scoped('fixture-catalog','catalog','demo-model','fixture'),adapter:modelsDevAdapter({
    fixture:{models:{'demo-model':{reasoning:true,tool_call:true,modalities:{input:['text','image'],output:['text']},limit:{context:32768,output:4096}}}}
  })},
  {id:'demo-ollama',scope:scoped('ollama','http','fixture:latest'),adapter:ollamaAdapter({fetcher:async(url)=>Response.json(String(url).endsWith('/api/tags')?{models:[{name:'fixture:latest'}]}:{capabilities:['completion','vision']})})},
  {id:'demo-codex',scope:scoped('codex','app-server',null),adapter:codexAdapter(async(method)=>{
    if(method==='model/list')return {data:[{model:'demo-code'}]};
    if(method==='skills/list')return {data:[{skills:[{name:'review'}]}]};
    return {data:[{name:'demo-mcp',tools:{search:{}}}]};
  })},
  {id:'demo-acp',scope:{...scoped('fixture-agent','acp',null),protocolVersion:'1'},adapter:acpAdapter({protocolVersion:1,agentInfo:{name:'demo-agent'},agentCapabilities:{loadSession:true,promptCapabilities:{image:true,audio:false}}})}
].map(s=>({...s,ttlMs:3600000}));
const store=openSnapshotStore(':memory:');
for(const source of configured){
  const result=await runDiscovery(source.adapter,source.scope,source.id);
  if(result.status!=='ok')throw new Error('fixture discovery failed: '+source.id);
  store.append({schemaVersion:'discovery-snapshot/v1',adapterId:source.adapter.id,profile:result.profile,
    expiresAt:new Date(Date.parse(result.profile.observedAt)+source.ttlMs).toISOString(),resources:result.resources});
}
const api=createDiscoveryApi(store,configured,token);
await new Promise<void>((resolve,reject)=>{api.once('error',reject);api.listen(0,'127.0.0.1',resolve);});
const explorer=createExplorerServer({port:(api.address() as {port:number}).port,token,
  scope:{consumerRef:base.consumerRef,workspaceRef:base.workspaceRef}},explorerAssets({demo:true}));
try{
  await new Promise<void>((resolve,reject)=>{explorer.once('error',reject);explorer.listen(port,'127.0.0.1',resolve);});
  console.log('Synthetic demo (no live providers): http://127.0.0.1:'+(explorer.address() as {port:number}).port);
}catch{api.close();store.close();throw new Error('Explorer listen failed');}
