import { validateProfile } from './core.ts';
import { validateResourceDescriptors, type ResourceDescriptor } from './snapshot.ts';

export interface DiscoveryScope {
  engineId: string; connectorId: string; engineVersion: string | null;
  protocolVersion: string | null; providerId: string | null; modelId: string | null;
  profileId: string; accountRef: string | null; consumerRef: string;
  workspaceRef: string | null; sessionRef: string | null; fingerprint: string;
}
export type PassiveSource = 'documentation' | 'catalog' | 'configuration' | 'protocol';
export type Support = 'native' | 'emulated' | 'unsupported' | 'unknown';
export type Availability = 'available' | 'unavailable' | 'degraded' | 'unknown';
export type InventoryState = 'complete' | 'partial' | 'unknown' | 'unsupported' | 'error' | 'unauthorized';
export interface CapabilityObservation {
  support: Support; availability: Availability; source: PassiveSource;
}
export interface InventoryObservation {
  state: InventoryState; refs: readonly string[]; source: PassiveSource;
}
export interface DiscoveryObservation {
  capabilities?: Record<string, CapabilityObservation>;
  inventories?: Record<string, InventoryObservation>;
  resources?: readonly ResourceDescriptor[];
}
export interface DiscoveryAdapter {
  id: string;
  discover(context: { scope: Readonly<DiscoveryScope>; signal: AbortSignal }): Promise<DiscoveryObservation>;
}
export type DiscoveryResult =
  | { status: 'ok'; profile: ReturnType<typeof validateProfile>; resources: ResourceDescriptor[] }
  | { status: 'error' | 'timeout' | 'aborted'; code: string };

const sources = ['documentation', 'catalog', 'configuration', 'protocol'];
const safeRef = (v: unknown): v is string => typeof v === 'string' &&
  /^[A-Za-z0-9][A-Za-z0-9._:@/+~-]{0,255}$/.test(v) && !v.includes('://') && !v.split('/').includes('..');
function object(v: unknown): v is Record<string, unknown> {
  return v !== null && typeof v === 'object' && !Array.isArray(v);
}
function exact(v: unknown, fields: string[]) {
  if (!object(v) || Object.keys(v).some(k => !fields.includes(k)) ||
      fields.some(k => !Object.hasOwn(v, k))) throw new Error('invalid observation');
}
function passiveEvidence(adapterId: string, source: PassiveSource, scope: DiscoveryScope, at: string) {
  if (!sources.includes(source)) throw new Error('non-passive evidence');
  return [{ kind: source, ref: 'adapter:' + adapterId, observedAt: at, scopeFingerprint: scope.fingerprint }];
}

export function discoveryProfile(adapterId: string, scope: DiscoveryScope, id: string,
  report: DiscoveryObservation, observedAt: string) {
  if (!safeRef(adapterId) || !safeRef(id) || !object(report) ||
    Object.keys(report).some(k => !['capabilities', 'inventories', 'resources'].includes(k))) throw new Error('invalid report');
  const capabilities = Object.create(null);
  const resourceInventories = Object.create(null);
  const caps = report.capabilities ?? {};
  const inventories = report.inventories ?? {};
  if (!object(caps) || !object(inventories)) throw new Error('invalid report maps');
  for (const [key, obs] of Object.entries(caps)) {
    exact(obs, ['support', 'availability', 'source']);
    capabilities[key] = { support: obs.support, availability: obs.availability,
      authorization: 'unknown', qualification: 'untested', constraints: {},
      evidence: passiveEvidence(adapterId, obs.source, scope, observedAt) };
  }
  for (const [key, obs] of Object.entries(inventories)) {
    exact(obs, ['state', 'refs', 'source']);
    if (!Array.isArray(obs.refs) || obs.refs.length > 2048 || !obs.refs.every(safeRef) ||
      (!['complete', 'partial'].includes(obs.state) && obs.refs.length > 0)) throw new Error('invalid inventory refs');
    resourceInventories[key] = { state: obs.state, refs: [...obs.refs],
      evidence: passiveEvidence(adapterId, obs.source, scope, observedAt) };
  }
  const profile = validateProfile({ schemaVersion: 'inference-profile/v1', id, scope, observedAt,
    capabilities, resourceInventories });
  if (report.resources !== undefined) validateResourceDescriptors(profile, report.resources);
  return profile;
}

export async function runDiscovery(adapter: DiscoveryAdapter, scope: DiscoveryScope, id: string,
  options: { timeoutMs?: number; signal?: AbortSignal; now?: () => Date } = {}): Promise<DiscoveryResult> {
  const ms = options.timeoutMs ?? 5000;
  if (!Number.isInteger(ms) || ms < 1 || ms > 30000) throw new Error('invalid discovery timeout');
  if (options.signal?.aborted) return { status: 'aborted', code: 'discovery_aborted' };
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout>;
  let abort: () => void = () => {};
  const stopped = new Promise<DiscoveryResult>(resolve => {
    abort = () => { resolve({ status: 'aborted', code: 'discovery_aborted' }); controller.abort(); };
    options.signal?.addEventListener('abort', abort, { once: true });
    timer = setTimeout(() => { resolve({ status: 'timeout', code: 'discovery_timeout' }); controller.abort(); }, ms);
  });
  const work = Promise.resolve().then(async (): Promise<DiscoveryResult> => {
    try {
      if (!safeRef(adapter.id) || !safeRef(id)) throw new Error('invalid identity');
      const snapshot = Object.freeze(structuredClone(scope));
      discoveryProfile(adapter.id, snapshot, id, {}, (options.now?.() ?? new Date()).toISOString());
      const report = await adapter.discover({ scope: snapshot, signal: controller.signal });
      const profile = discoveryProfile(adapter.id, snapshot, id, report,
        (options.now?.() ?? new Date()).toISOString());
      return { status: 'ok', profile, resources: validateResourceDescriptors(profile,
        report.resources === undefined ? [] : report.resources) };
    } catch { return { status: 'error', code: 'discovery_failed' }; }
  });
  try { return await Promise.race([stopped, work]); }
  finally { clearTimeout(timer!); options.signal?.removeEventListener('abort', abort); }
}
