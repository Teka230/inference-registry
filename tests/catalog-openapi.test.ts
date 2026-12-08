import { test } from 'node:test';
import assert from 'node:assert/strict';
import { request as httpRequest } from 'node:http';
import { readFileSync } from 'node:fs';
import { createApi } from '../src/server.ts';
import { createDiscoveryApi } from '../src/discovery-api.ts';
import { openSnapshotStore } from '../src/snapshot-store.ts';
import { makeRegistry } from '../src/core.ts';

const spec = JSON.parse(readFileSync(new URL('../docs/catalog.openapi.json', import.meta.url), 'utf8'));
const example = JSON.parse(readFileSync(new URL('../examples/unqualified.profile.json', import.meta.url), 'utf8'));
const token = 'fixture-token-not-a-real-credential-0000';
const paths = [
  ['/v1/discovery/sources', 'get'],
  ['/v1/discovery/sources/{id}', 'get'],
  ['/v1/discovery/sources/{id}', 'post'],
  ['/v1/discovery/sources/{id}/refresh', 'post'],
  ['/v1/discovery/sources/{id}/refresh', 'get'],
  ['/v1/catalog/compare', 'post'],
  ['/v1/catalog/search', 'post'],
];

function resolve(root: any, ref: string) {
  if (!ref.startsWith('#/')) throw new Error('external ref');
  return ref.slice(2).split('/').reduce((cur, part) => cur?.[decodeURIComponent(part)], root);
}
function typeOk(type: string, value: unknown) {
  if (type === 'null') return value === null;
  if (type === 'object') return value !== null && typeof value === 'object' && !Array.isArray(value);
  if (type === 'array') return Array.isArray(value);
  if (type === 'integer') return typeof value === 'number' && Number.isInteger(value);
  return typeof value === type;
}
function explain(schema: any, value: unknown, path = '$'): string | null {
  if (!schema || typeof schema !== 'object') return 'missing schema at ' + path;
  if (schema.$ref) return explain(resolve(spec, schema.$ref), value, path);
  if (schema.allOf) for (const sub of schema.allOf) {
    const failed = explain(sub, value, path);
    if (failed) return failed;
  }
  if (schema.oneOf) {
    const hits = schema.oneOf.filter((sub: any) => explain(sub, value, path) === null);
    if (hits.length !== 1) return path + ' matched ' + hits.length + ' alternatives';
  }
  if (Object.hasOwn(schema, 'const') && schema.const !== value) return path + ' const';
  if (schema.enum && !schema.enum.includes(value)) return path + ' enum';
  const types = schema.type === undefined ? null : Array.isArray(schema.type) ? schema.type : [schema.type];
  if (types && !types.some((type: string) => typeOk(type, value))) return path + ' type';
  if (typeof value === 'string') {
    if (schema.minLength !== undefined && value.length < schema.minLength) return path + ' minLength';
    if (schema.pattern && !new RegExp(schema.pattern).test(value)) return path + ' pattern';
  }
  if (value && typeof value === 'object' && !Array.isArray(value) &&
      (schema.properties || schema.required || schema.additionalProperties === false)) {
    const record = value as Record<string, unknown>;
    if (schema.required?.some((key: string) => !Object.hasOwn(record, key))) return path + ' required';
    if (schema.additionalProperties === false && schema.properties &&
        Object.keys(record).some(key => !Object.hasOwn(schema.properties, key))) return path + ' additional property';
    if (schema.properties) for (const [key, sub] of Object.entries(schema.properties)) {
      if (Object.hasOwn(record, key)) {
        const failed = explain(sub, record[key], path + '.' + key);
        if (failed) return failed;
      }
    }
  }
  if (Array.isArray(value)) {
    if (schema.minItems !== undefined && value.length < schema.minItems) return path + ' minItems';
    if (schema.items) for (let i = 0; i < value.length; i++) {
      const failed = explain(schema.items, value[i], path + '[' + i + ']');
      if (failed) return failed;
    }
  }
  return null;
}
function responseSchema(template: string, method: string, status: number) {
  const operation = spec.paths[template]?.[method];
  const schema = operation?.responses?.[String(status)]?.content?.['application/json']?.schema;
  assert.ok(schema, template + ' ' + method + ' ' + status + ' is not in the catalog contract');
  return schema;
}
function assertContract(template: string, method: string, status: number, body: unknown) {
  const failed = explain(responseSchema(template, method, status), body);
  assert.equal(failed, null, template + ' ' + status + ' ' + failed + ' ' + JSON.stringify(body));
}
function call(port: number, method: string, path: string, headers: Record<string, string> = {}, body?: string) {
  return new Promise<{ status: number; json: unknown; type: string }>((resolvePromise, reject) => {
    const req = httpRequest({ hostname: '127.0.0.1', port, path, method, headers }, res => {
      const chunks: Buffer[] = [];
      res.on('data', chunk => chunks.push(chunk));
      res.on('end', () => {
        const raw = Buffer.concat(chunks).toString('utf8');
        resolvePromise({ status: res.statusCode ?? 0, json: raw ? JSON.parse(raw) : undefined, type: String(res.headers['content-type'] ?? '') });
      });
    });
    req.on('error', reject);
    if (body !== undefined) req.write(body);
    req.end();
  });
}

