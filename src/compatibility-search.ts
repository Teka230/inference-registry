import { compareCatalog, type CatalogEntry } from './capability-matrix.ts';
import { opaqueRef, resourceKinds } from './snapshot.ts';

const isObject=(v:unknown):v is Record<string,any>=>v!==null&&typeof v==='object'&&!Array.isArray(v);
const limitKeys=['minContextTokens','minOutputTokens','maxLatencyMs','minRemainingRequests'] as const;
type Criterion={kind:string;id:string;state:'satisfied'|'unsatisfied'|'unknown';value?:number;reason:string};
export function searchCatalog(entries: readonly CatalogEntry[], request: unknown, now=Date.now()) {
  if(!isObject(request)||Object.keys(request).some(k=>!['scope','profileIds','allowEmulated','required','preferred','resources','limits'].includes(k)))
    throw new Error('invalid search request');
  const required=request.required, preferred=request.preferred===undefined?[]:request.preferred;
  if(!Array.isArray(required)||!required.length||!Array.isArray(preferred)||
    ![...required,...preferred].every(v=>typeof v==='string')||
    new Set([...required,...preferred]).size!==required.length+preferred.length) throw new Error('invalid capability selection');
  const resources=request.resources===undefined?[]:request.resources;
  if(!Array.isArray(resources)||resources.length>64||resources.some(r=>!isObject(r)||
    Object.keys(r).length!==2||!resourceKinds.includes(r.kind)||!opaqueRef(r.ref))||
    new Set(resources.map(r=>r.kind+':'+r.ref)).size!==resources.length) throw new Error('invalid resource requirements');
  const limits=request.limits===undefined?{}:request.limits;
  if(!isObject(limits)||Object.entries(limits).some(([k,v])=>!limitKeys.includes(k as any)||
    typeof v!=='number'||!Number.isSafeInteger(v)||v<1)) throw new Error('invalid quantitative limits');
  const matrix=compareCatalog(entries,{scope:request.scope,profileIds:request.profileIds,
    allowEmulated:request.allowEmulated,capabilityIds:[...required,...preferred]},now);
  const results=matrix.columns.map((column,i)=>{
    const capability=(id:string):Criterion=>{
      const c=matrix.rows.find(r=>r.id===id)!.cells[i];
      const blocked=c.support==='unsupported'||(c.support==='emulated'&&request.allowEmulated!==true)||
        c.availability==='unavailable'||c.authorization==='denied'||c.qualification==='failed';
      const knownSupport=c.support==='native'||(c.support==='emulated'&&request.allowEmulated===true);
      return {kind:'capability',id,state:blocked?'unsatisfied':knownSupport?'satisfied':'unknown',
        reason:c.eligible?'qualified':c.reasons.join(',')||'unverified'};
    };
    const checks:Criterion[]=required.map(capability);
    for(const r of resources) {
      const inventory=column.resourceInventories[r.kind];
      const listed=inventory?.refs.includes(r.ref);
      checks.push({kind:'resource',id:r.kind+':'+r.ref,
        state:listed?'satisfied':inventory?.state==='complete'?'unsatisfied':'unknown',
        reason:listed?'listed_not_authorized':inventory?.state==='complete'?'absent_from_complete_inventory':'inventory_incomplete_or_unknown'});
    }
    const model=column.scope.modelId===null?undefined:column.resources.find(r=>r.kind==='models'&&r.ref===column.scope.modelId);
    for(const key of limitKeys) {
      if(!Object.hasOwn(limits,key)) continue;
      const field=key==='minContextTokens'?'contextTokens':key==='minOutputTokens'?'outputTokens':null;
      const value=field?model?.metadata[field]:undefined;
      const known=typeof value==='number';
      checks.push({kind:'limit',id:key,state:known?(value>=limits[key]?'satisfied':'unsatisfied'):'unknown',
        ...(known?{value}:{}),reason:known?'declared_model_limit':'no_scoped_measurement'});
    }
    const eligible=resources.length===0&&Object.keys(limits).length===0&&
      required.every(id=>matrix.rows.find(r=>r.id===id)!.cells[i].eligible);
    const status=checks.some(c=>c.state==='unsatisfied')?'excluded':
      checks.some(c=>c.state==='unknown')?'unknown':eligible?'eligible':'candidate';
    return {profileId:column.profileId,origin:column.origin,scope:column.scope,status,eligible:status==='eligible',
      required:checks,preferred:preferred.map(capability)};
  });
  return {schemaVersion:'compatibility-search/v1',asOf:matrix.asOf,results};
}
