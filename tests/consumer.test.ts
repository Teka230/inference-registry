import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { makeRegistry } from '../src/core.ts';
import { createApi } from '../src/server.ts';
import { createDiscoveryApi } from '../src/discovery-api.ts';
import { openSnapshotStore } from '../src/snapshot-store.ts';
import { createRegistryConsumer } from '../src/consumer.ts';

const example = JSON.parse(readFileSync(new URL('../examples/unqualified.profile.json', import.meta.url), 'utf8'));
const scope = { consumerRef: example.scope.consumerRef, workspaceRef: null as null };
const token = 'fixture-token-not-a-real-credential-0000';
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
  status, headers: { 'content-type': 'application/json' },
});

function qualified() {
  const profile = structuredClone(example);
  profile.id = 'example-qualified';
  const observedAt = new Date(Date.now() - 60_000).toISOString();
  const expiresAt = new Date(Date.now() + 60_000).toISOString();
  profile.capabilities['security.tool_free'] = {
    support: 'native', availability: 'available', authorization: 'allowed', qualification: 'passed', constraints: {},
    evidence: [{ kind: 'contract_test', ref: 'synthetic-fixture', observedAt, expiresAt, scopeFingerprint: profile.scope.fingerprint }],
  };
  return profile;
}
async function listen(server: { listen: (...args: any[]) => any; address: () => any }) {
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  return (server.address() as { port: number }).port;
}

test('consumer rejects a bad connection and does not send an invalid read', async () => {
  assert.throws(() => createRegistryConsumer({ registryPort: 0, scope }), /invalid_registry_connection/);
  assert.throws(() => createRegistryConsumer({ registryPort: 1, token: 'short', scope }), /invalid_registry_connection/);
  let calls = 0;
  const client = createRegistryConsumer({ registryPort: 9, scope, fetcher: async () => { calls++; return json({}); } });
  await assert.rejects(() => client.match({ required: ['output.text'], scope: { consumerRef: 'other', workspaceRef: null } }), /invalid_consumer_request/);
  await assert.rejects(() => client.match({ required: [] }), /invalid_consumer_request/);
  await assert.rejects(() => client.profile('a/b'), /invalid_consumer_request/);
  await assert.rejects(() => client.sources(), /catalog_not_configured/);
  assert.equal(calls, 0);
  assert.equal('refresh' in client, false);
});

test('scoped consumer reads the registry and hides other scopes', async () => {
  const other = structuredClone(example);
  other.id = 'other-workspace';
  other.scope.workspaceRef = 'other';
  const server = createApi(makeRegistry([example, qualified(), other]));
  const port = await listen(server);
  const seen: { url: string; authorization: string | null }[] = [];
  const client = createRegistryConsumer({
    registryPort: port, scope, fetcher: async (url, init) => {
      seen.push({ url: String(url), authorization: new Headers(init?.headers).get('authorization') });
      return fetch(url, init);
    },
  });
  try {
    assert.equal((await client.taxonomy()).definitions.length, 89);
    assert.deepEqual((await client.profiles()).map(p => p.id), ['example-unqualified', qualified().id]);
    assert.equal((await client.profile(example.id))?.id, example.id);
    assert.equal(await client.profile('missing'), null);
    assert.equal(await client.profile(other.id), null);
    const unmatched = await client.match({ required: ['security.tool_free'] });
    assert.equal(unmatched.eligible.length, 1);
    assert.equal(unmatched.eligible[0].profileId, 'example-qualified');
    assert.equal(unmatched.excluded.length, 1);
    assert.ok(seen.length > 0 && seen.every(call => call.authorization === null && call.url.startsWith('http://127.0.0.1:')));
  } finally {
    server.closeAllConnections();
    await new Promise<void>(resolve => server.close(() => resolve()));
  }
});

