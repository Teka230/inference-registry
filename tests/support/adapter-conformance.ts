import { test } from 'node:test';
import assert from 'node:assert/strict';
import { runDiscovery, type DiscoveryAdapter, type DiscoveryScope } from '../../src/discovery.ts';
import { makeRegistry, match, validateProfile } from '../../src/core.ts';

/** Use a synthetic, repeatable fixture factory. Never pass a live paid provider. */
export function registerPassiveAdapterConformance(label: string, scope: DiscoveryScope,
  factory: () => DiscoveryAdapter) {
  test(label + ': passive profile, exact scope and no execution grants', async () => {
    const expected = structuredClone(scope);
    const r = await runDiscovery(factory(), scope, 'conformance-profile');
    assert.equal(r.status, 'ok');
    if (r.status !== 'ok') return;
    const profile = validateProfile(r.profile);
    assert.deepEqual(scope, expected);
    assert.deepEqual(profile.scope, expected);
    const ids = Object.keys(profile.capabilities);
    for (const entry of Object.values(profile.capabilities) as any[]) {
      assert.equal(entry.qualification, 'untested');
      assert.equal(entry.authorization, 'unknown');
      assert.ok(entry.evidence.every((e: any) => ['catalog', 'configuration', 'protocol', 'documentation'].includes(e.kind)
        && e.scopeFingerprint === expected.fingerprint));
    }
    for (const entry of Object.values(profile.resourceInventories) as any[]) {
      assert.ok(entry.evidence.every((e: any) => e.scopeFingerprint === expected.fingerprint));
    }
    const registry = makeRegistry([profile]);
    for (const id of ids) {
      const result = match(registry, { required: [id], scope: { consumerRef: expected.consumerRef,
        workspaceRef: expected.workspaceRef, accountRef: expected.accountRef, sessionRef: expected.sessionRef } });
      assert.equal(result.eligible.length, 0);
    }
  });
  test(label + ': pre-aborted discovery', async () => {
    const controller = new AbortController(); controller.abort();
    assert.deepEqual(await runDiscovery(factory(), scope, 'p', { signal: controller.signal }),
      { status: 'aborted', code: 'discovery_aborted' });
  });
}
