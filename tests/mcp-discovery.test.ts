import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runDiscovery } from '../src/discovery.ts';
import { mcpToolsAdapter } from '../src/adapters/mcp.ts';
const scope = { ...JSON.parse(readFileSync(new URL('../examples/unqualified.profile.json', import.meta.url), 'utf8')).scope,
  engineId: 'mcp-server', connectorId: 'mcp', modelId: null };
test('MCP enumerates pages without calling tools or returning raw schemas', async () => {
  const calls: string[] = [];
  const adapter = mcpToolsAdapter(async (method, params) => {
    calls.push(method);
    return params.cursor ? { tools: [{ name: 'write' }] } : {
      tools: [{ name: 'read', inputSchema: { description: 'private value' } }], nextCursor: 'next'
    };
  }, 'fixture');
  const r = await runDiscovery(adapter, scope, 'p');
  assert.equal(r.status, 'ok'); if (r.status !== 'ok') return;
  assert.deepEqual(calls, ['tools/list', 'tools/list']);
  assert.deepEqual(r.profile.resourceInventories.tools.refs, ['fixture/read', 'fixture/write']);
  assert.equal(r.profile.resourceInventories.tools.state, 'complete');
  assert.equal(r.profile.capabilities['tool.mcp'], undefined);
  assert.ok(!JSON.stringify(r.profile).includes('private value'));
});
test('MCP errors are not empty inventories', async () => {
  const r = await runDiscovery(mcpToolsAdapter(async () => { throw new Error('secret'); }, 'fixture'), scope, 'p');
  assert.equal(r.status, 'ok'); if (r.status === 'ok') assert.equal(r.profile.resourceInventories.tools.state, 'error');
});
test('MCP snapshot cannot be relabeled as an app-server model', async () => {
  const r = await runDiscovery(mcpToolsAdapter(async () => ({ tools: [] }), 'fixture'),
    { ...scope, connectorId: 'app-server', modelId: 'model-a' }, 'p');
  assert.equal(r.status, 'error');
});
