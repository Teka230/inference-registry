import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runDiscovery } from '../src/discovery.ts';
import { modelsDevAdapter } from '../src/adapters/models-dev.ts';
const scope = { ...JSON.parse(readFileSync(new URL('../examples/unqualified.profile.json', import.meta.url), 'utf8')).scope,
  providerId: 'fixture', modelId: 'model-a' };
const catalog = { fixture: { models: { 'model-a': { reasoning: true, tool_call: false, structured_output: true,
  modalities: { input: ['text', 'image/png'], output: ['text'] } }, 'model-b': {} } } };
test('Models.dev catalog facts are not runtime availability or qualification', async () => {
  const r = await runDiscovery(modelsDevAdapter(catalog), scope, 'model-a');
  assert.equal(r.status, 'ok'); if (r.status !== 'ok') return;
  assert.deepEqual(r.profile.resourceInventories.models.refs, ['model-a', 'model-b']);
  assert.equal(r.profile.capabilities['input.image'].support, 'native');
  assert.equal(r.profile.capabilities['tool.function_call'].support, 'unsupported');
  assert.equal(r.profile.capabilities['model.reasoning'].availability, 'unknown');
  assert.equal(r.profile.capabilities['model.reasoning'].qualification, 'untested');
  assert.equal(r.profile.capabilities['output.json_schema'], undefined);
  assert.equal(r.profile.capabilities['tool.mcp'], undefined);
});
test('unknown provider is not an empty catalog', async () => {
  const r = await runDiscovery(modelsDevAdapter({}), scope, 'p');
  assert.equal(r.status, 'ok'); if (r.status === 'ok') assert.equal(r.profile.resourceInventories.models.state, 'unknown');
});
test('unsafe catalog references yield partial inventory', async () => {
  const r = await runDiscovery(modelsDevAdapter({ fixture: { models: { 'https://private.example': {} } } }), scope, 'p');
  assert.equal(r.status, 'ok'); if (r.status === 'ok') assert.equal(r.profile.resourceInventories.models.state, 'partial');
});
test('malformed provider is a discovery failure', async () => {
  const r = await runDiscovery(modelsDevAdapter({ fixture: { models: [] } }), scope, 'p');
  assert.equal(r.status, 'error');
});
test('selected model limits are passive typed descriptors', async () => {
  const r = await runDiscovery(modelsDevAdapter({ fixture: { models: {
    'model-a': { limit: { context: 16384, output: 2048 } },
    'model-b': { limit: { context: 99999 } }
  } } }), scope, 'p');
  assert.equal(r.status, 'ok'); if (r.status !== 'ok') return;
  assert.deepEqual(r.resources,[{kind:'models',ref:'model-a',metadata:{contextTokens:16384,outputTokens:2048}}]);
});
test('unlisted or malformed descriptor is rejected before persistence', async () => {
  const r=await runDiscovery({id:'bad',async discover(){return {
    inventories:{models:{state:'complete',refs:['a'],source:'catalog'}},
    resources:[{kind:'models',ref:'b',metadata:{contextTokens:100}}]
  };}},scope,'p');
  assert.equal(r.status,'error');
});
