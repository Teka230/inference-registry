import { test } from 'node:test';
import assert from 'node:assert/strict';
import { request as httpRequest } from 'node:http';
import { readFileSync } from 'node:fs';
import { networkInterfaces } from 'node:os';
import { createApi } from '../src/server.ts';
import { makeRegistry } from '../src/core.ts';

const spec = JSON.parse(readFileSync(new URL('../docs/openapi.json', import.meta.url), 'utf8'));

function resolve(ref: string) {
  return ref.slice(2).split('/').reduce((cur: any, part) => cur?.[decodeURIComponent(part)], spec);
}
function call(host: string, port: number, method: string, path: string, headers: Record<string, string> = {}, body?: string) {
  return new Promise<{ status: number; json: any; headers: Record<string, string | string[] | undefined> }>((resolvePromise, reject) => {
    const req = httpRequest({ hostname: host, port, path, method, headers }, res => {
      const chunks: Buffer[] = [];
      res.on('data', chunk => chunks.push(chunk));
      res.on('end', () => {
        const raw = Buffer.concat(chunks).toString('utf8');
        resolvePromise({ status: res.statusCode ?? 0, json: raw ? JSON.parse(raw) : undefined, headers: res.headers });
      });
    });
    req.on('error', reject);
    if (body !== undefined) req.write(body);
    req.end();
  });
}
function listen(server: ReturnType<typeof createApi>, host: string) {
  return new Promise<number>(resolvePromise => server.listen(0, host, () => resolvePromise((server.address() as { port: number }).port)));
}

test('read-only contract records loopback refusal and closed error bodies', () => {
  assert.match(spec.info.description, /127\.0\.0\.1/);
  assert.match(spec.info.description, /not an execution API/);
  for (const ref of ['#/components/schemas/Health', '#/components/schemas/LocalOnly', '#/components/schemas/NotFound', '#/components/schemas/InvalidRequest', '#/components/schemas/BodyTooLarge', '#/components/schemas/JsonRequired'])
    assert.ok(resolve(ref), ref);
  for (const [path, item] of Object.entries(spec.paths) as [string, any][]) {
    for (const [method, operation] of Object.entries(item)) {
      if (method === 'parameters') continue;
      assert.equal(operation.responses['403'].content['application/json'].schema.$ref, '#/components/schemas/LocalOnly', path);
    }
  }
  assert.equal(spec.paths['/health'].get.responses['200'].content['application/json'].schema.$ref, '#/components/schemas/Health');
  assert.deepEqual(JSON.stringify(spec).match(/https?:\/\/(?!127\.0\.0\.1:8788)[^"\s]+/g), null);
});

test('read-only server accepts only an IPv4 loopback peer', async () => {
  const server = createApi(makeRegistry([]));
  const port = await listen(server, '127.0.0.1');
  const host = { host: '127.0.0.1:' + port };
  try {
    const health = await call('127.0.0.1', port, 'GET', '/health', host);
    assert.equal(health.status, 200);
    assert.deepEqual(health.json, { status: 'ok', mode: 'read-only' });
    assert.match(String(health.headers['content-type']), /^application\/json/);
    assert.equal(health.headers['x-content-type-options'], 'nosniff');
    assert.equal(health.headers['cache-control'], 'no-store');
    const localName = await call('127.0.0.1', port, 'GET', '/health', { host: 'localhost:' + port });
    assert.equal(localName.status, 200);
    const same = await call('127.0.0.1', port, 'GET', '/health', { ...host, 'sec-fetch-site': 'same-origin' });
    assert.equal(same.status, 200);
    const foreignHost = await call('127.0.0.1', port, 'GET', '/health', { host: 'evil.example' });
    assert.equal(foreignHost.status, 403);
    assert.deepEqual(foreignHost.json, { error: 'local_only' });
    const cross = await call('127.0.0.1', port, 'GET', '/health', { ...host, 'sec-fetch-site': 'cross-site' });
    assert.deepEqual(cross.json, { error: 'local_only' });
    const missing = await call('127.0.0.1', port, 'GET', '/missing', host);
    assert.equal(missing.status, 404);
    assert.deepEqual(missing.json, { error: 'not_found' });
    const plain = await call('127.0.0.1', port, 'POST', '/v1/match', { ...host, 'content-type': 'text/plain' }, '{}');
    assert.equal(plain.status, 415);
    assert.deepEqual(plain.json, { error: 'json_required' });
    const broken = await call('127.0.0.1', port, 'POST', '/v1/match', { ...host, 'content-type': 'application/json' }, '{');
    assert.equal(broken.status, 400);
    assert.deepEqual(broken.json, { error: 'invalid_request' });
    const huge = await call('127.0.0.1', port, 'POST', '/v1/match', { ...host, 'content-type': 'application/json' }, 'x'.repeat(70000));
    assert.equal(huge.status, 413);
    assert.deepEqual(huge.json, { error: 'body_too_large' });
    const external = Object.values(networkInterfaces()).flat().find(info => info?.family === 'IPv4' && !info.internal)?.address;
    if (external) {
      const wide = createApi(makeRegistry([]));
      const widePort = await listen(wide, '0.0.0.0');
      try {
        const peer = await call(external, widePort, 'GET', '/health', { host: '127.0.0.1:' + widePort });
        assert.equal(peer.status, 403);
        assert.deepEqual(peer.json, { error: 'local_only' });
      } finally {
        wide.closeAllConnections();
        await new Promise<void>(resolve => wide.close(() => resolve()));
      }
    }
  } finally {
    server.closeAllConnections();
    await new Promise<void>(resolve => server.close(() => resolve()));
  }
});