test('catalog contract lists only the loopback opt-in routes', () => {
  assert.equal(spec.openapi, '3.1.0');
  assert.deepEqual(spec.servers.map((server: any) => server.url), ['http://127.0.0.1:8789']);
  assert.deepEqual(spec.security, [{ bearerAuth: [] }]);
  assert.equal(spec.components.securitySchemes.bearerAuth.scheme, 'bearer');
  assert.deepEqual(Object.entries(spec.paths).flatMap(([path, methods]) => Object.keys(methods).map(method => [path, method])), paths);
  for (const [path, method] of paths) {
    const responses = spec.paths[path][method].responses;
    assert.ok(responses['401'] && responses['403'], path);
  }
  const refs: string[] = [];
  const walk = (value: unknown) => {
    if (!value || typeof value !== 'object') return;
    if (Array.isArray(value)) return value.forEach(walk);
    for (const [key, child] of Object.entries(value)) {
      if (key === '$ref') refs.push(String(child));
      else walk(child);
    }
  };
  walk(spec);
  for (const ref of refs) assert.ok(resolve(spec, ref), ref);
  assert.deepEqual(JSON.stringify(spec).match(/https?:\/\/[^"\s]+/g), ['http://127.0.0.1:8789']);
});

test('live catalog responses match the contract and reads do not refresh', async () => {
  const store = openSnapshotStore(':memory:');
  let calls = 0;
  let mode: 'ok' | 'wait' | 'fail' = 'ok';
  let release: () => void = () => {};
  let entered: () => void = () => {};
  const started = new Promise<void>(resolve => { entered = resolve; });
  const gate = new Promise<void>(resolve => { release = resolve; });
  const server = createDiscoveryApi(store, [{
    id: 'one', scope: example.scope, ttlMs: 60000,
    adapter: { id: 'fixture', async discover() {
      calls++;
      if (mode === 'wait') { entered(); await gate; }
      if (mode === 'fail') throw new Error('private diagnostic');
      return { capabilities: { 'output.text': { support: 'native' as const, availability: 'available' as const, source: 'protocol' as const } } };
    } },
  }], token);
  const registry = createApi(makeRegistry([]));
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  await new Promise<void>(resolve => registry.listen(0, '127.0.0.1', resolve));
  const port = (server.address() as { port: number }).port;
  const registryPort = (registry.address() as { port: number }).port;
  const auth = { authorization: 'Bearer ' + token };
  const json = { ...auth, 'content-type': 'application/json' };
  const query = JSON.stringify({ scope: { consumerRef: example.scope.consumerRef, workspaceRef: null }, capabilityIds: ['output.text'] });
  try {
    const missing = await call(port, 'GET', '/v1/discovery/sources');
    assertContract('/v1/discovery/sources', 'get', missing.status, missing.json);
    assert.equal(missing.status, 401);
    const foreign = await call(port, 'GET', '/v1/discovery/sources', { ...auth, origin: 'https://example.com' });
    assertContract('/v1/discovery/sources', 'get', foreign.status, foreign.json);
    assert.equal(foreign.status, 403);
    const sources = await call(port, 'GET', '/v1/discovery/sources', auth);
    assertContract('/v1/discovery/sources', 'get', sources.status, sources.json);
    assert.equal(sources.status, 200);
    const absent = await call(port, 'GET', '/v1/discovery/sources/missing', auth);
    assertContract('/v1/discovery/sources/{id}', 'get', absent.status, absent.json);
    assert.equal(absent.status, 404);
    const before = await call(port, 'GET', '/v1/discovery/sources/one', auth);
    assertContract('/v1/discovery/sources/{id}', 'get', before.status, before.json);
    assert.equal(before.json, null);
    const posted = await call(port, 'POST', '/v1/discovery/sources/one', auth);
    assertContract('/v1/discovery/sources/{id}', 'post', posted.status, posted.json);
    assert.equal(posted.status, 405);
    const peeked = await call(port, 'GET', '/v1/discovery/sources/one/refresh', auth);
    assertContract('/v1/discovery/sources/{id}/refresh', 'get', peeked.status, peeked.json);
    assert.equal(peeked.status, 405);
    const bodied = await call(port, 'POST', '/v1/discovery/sources/one/refresh', auth, '{}');
    assertContract('/v1/discovery/sources/{id}/refresh', 'post', bodied.status, bodied.json);
    assert.equal(bodied.status, 400);
    const plain = await call(port, 'POST', '/v1/catalog/compare', { ...auth, 'content-type': 'text/plain' }, query);
    assertContract('/v1/catalog/compare', 'post', plain.status, plain.json);
    assert.equal(plain.status, 415);
    const invalid = await call(port, 'POST', '/v1/catalog/compare', json, '{"scope":{}}');
    assertContract('/v1/catalog/compare', 'post', invalid.status, invalid.json);
    assert.equal(invalid.status, 400);
    const huge = await call(port, 'POST', '/v1/catalog/search', json, JSON.stringify({ pad: 'x'.repeat(70000) }));
    assertContract('/v1/catalog/search', 'post', huge.status, huge.json);
    assert.equal(huge.status, 413);
    assert.equal(calls, 0);
    const refreshed = await call(port, 'POST', '/v1/discovery/sources/one/refresh', auth);
    assertContract('/v1/discovery/sources/{id}/refresh', 'post', refreshed.status, refreshed.json);
    assert.equal(refreshed.status, 200);
    assert.equal(JSON.stringify(refreshed.json).includes('private'), false);
    const view = await call(port, 'GET', '/v1/discovery/sources/one', auth);
    assertContract('/v1/discovery/sources/{id}', 'get', view.status, view.json);
    const compared = await call(port, 'POST', '/v1/catalog/compare', json, query);
    assertContract('/v1/catalog/compare', 'post', compared.status, compared.json);
    const found = await call(port, 'POST', '/v1/catalog/search', json, JSON.stringify({
      scope: { consumerRef: example.scope.consumerRef, workspaceRef: null }, required: ['output.text'],
    }));
    assertContract('/v1/catalog/search', 'post', found.status, found.json);
    assert.equal((found.json as any).results[0].status, 'candidate');
    assert.equal((found.json as any).results[0].eligible, false);
    assert.equal(calls, 1);
    mode = 'fail';
    const failed = await call(port, 'POST', '/v1/discovery/sources/one/refresh', auth);
    assertContract('/v1/discovery/sources/{id}/refresh', 'post', failed.status, failed.json);
    assert.equal(failed.status, 503);
    assert.equal(JSON.stringify(failed.json).includes('private'), false);
    assert.equal(calls, 2);
    mode = 'wait';
    const held = call(port, 'POST', '/v1/discovery/sources/one/refresh', auth);
    await started;
    const busy = await call(port, 'POST', '/v1/discovery/sources/one/refresh', auth);
    assertContract('/v1/discovery/sources/{id}/refresh', 'post', busy.status, busy.json);
    assert.equal(busy.status, 409);
    assert.equal(calls, 3);
    release();
    const finished = await held;
    assertContract('/v1/discovery/sources/{id}/refresh', 'post', finished.status, finished.json);
    assert.equal(finished.status, 200);
    assert.equal(calls, 3);
    const other = await call(registryPort, 'POST', '/v1/catalog/compare', json, query);
    assert.equal(other.status, 404);
    assert.equal(spec.paths['/v1/catalog/compare'].post.operationId, 'compareCatalog');
    for (const response of [missing, foreign, sources, absent, before, posted, peeked, bodied, plain, invalid, huge, refreshed, view, compared, found, failed, busy, finished])
      assert.match(response.type, /^application\/json/);
  } finally {
    release();
    server.closeAllConnections();
    registry.closeAllConnections();
    await new Promise<void>(resolve => server.close(() => resolve()));
    await new Promise<void>(resolve => registry.close(() => resolve()));
    store.close();
  }
});
