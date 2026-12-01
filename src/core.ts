import { readFileSync } from 'node:fs';

export const taxonomy = JSON.parse(readFileSync(new URL('../schemas/taxonomy.json', import.meta.url), 'utf8'));
export const profileSchema = JSON.parse(readFileSync(new URL('../schemas/inference-profile.schema.json', import.meta.url), 'utf8'));
const ids = new Set<string>(taxonomy.definitions.map((d: {id:string}) => d.id));
type Obj = Record<string, any>;
const isObject = (v: unknown): v is Obj => v !== null && typeof v === 'object' && !Array.isArray(v);
const fail = (message: string): never => { throw new Error(message); };
const check = (v: unknown, message: string) => { if (!v) fail(message); };
const string = (v: unknown) => typeof v === 'string' && v.trim().length > 0;
const timestamp = (v: unknown) => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/.test(v) && Number.isFinite(Date.parse(v));
const inEnum = (v: unknown, values: readonly unknown[]) => values.includes(v);
const proofKinds = ['contract_test','live_probe','observation'];
const fields = (obj: Obj, required: string[], optional: string[] = []) => {
  check(required.every(k => Object.hasOwn(obj,k)), 'missing required field');
  check(Object.keys(obj).every(k => required.includes(k)||optional.includes(k)), 'unknown field');
};
function evidence(v: unknown) {
  check(Array.isArray(v), 'invalid evidence');
  for (const e of v as Obj[]) {
    check(isObject(e),'invalid evidence item');
    fields(e,['kind','ref','observedAt','scopeFingerprint'],['expiresAt']);
    check(inEnum(e.kind,['documentation','catalog','configuration','protocol',...proofKinds]) && string(e.ref) && string(e.scopeFingerprint) && timestamp(e.observedAt),'invalid evidence fields');
    check(e.expiresAt === undefined || e.expiresAt === null || (timestamp(e.expiresAt) && Date.parse(e.expiresAt)>Date.parse(e.observedAt)),'invalid expiry');
  }
}
// Deliberately closed v1 validator; not a general JSON Schema interpreter.
export function validateProfile(v: unknown): Obj {
  if (!isObject(v)) fail('invalid profile');
  const p = v as Obj;
  fields(p,['schemaVersion','id','scope','observedAt','capabilities','resourceInventories']);
  check(p.schemaVersion==='inference-profile/v1' && string(p.id) && timestamp(p.observedAt),'invalid profile identity');
  check(isObject(p.scope),'invalid scope');
  const required = ['engineId','connectorId','profileId','consumerRef','fingerprint'];
  const nullable = ['engineVersion','protocolVersion','providerId','modelId','accountRef','workspaceRef','sessionRef'];
  fields(p.scope,[...required,...nullable]);
  check(required.every(k=>string(p.scope[k])) && nullable.every(k=>p.scope[k]===null || string(p.scope[k])),'invalid scope fields');
  check(isObject(p.capabilities) && isObject(p.resourceInventories),'invalid inventories');
  for(const [id,c] of Object.entries(p.capabilities) as [string,Obj][]) {
    check(ids.has(id),`unknown capability: ${id}`);
    check(isObject(c),'invalid capability');
    fields(c,['support','availability','authorization','qualification','constraints','evidence']);
    check(inEnum(c.support,['native','emulated','unsupported','unknown']) && inEnum(c.availability,['available','unavailable','degraded','unknown']) && inEnum(c.authorization,['allowed','denied','approval_required','unknown']) && inEnum(c.qualification,['passed','failed','untested','stale']) && isObject(c.constraints),'invalid capability fields');
    evidence(c.evidence);
    if (['passed','failed'].includes(c.qualification)) check(c.evidence.some((e:Obj)=>proofKinds.includes(e.kind) && e.scopeFingerprint===p.scope.fingerprint),'qualification requires same-scope proof');
    if(c.qualification==='passed') check(['native','emulated'].includes(c.support),'positive qualification requires support');
  }
  for(const [kind,r] of Object.entries(p.resourceInventories) as [string,Obj][]) {
    check(['models','agents','tools','skills','mcp','plugins','apps','commands','profiles'].includes(kind),'unknown resource kind');
    check(isObject(r),'invalid resource inventory');fields(r,['state','refs','evidence']);
    check(inEnum(r.state,['complete','partial','unknown','unsupported','error','unauthorized']) && Array.isArray(r.refs) && r.refs.every(string) && new Set(r.refs).size===r.refs.length,'invalid resource inventory fields');
    evidence(r.evidence);
    if (r.state==='complete') check(r.evidence.some((e:Obj)=>e.scopeFingerprint===p.scope.fingerprint),'complete inventory requires same-scope evidence');
  }
  return structuredClone(p);
}
export function makeRegistry(inputs: unknown[]) {
  const profiles = inputs.map(validateProfile);
  check(new Set(profiles.map(p=>p.id)).size===profiles.length,'duplicate profile id');
  return Object.freeze({ profiles: () => structuredClone(profiles), get: (id:string) => structuredClone(profiles.find(p=>p.id===id)??null) });
}
export type Registry = ReturnType<typeof makeRegistry>;
export function match(registry: Registry, request: unknown, now = Date.now()) {
  if(!isObject(request)) fail('invalid match request');
  const q=request as Obj;
  fields(q,['required','scope'],['preferred','allowEmulated']);
  const preferred = q.preferred??[];
  for(const list of [q.required,preferred]) check(Array.isArray(list)&&list.every((x:unknown)=>typeof x==='string'&&ids.has(x))&&new Set(list).size===list.length,'invalid capability list');
  check(q.required.length>0,'required capabilities must not be empty');
  check(q.allowEmulated===undefined||typeof q.allowEmulated==='boolean','invalid allowEmulated');
  check(isObject(q.scope),'invalid match scope');
  fields(q.scope,['consumerRef','workspaceRef'],['sessionRef','accountRef']);
  check(string(q.scope.consumerRef)&&['workspaceRef','sessionRef','accountRef'].every(k=>!Object.hasOwn(q.scope,k)||q.scope[k]===null||string(q.scope[k])),'invalid match scope fields');
  const result = [];
  for(const p of registry.profiles()) {
    const effectiveScope = { accountRef:null, sessionRef:null, ...q.scope };
    if (!Object.entries(effectiveScope).every(([k,v])=>p.scope[k]===v)) continue;
    function assess(id:string) {
      const c=Object.hasOwn(p.capabilities,id)?p.capabilities[id]:undefined;
      if(!c) return {id,eligible:false,reasons:['unknown']};
      const reasons:string[]=[];
      if(c.support!=='native' && !(q.allowEmulated===true&&c.support==='emulated')) reasons.push(`support:${c.support}`);
      if(c.availability!=='available') reasons.push(`availability:${c.availability}`);
      if(c.authorization!=='allowed') reasons.push(`authorization:${c.authorization}`);
      if(c.qualification!=='passed') reasons.push(`qualification:${c.qualification}`);
      const fresh = c.evidence.some((e:Obj)=>proofKinds.includes(e.kind)&&e.scopeFingerprint===p.scope.fingerprint&&Date.parse(e.observedAt)<=now&&typeof e.expiresAt==='string'&&Date.parse(e.expiresAt)>now);
      if(!fresh) reasons.push('no_fresh_scoped_proof');
      return {id,eligible:reasons.length===0,reasons};
    }
    const required=q.required.map(assess);
    result.push({profileId:p.id,eligible:required.every((r:Obj)=>r.eligible),required,preferred:preferred.map(assess)});
  }
  return {eligible:result.filter(r=>r.eligible),excluded:result.filter(r=>!r.eligible)};
}
