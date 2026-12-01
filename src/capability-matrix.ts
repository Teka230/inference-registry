import { makeRegistry, match, taxonomy, validateProfile } from './core.ts';
import { opaqueRef, type ResourceDescriptor } from './snapshot.ts';
import type { resolveSnapshots } from './resolve-snapshots.ts';

export interface CatalogEntry {
  origin: 'trusted-profile' | 'discovery';
  profile: ReturnType<typeof validateProfile>;
  resources: readonly ResourceDescriptor[];
  conflicts: readonly string[];
  snapshotIds: readonly string[];
}
export function trustedEntry(input: unknown): CatalogEntry {
  return {origin:'trusted-profile',profile:validateProfile(input),resources:[],conflicts:[],snapshotIds:[]};
}
export function discoveryEntry(view: NonNullable<ReturnType<typeof resolveSnapshots>>): CatalogEntry {
  const profile=validateProfile(view.profile);
  if (Object.values(profile.capabilities).some((c:any)=>c.authorization!=='unknown'||c.qualification!=='untested'))
    throw new Error('discovery cannot grant execution rights');
  return {origin:'discovery',profile,resources:structuredClone(view.resources),
    conflicts:[...view.conflicts],snapshotIds:[...view.snapshotIds]};
}
const ids: string[]=taxonomy.definitions.map((d:any)=>d.id);
const isObject=(v:unknown):v is Record<string,any>=>v!==null&&typeof v==='object'&&!Array.isArray(v);
const list=(v:unknown,valid:(v:any)=>boolean,max:number):v is string[]=>
  Array.isArray(v)&&v.length<=max&&v.every(valid)&&new Set(v).size===v.length;

export function compareCatalog(entries: readonly CatalogEntry[], request: unknown, now=Date.now()) {
  if (!Number.isFinite(now)||!isObject(request)||
      Object.keys(request).some(k=>!['scope','capabilityIds','profileIds','allowEmulated'].includes(k)))
    throw new Error('invalid comparison request');
  const capabilities=request.capabilityIds===undefined?ids:request.capabilityIds;
  if (!list(capabilities,v=>typeof v==='string'&&ids.includes(v),ids.length)||capabilities.length===0)
    throw new Error('invalid capability IDs');
  if (request.profileIds!==undefined&&!list(request.profileIds,opaqueRef,128)) throw new Error('invalid profile IDs');
  const registry=makeRegistry(entries.map(e=>e.profile));
  // Reuse the core matcher for the scope boundary and qualification semantics.
  const result=match(registry,{required:[capabilities[0]],preferred:capabilities.slice(1),
    scope:request.scope,allowEmulated:request.allowEmulated},now);
  const assessment=new Map([...result.eligible,...result.excluded].map(r=>[r.profileId,r]));
  const selected=entries.filter(e=>assessment.has(e.profile.id)&&
    (request.profileIds===undefined||request.profileIds.includes(e.profile.id)));
  if (selected.length>128) throw new Error('too many comparison profiles');
  const columns=selected.map(e=>({profileId:e.profile.id,origin:e.origin,scope:e.profile.scope,
    observedAt:e.profile.observedAt,resources:e.resources,resourceInventories:e.profile.resourceInventories,
    conflicts:e.conflicts,snapshotIds:e.snapshotIds}));
  const rows=capabilities.map(id=>({id,cells:selected.map(e=>{
    const a=assessment.get(e.profile.id)!;
    const assessmentCell=[...a.required,...a.preferred].find(v=>v.id===id)!;
    const c=Object.hasOwn(e.profile.capabilities,id)?e.profile.capabilities[id]:null;
    const eligible=e.origin==='trusted-profile'&&assessmentCell.eligible;
    const kinds=c?[...new Set<string>(c.evidence.map((v:any)=>v.kind))].sort():[];
    const status=eligible?'qualified':!c||c.support==='unknown'?'unknown':
      c.support==='unsupported'||c.authorization==='denied'||c.availability==='unavailable'||c.qualification==='failed'?'blocked':
      kinds.includes('protocol')?'discovered':kinds.includes('catalog')||kinds.includes('documentation')?'declared':'unverified';
    return {profileId:e.profile.id,status,support:c?.support??'unknown',availability:c?.availability??'unknown',
      authorization:c?.authorization??'unknown',qualification:c?.qualification??'untested',
      evidenceKinds:kinds,eligible,reasons:assessmentCell.reasons};
  })}));
  return structuredClone({schemaVersion:'capability-matrix/v1',asOf:new Date(now).toISOString(),columns,rows});
}
