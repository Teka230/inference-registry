import { makeRegistry, match, taxonomy, validateProfile } from './core.ts';
import { canonical, opaqueRef, validateResourceDescriptors } from './snapshot.ts';
import { compareCatalog } from './capability-matrix.ts';
import { searchCatalog } from './compatibility-search.ts';

const object = (v: unknown): v is Record<string, any> => v !== null && typeof v === 'object' && !Array.isArray(v);
const pathId = (v: unknown): v is string => typeof v === 'string' && /^[A-Za-z0-9._~-]+$/.test(v) && opaqueRef(v);
const hexId = (v: unknown): v is string => typeof v === 'string' && /^[a-f0-9]{64}$/.test(v);
const fail = (code: string): never => { throw new Error(code); };

export interface ConsumerScope {
  consumerRef: string;
  workspaceRef: string | null;
  accountRef?: string | null;
  sessionRef?: string | null;
}
type Binding = { consumerRef: string; workspaceRef: string | null; accountRef: string | null; sessionRef: string | null };

function boundScope(scope: ConsumerScope): Binding {
  if (!object(scope) || Object.keys(scope).some(k => !['consumerRef', 'workspaceRef', 'accountRef', 'sessionRef'].includes(k)) ||
      typeof scope.consumerRef !== 'string' || !scope.consumerRef.trim() || !Object.hasOwn(scope, 'workspaceRef') ||
      (['workspaceRef', 'accountRef', 'sessionRef'] as const).some(k => Object.hasOwn(scope, k) && scope[k] !== null &&
        (typeof scope[k] !== 'string' || !scope[k].trim())))
    fail('invalid_registry_connection');
  return Object.freeze({
    consumerRef: scope.consumerRef, workspaceRef: scope.workspaceRef,
    accountRef: scope.accountRef ?? null, sessionRef: scope.sessionRef ?? null,
  });
}
const bindingKeys = ['consumerRef', 'workspaceRef', 'accountRef', 'sessionRef'] as const;
function completeBinding(candidate: unknown): candidate is Record<string, unknown> {
  return object(candidate) && bindingKeys.every(k => Object.hasOwn(candidate, k));
}
function inScope(candidate: unknown, scope: Binding) {
  return completeBinding(candidate) && bindingKeys.every(k => candidate[k] === scope[k]);
}
function rejectInvalid(check: () => unknown) {
  try { check(); } catch { fail('invalid_consumer_request'); }
}

