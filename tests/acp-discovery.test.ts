import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runDiscovery } from '../src/discovery.ts';
import { acpAdapter } from '../src/adapters/acp.ts';
const scope = { ...JSON.parse(readFileSync(new URL('../examples/unqualified.profile.json', import.meta.url), 'utf8')).scope,
  engineId: 'cursor', connectorId: 'acp', protocolVersion: '1' };
const init = { protocolVersion: 1, agentInfo: { name: 'fixture' },
  agentCapabilities: { loadSession: true, promptCapabilities: { image: true, audio: false, embeddedContext: true },
    mcpCapabilities: { http: true } } };
test('ACP negotiation is not a tool or subagent inventory', async () => {
  const r = await runDiscovery(acpAdapter(init), scope, 'p');
  assert.equal(r.status, 'ok'); if (r.status !== 'ok') return;
  assert.equal(r.profile.capabilities['input.image'].support, 'native');
  assert.equal(r.profile.capabilities['input.audio'].support, 'unsupported');
  assert.equal(r.profile.capabilities['session.resume'].availability, 'unknown');
  assert.equal(r.profile.capabilities['tool.mcp'], undefined);
  assert.equal(r.profile.capabilities['agent.subagents'], undefined);
  assert.equal(r.profile.resourceInventories.agents.state, 'partial');
});
test('session options support flat and grouped model values without changing selection', async () => {
  const session = { configOptions: [{ category: 'model', type: 'select', options: [
    { group: 'recommended', options: [{ value: 'a' }, { value: 'b' }] }
  ] }, { category: 'mode', type: 'select', options: [{ value: 'ask' }] }] };
  const r = await runDiscovery(acpAdapter(init, session), { ...scope, sessionRef: 'session-ref' }, 'p');
  assert.equal(r.status, 'ok'); if (r.status !== 'ok') return;
  assert.deepEqual(r.profile.resourceInventories.models.refs, ['a', 'b']);
  assert.deepEqual(r.profile.resourceInventories.profiles.refs, ['ask']);
  assert.equal(r.profile.capabilities['security.read_only'], undefined);
  assert.equal((await runDiscovery(acpAdapter(init, session), scope, 'p')).status, 'error');
});
test('unrecognized major protocol fails closed', async () => {
  const r = await runDiscovery(acpAdapter({ protocolVersion: 2 }), scope, 'p');
  assert.equal(r.status, 'error');
});
