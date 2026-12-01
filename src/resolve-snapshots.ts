import { validateProfile } from './core.ts';
import { makeSnapshot, opaqueRef, type Snapshot, type ResourceDescriptor } from './snapshot.ts';

export function resolveSnapshots(snapshots: readonly Snapshot[], id: string, now = Date.now()) {
  if (!opaqueRef(id) || !Number.isFinite(now) || snapshots.length > 1024) throw new Error('invalid resolution request');
  const verified = snapshots.map(s => {
    const { snapshotId, scopeKey, ...value } = s;
    const valid = makeSnapshot(value);
    if (valid.snapshotId !== snapshotId || valid.scopeKey !== scopeKey) throw new Error('invalid snapshot identity');
    return valid;
  });
  const scope = verified[0]?.profile.scope;
  if (!scope) return null;
  if (verified.some(s => s.scopeKey !== verified[0].scopeKey)) throw new Error('mixed snapshot scopes');
  const latest = new Map<string, number>();
  for (const s of verified) {
    const at = Date.parse(s.profile.observedAt);
    if (at <= now) latest.set(s.adapterId, Math.max(at, latest.get(s.adapterId) ?? -Infinity));
  }
  const fresh = verified.filter(s => Date.parse(s.profile.observedAt) === latest.get(s.adapterId) &&
    Date.parse(s.expiresAt) > now);
  const capabilities: Record<string, any> = Object.create(null);
  const resourceInventories: Record<string, any> = Object.create(null);
  const conflicts: string[] = [];
  const allKeys = (field: string) => [...new Set(fresh.flatMap(s=>Object.keys(s.profile[field])))].sort();
  const agree = (values: string[], key: string) => {
    const known = [...new Set(values.filter(v=>v !== 'unknown'))];
    if (known.length > 1) conflicts.push(key);
    return known.length === 1 ? known[0] : 'unknown';
  };
  for (const key of allKeys('capabilities')) {
    const values = fresh.flatMap(s => Object.hasOwn(s.profile.capabilities,key) ? [s.profile.capabilities[key]] : []);
    capabilities[key] = { support: agree(values.map(v=>v.support),key+':support'),
      availability: agree(values.map(v=>v.availability),key+':availability'),
      authorization:'unknown',qualification:'untested',constraints:{},evidence:values.flatMap(v=>v.evidence) };
  }
  for (const key of allKeys('resourceInventories')) {
    const values = fresh.flatMap(s=>Object.hasOwn(s.profile.resourceInventories,key) ? [s.profile.resourceInventories[key]] : []);
    const positive = values.filter(v=>['complete','partial'].includes(v.state));
    const refs = [...new Set<string>(positive.flatMap(v=>v.refs))].sort();
    const complete = positive.length > 0 && values.every(v=>v.state==='complete' &&
      v.refs.length===refs.length && refs.every(r=>v.refs.includes(r)));
    const states = [...new Set(values.map(v=>v.state))];
    if (states.length > 1 || (positive.filter(v=>v.state==='complete').length > 1 && !complete))
      conflicts.push('inventory:'+key);
    const state = complete ? 'complete' : positive.length ? 'partial' :
      states.length===1 ? states[0] : 'unknown';
    resourceInventories[key] = {state,refs,evidence:values.flatMap(v=>v.evidence)};
  }
  const groups = new Map<string,ResourceDescriptor[]>();
  for (const s of fresh) for (const r of s.resources) {
    const key=r.kind+':'+r.ref;
    groups.set(key,[...(groups.get(key)??[]),r]);
  }
  const resources: ResourceDescriptor[] = [];
  for (const [key,group] of [...groups.entries()].sort(([a],[b])=>a.localeCompare(b))) {
    const first=group[0]; const metadata: Record<string,boolean|number> = {};
    for (const field of new Set(group.flatMap(r=>Object.keys(r.metadata)))) {
      const values = [...new Set(group.flatMap(r=>Object.hasOwn(r.metadata,field)?[(r.metadata as any)[field]]:[]))];
      if (values.length===1) metadata[field]=values[0];
      else conflicts.push('resource:'+key+':'+field);
    }
    resources.push({kind:first.kind,ref:first.ref,metadata});
  }
  const profile = validateProfile({schemaVersion:'inference-profile/v1',id,scope,
    observedAt:new Date(now).toISOString(),capabilities,resourceInventories});
  return {profile,resources,conflicts:conflicts.sort(),snapshotIds:fresh.map(s=>s.snapshotId).sort(),
    staleOrSuperseded:verified.filter(s=>!fresh.includes(s)).map(s=>s.snapshotId).sort()};
}