test('catalog reads stay inside the bound scope and never refresh', async () => {
  const store = openSnapshotStore(':memory:');
  let calls = 0;
  const adapter = { id: 'fixture', async discover() {
    calls++;
    return { capabilities: { 'output.text': { support: 'native' as const, availability: 'available' as const, source: 'protocol' as const } } };
  } };
  const server = createDiscoveryApi(store, [
    { id: 'one', scope: example.scope, adapter, ttlMs: 60000 },
    { id: 'other', scope: { ...example.scope, workspaceRef: 'other' }, adapter: { ...adapter, id: 'other-adapter' }, ttlMs: 60000 },
  ], token);
  const port = await listen(server);
  const client = createRegistryConsumer({ registryPort: 9, catalogPort: port, token, scope });
  const headers = { authorization: 'Bearer ' + token };
  try {
    assert.deepEqual((await client.sources()).map(s => s.id), ['one']);
    assert.equal(await client.observation('one'), null);
    await assert.rejects(() => client.observation('other'), /invalid_consumer_request/);
    const before = await client.search({ required: ['output.text'] });
    assert.equal(before.results[0].status, 'unknown');
    assert.equal(before.results[0].eligible, false);
    assert.equal(calls, 0);
    assert.equal((await fetch('http://127.0.0.1:' + port + '/v1/discovery/sources/one/refresh', { method: 'POST', headers })).status, 200);
    const view = await client.observation('one');
    assert.equal(view?.profile.capabilities['output.text'].support, 'native');
    assert.equal(view?.profile.qualification, undefined);
    assert.equal(view?.profile.capabilities['output.text'].qualification, 'untested');
    const after = await client.search({ required: ['output.text'] });
    assert.equal(after.results[0].status, 'candidate');
    assert.equal(after.results[0].eligible, false);
    assert.equal(after.results[0].scope.consumerRef, example.scope.consumerRef);
    assert.equal(after.results[0].scope.workspaceRef, null);
    const matrix = await client.compare({ capabilityIds: ['output.text'] });
    assert.equal(matrix.rows[0].cells[0].status, 'discovered');
    assert.equal(matrix.rows[0].cells[0].eligible, false);
    assert.equal(calls, 1);
  } finally {
    server.closeAllConnections();
    await new Promise<void>(resolve => server.close(() => resolve()));
    store.close();
  }
});

test('consumer rejects mismatched taxonomy, grants, foreign scopes and oversized bodies', async () => {
  let searchCalls = 0;
  const client = createRegistryConsumer({
    registryPort: 9, catalogPort: 9, token, scope,
    fetcher: async (url) => {
      const path = new URL(url).pathname;
      if (path === '/v1/taxonomy') return json({ schemaVersion: 'inference-capability-taxonomy/v1', definitions: [] });
      if (path === '/v1/discovery/sources') return json([{ id: 'fixture', adapterId: 'fixture', refreshing: false, scope: example.scope }]);
      if (path.endsWith('/fixture')) return json({
        profile: qualified(), resources: [], conflicts: [], snapshotIds: [], staleOrSuperseded: [],
      });
      if (path === '/v1/catalog/compare') return json({
        schemaVersion: 'capability-matrix/v1', asOf: '2026-12-01T00:00:00.000Z', rows: [],
        columns: [{ scope: { ...example.scope, workspaceRef: 'other' } }],
      });
      if (path === '/v1/catalog/search') {
        searchCalls++;
        const scope = searchCalls === 1 ? { consumerRef: example.scope.consumerRef } : { ...example.scope, workspaceRef: 'other' };
        return json({ schemaVersion: 'compatibility-search/v1', asOf: '2026-12-01T00:00:00.000Z', results: [{ scope }] });
      }
      return json('x'.repeat(2 * 1024 * 1024));
    },
  });
  await assert.rejects(() => client.taxonomy(), /taxonomy_mismatch/);
  await assert.rejects(() => client.observation('fixture'), /discovery_grant_rejected/);
  await assert.rejects(() => client.compare({ capabilityIds: ['output.text'] }), /scope_mismatch/);
  await assert.rejects(() => client.search({ required: ['output.text'] }), /invalid_registry_response/);
  await assert.rejects(() => client.search({ required: ['output.text'] }), /scope_mismatch/);
  await assert.rejects(() => client.profiles(), /response_too_large/);
});

test('comparison distinguishes a missing binding field from explicit null', async () => {
  let calls = 0;
  const client = createRegistryConsumer({
    registryPort: 9, catalogPort: 9, token, scope,
    fetcher: async () => {
      calls++;
      const columnScope = calls === 1
        ? { consumerRef: example.scope.consumerRef, accountRef: null, sessionRef: null }
        : calls === 2 ? example.scope : { ...example.scope, workspaceRef: 'other' };
      return json({ schemaVersion: 'capability-matrix/v1', asOf: '2026-12-01T00:00:00.000Z', rows: [], columns: [{ scope: columnScope }] });
    },
  });
  await assert.rejects(() => client.compare({ capabilityIds: ['output.text'] }), /invalid_registry_response/);
  const accepted = await client.compare({ capabilityIds: ['output.text'] });
  assert.equal(accepted.columns[0].scope.workspaceRef, null);
  assert.equal(accepted.columns[0].scope.accountRef, null);
  await assert.rejects(() => client.compare({ capabilityIds: ['output.text'] }), /scope_mismatch/);
});
