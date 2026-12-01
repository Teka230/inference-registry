import { createHash } from 'node:crypto';
import { validateProfile } from './core.ts';

export const resourceKinds = ['models','agents','tools','skills','mcp','plugins','apps','commands','profiles'] as const;
export type ResourceKind = typeof resourceKinds[number];
export interface ResourceDescriptor {
  kind: ResourceKind;
  ref: string;
  metadata: { selectable?: boolean; invocable?: boolean; contextTokens?: number; outputTokens?: number };
}
export const opaqueRef = (v: unknown): v is string => typeof v === 'string' &&
  /^[A-Za-z0-9][A-Za-z0-9._:@/+~-]{0,255}$/.test(v) && !v.includes('://') && !v.split('/').includes('..');
function exact(v: unknown, keys: string[]) {
  if (!v || typeof v !== 'object' || Array.isArray(v) ||
    Object.keys(v).length !== keys.length || keys.some(k => !Object.hasOwn(v, k))) throw new Error('invalid snapshot fields');
}
export function canonical(value: any): string {
  if (Array.isArray(value)) return '[' + value.map(canonical).join(',') + ']';
  if (value !== null && typeof value === 'object')
    return '{' + Object.keys(value).sort().map(k => JSON.stringify(k) + ':' + canonical(value[k])).join(',') + '}';
  const encoded = JSON.stringify(value);
  if (encoded === undefined) throw new Error('not JSON');
  return encoded;
}
const digest = (v: unknown) => createHash('sha256').update(canonical(v)).digest('hex');
const instant = (v: unknown): v is string => typeof v === 'string' &&
  Number.isFinite(Date.parse(v)) && new Date(v).toISOString() === v;

export function makeSnapshot(input: unknown) {
  exact(input, ['schemaVersion','adapterId','expiresAt','profile','resources']);
  const s = input as any;
  if (s.schemaVersion !== 'discovery-snapshot/v1' || !opaqueRef(s.adapterId) || !instant(s.expiresAt))
    throw new Error('invalid snapshot identity');
  const profile = validateProfile(s.profile);
  if (!instant(profile.observedAt) || Date.parse(s.expiresAt) <= Date.parse(profile.observedAt))
    throw new Error('invalid snapshot lifetime');
  const passive = ['documentation','catalog','configuration','protocol'];
  const checkEvidence = (e: any) => {
    if (!passive.includes(e.kind) || e.ref !== 'adapter:' + s.adapterId ||
        e.scopeFingerprint !== profile.scope.fingerprint || e.observedAt !== profile.observedAt)
      throw new Error('invalid passive provenance');
  };
  for (const c of Object.values(profile.capabilities) as any[]) {
    if (c.qualification !== 'untested' || c.authorization !== 'unknown' || Object.keys(c.constraints).length)
      throw new Error('passive snapshot cannot grant execution rights');
    if (!c.evidence.length) throw new Error('missing evidence');
    c.evidence.forEach(checkEvidence);
  }
  for (const r of Object.values(profile.resourceInventories) as any[]) {
    if (!r.evidence.length || r.refs.length > 2048 || !r.refs.every(opaqueRef) ||
        (!['complete','partial'].includes(r.state) && r.refs.length)) throw new Error('invalid passive inventory');
    r.evidence.forEach(checkEvidence);
  }
  const resources = validateResourceDescriptors(profile,s.resources);
  const value = structuredClone({ schemaVersion: 'discovery-snapshot/v1', adapterId: s.adapterId,
    expiresAt: s.expiresAt, profile, resources });
  return { ...value, snapshotId: digest(value), scopeKey: digest(profile.scope) };
}
export type Snapshot = ReturnType<typeof makeSnapshot>;

export function validateResourceDescriptors(profile: ReturnType<typeof validateProfile>, resources: unknown): ResourceDescriptor[] {
  if (!Array.isArray(resources) || resources.length > 2048) throw new Error('invalid resources');
  const seen = new Set<string>();
  for (const r of resources) {
    exact(r, ['kind','ref','metadata']);
    if (!resourceKinds.includes(r.kind) || !opaqueRef(r.ref) ||
        !profile.resourceInventories[r.kind]?.refs.includes(r.ref)) throw new Error('unlisted resource');
    const key = r.kind + ':' + r.ref;
    if (seen.has(key)) throw new Error('duplicate resource');
    seen.add(key);
    if (!r.metadata || typeof r.metadata !== 'object' || Array.isArray(r.metadata)) throw new Error('invalid metadata');
    for (const [k,v] of Object.entries(r.metadata)) {
      if (['selectable','invocable'].includes(k) && typeof v === 'boolean') continue;
      if (['contextTokens','outputTokens'].includes(k) && r.kind === 'models' &&
          typeof v === 'number' && Number.isSafeInteger(v) && v > 0) continue;
      throw new Error('invalid resource metadata');
    }
  }
  return structuredClone(resources) as ResourceDescriptor[];
}
