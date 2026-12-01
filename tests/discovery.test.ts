import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runDiscovery, discoveryProfile, type DiscoveryAdapter } from '../src/discovery.ts';
import { makeRegistry, match } from '../src/core.ts';
const scope = JSON.parse(readFileSync(new URL('../examples/unqualified.profile.json', import.meta.url), 'utf8')).scope;
const at = '2026-12-01T10:00:00Z';
const adapter: DiscoveryAdapter = { id: 'fixture', async discover() { return {
  capabilities: { 'resource.models': { support: 'native', availability: 'available', source: 'protocol' } },
  inventories: { models: { state: 'complete', refs: ['model-a'], source: 'protocol' } }
}; }};
test('passive discovery cannot qualify or authorize a profile', async () => {
  const r = await runDiscovery(adapter, scope, 'fixture-profile', { now: () => new Date(at) });
  assert.equal(r.status, 'ok'); if (r.status !== 'ok') return;
  assert.equal(r.profile.capabilities['resource.models'].qualification, 'untested');
  assert.equal(r.profile.capabilities['resource.models'].authorization, 'unknown');
  assert.equal(match(makeRegistry([r.profile]), { required: ['resource.models'],
    scope: { consumerRef: scope.consumerRef, workspaceRef: null } }).eligible.length, 0);
});
test('unknown capability or non-passive evidence fails', () => {
  assert.throws(() => discoveryProfile('fixture', scope, 'p', {
    capabilities: { 'invalid.id': { support: 'native', availability: 'available', source: 'protocol' } }
  }, at), /unknown capability/);
  assert.throws(() => discoveryProfile('fixture', scope, 'p', {
    capabilities: { 'output.text': { support: 'native', availability: 'available', source: 'live_probe' } }
  } as any, at), /non-passive/);
});
test('unknown and confirmed empty inventories remain distinct', () => {
  const p = discoveryProfile('fixture', scope, 'p', { inventories: {
    models: { state: 'complete', refs: [], source: 'protocol' },
    tools: { state: 'error', refs: [], source: 'protocol' }
  } }, at);
  assert.equal(p.resourceInventories.models.state, 'complete');
  assert.equal(p.resourceInventories.tools.state, 'error');
});
test('adapter cannot inject qualification or raw endpoint references', () => {
  assert.throws(() => discoveryProfile('fixture', scope, 'p', { capabilities: {
    'output.text': { support: 'native', availability: 'available', source: 'protocol', qualification: 'passed' }
  }} as any, at), /invalid observation/);
  assert.throws(() => discoveryProfile('fixture', scope, 'p', { inventories: {
    models: { state: 'complete', refs: ['https://secret.example'], source: 'protocol' }
  }}, at), /invalid inventory/);
});
test('timeout aborts cooperative adapter and suppresses raw errors', async () => {
  let aborted = false;
  const r = await runDiscovery({ id: 'slow', discover: ({ signal }) => new Promise((_, reject) => {
    signal.addEventListener('abort', () => { aborted = true; reject(new Error('private data')); });
  }) }, scope, 'p', { timeoutMs: 10 });
  assert.deepEqual(r, { status: 'timeout', code: 'discovery_timeout' });
  assert.equal(aborted, true);
  assert.deepEqual(await runDiscovery({ id: 'broken', async discover() { throw new Error('private data'); } },
    scope, 'p'), { status: 'error', code: 'discovery_failed' });
});
test('pre-aborted discovery never calls adapter', async () => {
  const controller = new AbortController(); controller.abort();
  let calls = 0;
  const r = await runDiscovery({ id: 'fixture', async discover() { calls++; return {}; } },
    scope, 'p', { signal: controller.signal });
  assert.equal(r.status, 'aborted'); assert.equal(calls, 0);
});