export function createRegistryConsumer(options: {
  registryPort: number;
  catalogPort?: number;
  token?: string;
  scope: ConsumerScope;
  fetcher?: typeof fetch;
}) {
  const registryPort = options.registryPort;
  const catalogPort = options.catalogPort;
  if (!Number.isInteger(registryPort) || registryPort < 1 || registryPort > 65535 ||
      (catalogPort !== undefined && (!Number.isInteger(catalogPort) || catalogPort < 1 || catalogPort > 65535)) ||
      (options.token !== undefined && (typeof options.token !== 'string' || Buffer.byteLength(options.token) < 32)))
    fail('invalid_registry_connection');
  const scope = boundScope(options.scope);
  const token = options.token;
  const fetcher = options.fetcher ?? fetch;

  async function call(port: number, path: string, init: { method?: string; token?: string; body?: unknown; missing?: boolean } = {}) {
    const headers: Record<string, string> = { accept: 'application/json' };
    let body: string | undefined;
    if (init.body !== undefined) {
      body = JSON.stringify(init.body);
      if (Buffer.byteLength(body) > 65536) fail('invalid_consumer_request');
      headers['content-type'] = 'application/json';
    }
    if (init.token) headers.authorization = 'Bearer ' + init.token;
    let response: Response;
    try {
      response = await fetcher('http://127.0.0.1:' + port + path, {
        method: init.method ?? 'GET', headers, body, redirect: 'error', signal: AbortSignal.timeout(5000),
      });
    } catch { fail('registry_unavailable'); }
    if (init.missing && response.status === 404) {
      await response.body?.cancel().catch(() => {});
      return undefined;
    }
    if (!response.ok || !/^application\/json(?:\s*;|$)/i.test(response.headers.get('content-type') ?? '') || !response.body) {
      await response.body?.cancel().catch(() => {});
      fail(response.ok ? 'invalid_registry_response' : 'registry_request_failed');
    }
    const reader = response.body.getReader();
    const chunks: Uint8Array[] = [];
    let size = 0;
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        size += value.byteLength;
        if (size > 2 * 1024 * 1024) fail('response_too_large');
        chunks.push(value);
      }
    } finally { await reader.cancel().catch(() => {}); reader.releaseLock(); }
    try { return JSON.parse(Buffer.concat(chunks).toString('utf8')) as unknown; }
    catch { fail('invalid_registry_response'); }
  }
  function catalog(path: string, body?: unknown) {
    if (catalogPort === undefined || token === undefined) fail('catalog_not_configured');
    return call(catalogPort, path, { method: body === undefined ? 'GET' : 'POST', token, body });
  }
  function withScope(request: unknown) {
    if (!object(request) || Object.hasOwn(request, 'scope')) fail('invalid_consumer_request');
    return { ...request, scope };
  }

  return {
    scope: () => structuredClone(scope),
    async taxonomy() {
      const body = await call(registryPort, '/v1/taxonomy');
      let same = false;
      try {
        same = object(body) && body.schemaVersion === taxonomy.schemaVersion &&
          canonical(body.definitions) === canonical(taxonomy.definitions);
      } catch { same = false; }
      if (!same) fail('taxonomy_mismatch');
      return structuredClone(taxonomy);
    },
    async profiles() {
      const body = await call(registryPort, '/v1/profiles');
      if (!Array.isArray(body)) fail('invalid_registry_response');
      const profiles = [];
      for (const item of body) {
        let profile;
        try { profile = validateProfile(item); } catch { fail('invalid_registry_response'); }
        if (inScope(profile.scope, scope)) profiles.push(profile);
      }
      if (new Set(profiles.map(p => p.id)).size !== profiles.length) fail('invalid_registry_response');
      return profiles;
    },
    async profile(id: string) {
      if (!pathId(id)) fail('invalid_consumer_request');
      const body = await call(registryPort, '/v1/profiles/' + id, { missing: true });
      if (body === undefined) return null;
      let profile;
      try { profile = validateProfile(body); } catch { fail('invalid_registry_response'); }
      return inScope(profile.scope, scope) ? profile : null;
    },
    async match(request: unknown) {
      const query = withScope(request);
      rejectInvalid(() => match(makeRegistry([]), query));
      const body = await call(registryPort, '/v1/match', { method: 'POST', body: query });
      if (!object(body) || Object.keys(body).sort().join() !== 'eligible,excluded' ||
          ![body.eligible, body.excluded].every(Array.isArray)) fail('invalid_registry_response');
      for (const [list, eligible] of [[body.eligible, true], [body.excluded, false]] as const) {
        for (const row of list) {
          if (!object(row) || !pathId(row.profileId) || row.eligible !== eligible ||
              !Array.isArray(row.required) || !Array.isArray(row.preferred)) fail('invalid_registry_response');
        }
      }
      return structuredClone(body);
    },
    async sources() {
      const body = await catalog('/v1/discovery/sources');
      if (!Array.isArray(body) || body.length > 128) fail('invalid_registry_response');
      const sources = [];
      for (const item of body) {
        if (!object(item) || !pathId(item.id) || !pathId(item.adapterId) || typeof item.refreshing !== 'boolean' || !completeBinding(item.scope))
          fail('invalid_registry_response');
        if (!inScope(item.scope, scope)) continue;
        sources.push({ id: item.id, adapterId: item.adapterId, refreshing: item.refreshing, scope: structuredClone(item.scope) });
      }
      if (new Set(sources.map(s => s.id)).size !== sources.length) fail('invalid_registry_response');
      return sources;
    },
    async observation(id: string) {
      if (!pathId(id)) fail('invalid_consumer_request');
      const known = await catalog('/v1/discovery/sources');
      if (!Array.isArray(known) || known.length > 128) fail('invalid_registry_response');
      if (!known.some(s => object(s) && s.id === id && inScope(s.scope, scope))) fail('invalid_consumer_request');
      const body = await catalog('/v1/discovery/sources/' + id);
      if (body === null) return null;
      if (!object(body)) fail('invalid_registry_response');
      let profile;
      try { profile = validateProfile(body.profile); } catch { fail('invalid_registry_response'); }
      if (!inScope(profile.scope, scope)) fail('scope_mismatch');
      for (const capability of Object.values(profile.capabilities) as Record<string, any>[]) {
        if (capability.authorization !== 'unknown' || capability.qualification !== 'untested') fail('discovery_grant_rejected');
      }
      let resources;
      try { resources = validateResourceDescriptors(profile, body.resources ?? []); }
      catch { fail('invalid_registry_response'); }
      if (!Array.isArray(body.conflicts) || !Array.isArray(body.snapshotIds) || !Array.isArray(body.staleOrSuperseded) ||
          !body.conflicts.every((v: unknown) => typeof v === 'string' && v.length < 512) ||
          ![body.snapshotIds, body.staleOrSuperseded].every((v: unknown[]) => v.every(hexId)))
        fail('invalid_registry_response');
      return { profile, resources, conflicts: [...body.conflicts], snapshotIds: [...body.snapshotIds],
        staleOrSuperseded: [...body.staleOrSuperseded] };
    },
    async compare(request: unknown) {
      const query = withScope(request);
      rejectInvalid(() => compareCatalog([], query));
      const body = await catalog('/v1/catalog/compare', query);
      if (!object(body) || body.schemaVersion !== 'capability-matrix/v1' || typeof body.asOf !== 'string' ||
          !Array.isArray(body.columns) || !Array.isArray(body.rows) ||
          body.columns.some((column: unknown) => !object(column) || !completeBinding(column.scope)))
        fail('invalid_registry_response');
      if (body.columns.some((column: {scope: unknown}) => !inScope(column.scope, scope))) fail('scope_mismatch');
      return structuredClone(body);
    },
    async search(request: unknown) {
      const query = withScope(request);
      rejectInvalid(() => searchCatalog([], query));
      const body = await catalog('/v1/catalog/search', query);
      if (!object(body) || body.schemaVersion !== 'compatibility-search/v1' || typeof body.asOf !== 'string' ||
          !Array.isArray(body.results) || body.results.some((row: unknown) => !object(row) || !completeBinding(row.scope)))
        fail('invalid_registry_response');
      if (body.results.some((row: {scope: unknown}) => !inScope(row.scope, scope))) fail('scope_mismatch');
      return structuredClone(body);
    },
  };
}
export type RegistryConsumer = ReturnType<typeof createRegistryConsumer>;
