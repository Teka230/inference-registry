import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { runDiscovery } from '../src/discovery.ts';
import { ollamaAdapter } from '../src/adapters/ollama.ts';
const scope = { ...JSON.parse(readFileSync(new URL('../examples/unqualified.profile.json', import.meta.url), 'utf8')).scope,
  engineId: 'ollama', connectorId: 'http', modelId: 'fixture:latest' };
test('loopback metadata requests never invoke inference', async () => {
  const seen: string[] = [];
  const server = createServer((req, res) => {
    seen.push(req.method + ' ' + req.url);
    res.setHeader('content-type', 'application/json');
    if (req.url === '/api/tags') res.end(JSON.stringify({ models: [{ name: 'fixture:latest' }] }));
    else if (req.url === '/api/show') res.end(JSON.stringify({ capabilities: ['completion', 'vision', 'tools'] }));
    else { res.statusCode = 404; res.end('{}'); }
  });
  await new Promise<void>(r => server.listen(0, '127.0.0.1', r));
  try {
    const r = await runDiscovery(ollamaAdapter({ port: (server.address() as { port: number }).port }), scope, 'p');
    assert.equal(r.status, 'ok'); if (r.status !== 'ok') return;
    assert.deepEqual(seen, ['GET /api/tags', 'POST /api/show']);
    assert.equal(r.profile.resourceInventories.models.state, 'complete');
    assert.equal(r.profile.capabilities['input.image'].availability, 'unknown');
    assert.equal(r.profile.capabilities['tool.function_call'].qualification, 'untested');
    assert.deepEqual(r.resources, []);
  } finally { server.closeAllConnections(); await new Promise<void>(r => server.close(() => r())); }
});
test('failed enumeration differs from empty tags', async () => {
  const fail = await runDiscovery(ollamaAdapter({ fetcher: async () => new Response('{}', { status: 500 }) }), scope, 'p');
  const empty = await runDiscovery(ollamaAdapter({ fetcher: async () => Response.json({ models: [] }) }), scope, 'p');
  assert.equal(fail.status, 'ok'); assert.equal(empty.status, 'ok');
  if (fail.status === 'ok' && empty.status === 'ok') {
    assert.equal(fail.profile.resourceInventories.models.state, 'error');
    assert.equal(empty.profile.resourceInventories.models.state, 'complete');
  }
});
test('never inspects an unlisted model and refuses redirect following', async () => {
  let count = 0;
  const r = await runDiscovery(ollamaAdapter({ fetcher: async (url, init) => {
    count++; assert.equal(url, 'http://127.0.0.1:11434/api/tags'); assert.equal(init?.redirect, 'error');
    return Response.json({ models: [{ name: 'other' }] });
  } }), scope, 'p');
  assert.equal(r.status, 'ok'); assert.equal(count, 1);
});
test('one architecture context_length is a passive descriptor', async () => {
  const body = { capabilities: ['completion'], model_info: { 'general.architecture': 'llama', 'llama.context_length': 8192 },
    modelfile: 'FROM /Users/matt/.ollama/secret\nPARAMETER num_ctx 4096', parameters: 'num_ctx 111' };
  const r = await runDiscovery(ollamaAdapter({ port: 9, fetcher: async url =>
    Response.json(String(url).endsWith('/api/tags') ? { models: [{ name: 'fixture:latest' }] } : body) }), scope, 'p');
  assert.equal(r.status, 'ok'); if (r.status !== 'ok') return;
  assert.deepEqual(r.resources, [{ kind: 'models', ref: 'fixture:latest', metadata: { contextTokens: 8192 } }]);
  assert.equal(JSON.stringify(r).includes('/Users/'), false);
  assert.equal(JSON.stringify(r).includes('num_ctx'), false);
});
test('conflicting or free-form context claims stay unknown', async () => {
  for (const model_info of [{ 'llama.context_length': 8192, 'qwen2.context_length': 4096 },
    { 'llama.context_length': '8192' }, { 'tokenizer.ggml.context_length': 8192 }, {}]) {
    const r = await runDiscovery(ollamaAdapter({ port: 9, fetcher: async url =>
      Response.json(String(url).endsWith('/api/tags') ? { models: [{ name: 'fixture:latest' }] } :
        { capabilities: ['completion'], parameters: 'num_ctx 4096', model_info }) }), scope, 'p');
    assert.equal(r.status, 'ok'); if (r.status === 'ok') assert.deepEqual(r.resources, []);
  }
});
