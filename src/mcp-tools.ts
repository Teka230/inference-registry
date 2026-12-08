import { taxonomy } from './core.ts';

type Scope = {consumerRef:string;workspaceRef:string|null;accountRef?:string|null;sessionRef?:string|null};
const object=(v:unknown):v is Record<string,any>=>v!==null&&typeof v==='object'&&!Array.isArray(v);
const ids:string[]=taxonomy.definitions.map((d:any)=>d.id);
const capabilityIds={type:'array',items:{type:'string',enum:ids},uniqueItems:true,minItems:1,maxItems:89};
const profileIds={type:'array',items:{type:'string',minLength:1,maxLength:256},uniqueItems:true,maxItems:128};
const selection={profileIds,allowEmulated:{type:'boolean'}};
const schema=(properties:Record<string,unknown>,required:string[]=[])=>({type:'object',properties,required,additionalProperties:false});
const annotations={readOnlyHint:true,destructiveHint:false,idempotentHint:true,openWorldHint:false};
export const toolDefinitions=[
  {name:'registry_taxonomy',description:'List universal inference capability definitions. No inference.',inputSchema:schema({}),annotations},
  {name:'registry_compare',description:'Compare configured profiles in the fixed consumer scope. Declared or discovered does not mean qualified.',
    inputSchema:schema({...selection,capabilityIds},['capabilityIds']),annotations},
  {name:'registry_search',description:'Find potential and qualified profiles for requirements. Does not route or authorize execution.',
    inputSchema:schema({...selection,required:capabilityIds,preferred:{...capabilityIds,minItems:0},
      resources:{type:'array',maxItems:64,items:schema({kind:{type:'string',enum:['models','agents','tools','skills','mcp','plugins','apps','commands','profiles']},ref:{type:'string',minLength:1,maxLength:256}},['kind','ref'])},
      limits:schema(Object.fromEntries(['minContextTokens','minOutputTokens','maxLatencyMs','minRemainingRequests'].map(k=>[k,{type:'integer',minimum:1,maximum:Number.MAX_SAFE_INTEGER}])) )},['required']),annotations}
];
const allowed:Record<string,string[]>={registry_taxonomy:[],registry_compare:['profileIds','allowEmulated','capabilityIds'],
  registry_search:['profileIds','allowEmulated','required','preferred','resources','limits']};
const bindingKeys=['consumerRef','workspaceRef','accountRef','sessionRef'] as const;

export function createRegistryTools(options:{port?:number;token:string;scope:Scope;fetcher?:typeof fetch}) {
  const port=options.port??8789;
  if(!Number.isInteger(port)||port<1||port>65535||typeof options.token!=='string'||Buffer.byteLength(options.token)<32)
    throw new Error('invalid registry connection');
  const scope=structuredClone(options.scope);
  if(!object(scope)||Object.keys(scope).some(k=>!['consumerRef','workspaceRef','accountRef','sessionRef'].includes(k))||
    typeof scope.consumerRef!=='string'||!scope.consumerRef.trim()||!Object.hasOwn(scope,'workspaceRef')||
    ['workspaceRef','accountRef','sessionRef'].some(k=>Object.hasOwn(scope,k)&&scope[k]!==null&&
      (typeof scope[k]!=='string'||!scope[k].trim()))) throw new Error('invalid fixed scope');
  const fetcher=options.fetcher??fetch, token=options.token;
  const expected={consumerRef:scope.consumerRef,workspaceRef:scope.workspaceRef,accountRef:scope.accountRef??null,sessionRef:scope.sessionRef??null};
  const error=(code:string)=>({isError:true,content:[{type:'text',text:code}]});
  const scopedRows=(rows:unknown)=>{
    if(!Array.isArray(rows)) return 'invalid_registry_response';
    for(const row of rows) {
      if(!object(row)||!object(row.scope)||bindingKeys.some(k=>!Object.hasOwn(row.scope,k))) return 'invalid_registry_response';
      if(bindingKeys.some(k=>row.scope[k]!==expected[k])) return 'scope_mismatch';
    }
    return '';
  };
  return {
    list:()=>structuredClone(toolDefinitions),
    async call(name:string,args:unknown={}) {
      if(!Object.hasOwn(allowed,name)||!object(args)||Object.keys(args).some(k=>!allowed[name].includes(k)))
        return error('invalid_tool_arguments');
      if(name==='registry_taxonomy') return {content:[{type:'text',text:JSON.stringify(taxonomy)}]};
      if(name==='registry_compare'&&!Array.isArray(args.capabilityIds)) return error('invalid_tool_arguments');
      if(name==='registry_search'&&!Array.isArray(args.required)) return error('invalid_tool_arguments');
      const body=JSON.stringify({...args,scope});
      if(Buffer.byteLength(body)>65536) return error('request_too_large');
      const signal=AbortSignal.timeout(5000);
      try {
        const response=await fetcher('http://127.0.0.1:'+port+'/v1/catalog/'+(name==='registry_compare'?'compare':'search'),
          {method:'POST',headers:{authorization:'Bearer '+token,'content-type':'application/json'},body,signal,redirect:'error'});
        if(!response.ok||!response.body) return error('registry_request_failed');
        const reader=response.body.getReader();
        const chunks:Uint8Array[]=[];let size=0;
        try {
          for(;;) {
            const {done,value}=await reader.read();if(done)break;
            size+=value.byteLength;if(size>2*1024*1024) return error('response_too_large');
            chunks.push(value);
          }
          const data=JSON.parse(Buffer.concat(chunks).toString('utf8'));
          if(!object(data)||data.schemaVersion!==(name==='registry_compare'?'capability-matrix/v1':'compatibility-search/v1'))
            return error('invalid_registry_response');
          const refusal=scopedRows(name==='registry_compare'?data.columns:data.results);
          if(refusal) return error(refusal);
          return {content:[{type:'text',text:JSON.stringify(data)}],structuredContent:data};
        } finally {await reader.cancel().catch(()=>{});reader.releaseLock();}
      } catch {return error('registry_unavailable');}
    }
  };
}
