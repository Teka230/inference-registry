import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runDiscovery } from '../src/discovery.ts';
import { codexAdapter } from '../src/adapters/codex.ts';
import { listPages } from '../src/adapters/rpc-inventory.ts';
const scope = JSON.parse(readFileSync(new URL('../examples/unqualified.profile.json', import.meta.url), 'utf8')).scope;
test('Codex only requests passive metadata and follows cursor', async () => {
  const calls: string[] = [];
  const r = await runDiscovery(codexAdapter(async (method, params) => {
    calls.push(method);
    if (method === 'model/list') return params.cursor ? { data: [{ model: 'b' }] } : { data: [{ model: 'a' }], nextCursor: 'page2' };
    if (method === 'skills/list') return { data: [{ cwd: '/private/path', skills: [{ name: 'review', path: '/private/skill' }] }] };
    if (method === 'mcpServerStatus/list') return { data: [{ name: 'server', tools: { search: { description: 'private metadata' } } }] };
    throw new Error('unexpected RPC');
  }), scope, 'p');
  assert.equal(r.status, 'ok'); if (r.status !== 'ok') return;
  assert.deepEqual(calls, ['model/list', 'model/list', 'skills/list', 'mcpServerStatus/list']);
  assert.deepEqual(r.profile.resourceInventories.models.refs, ['a', 'b']);
  assert.deepEqual(r.profile.resourceInventories.skills.refs, ['review']);
  assert.deepEqual(r.profile.resourceInventories.tools.refs, ['server/search']);
  assert.equal(r.profile.resourceInventories.tools.state, 'partial');
  assert.equal(r.profile.capabilities['security.tool_free'], undefined);
  assert.ok(!JSON.stringify(r.profile).includes('/private/'));
});
test('failed RPC is error, never confirmed empty', async () => {
  const r = await runDiscovery(codexAdapter(async () => { throw new Error('private data'); }), scope, 'p');
  assert.equal(r.status, 'ok'); if (r.status === 'ok') {
    assert.equal(r.profile.resourceInventories.models.state, 'error');
    assert.equal(r.profile.resourceInventories.skills.state, 'error');
  }
});
test('repeating cursor cannot create an endless scan', async () => {
  let calls = 0;
  const r = await listPages(async () => { calls++; return { data: [], nextCursor: 'same' }; },
    'model/list', {}, 'data', new AbortController().signal);
  assert.equal(calls, 2); assert.equal(r.complete, false);
});
