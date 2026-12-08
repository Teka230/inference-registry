import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { profileSchema, validateProfile } from '../src/core.ts';

const lexical = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/;
const applied = new Set(['type', 'const', 'enum', 'required', 'properties', 'additionalProperties', 'propertyNames', 'items', 'minLength', 'minItems', 'pattern', 'uniqueItems', 'allOf', 'if', 'then', 'contains']);
const annotations = new Set(['$schema', '$id', '$defs', 'format']);
const example = JSON.parse(readFileSync(new URL('../examples/unqualified.profile.json', import.meta.url), 'utf8'));

function resolve(ref: string) {
  if (!ref.startsWith('#/')) throw new Error('external ref');
  return ref.slice(2).split('/').reduce((cur: any, part) => cur?.[decodeURIComponent(part)], profileSchema);
}
function typeOk(type: string, value: unknown) {
  if (type === 'null') return value === null;
  if (type === 'object') return value !== null && typeof value === 'object' && !Array.isArray(value);
  if (type === 'array') return Array.isArray(value);
  if (type === 'integer') return typeof value === 'number' && Number.isInteger(value);
  return typeof value === type;
}
function explain(schema: any, value: unknown, path = '$'): string | null {
  if (!schema || typeof schema !== 'object' || Array.isArray(schema)) return 'missing schema at ' + path;
  if (schema.$ref) return explain(resolve(schema.$ref), value, path);
  if (schema.allOf) for (const sub of schema.allOf) {
    const failed = explain(sub, value, path);
    if (failed) return failed;
  }
  if (schema.if && explain(schema.if, value, path) === null) {
    const failed = explain(schema.then, value, path);
    if (failed) return failed;
  }
  if (Object.hasOwn(schema, 'const') && schema.const !== value) return path + ' const';
  if (schema.enum && !schema.enum.includes(value)) return path + ' enum';
  const types = schema.type === undefined ? null : Array.isArray(schema.type) ? schema.type : [schema.type];
  if (types && !types.some((type: string) => typeOk(type, value))) return path + ' type';
  if (typeof value === 'string') {
    if (schema.minLength !== undefined && value.length < schema.minLength) return path + ' minLength';
    if (schema.pattern && !new RegExp(schema.pattern).test(value)) return path + ' pattern';
  }
  if (value !== null && typeof value === 'object' && !Array.isArray(value)) {
    const record = value as Record<string, unknown>;
    if (schema.propertyNames) for (const key of Object.keys(record)) {
      const failed = explain(schema.propertyNames, key, path + '/' + key);
      if (failed) return failed;
    }
    if (schema.required?.some((key: string) => !Object.hasOwn(record, key))) return path + ' required';
    const properties = schema.properties ?? {};
    if (schema.additionalProperties === false && Object.keys(record).some(key => !Object.hasOwn(properties, key))) return path + ' additional';
    if (schema.additionalProperties && typeof schema.additionalProperties === 'object') {
      for (const key of Object.keys(record)) if (!Object.hasOwn(properties, key)) {
        const failed = explain(schema.additionalProperties, record[key], path + '/' + key);
        if (failed) return failed;
      }
    }
    for (const [key, sub] of Object.entries(properties)) if (Object.hasOwn(record, key)) {
      const failed = explain(sub, record[key], path + '/' + key);
      if (failed) return failed;
    }
  }
  if (Array.isArray(value)) {
    if (schema.minItems !== undefined && value.length < schema.minItems) return path + ' minItems';
    if (schema.uniqueItems && new Set(value.map(item => JSON.stringify(item))).size !== value.length) return path + ' uniqueItems';
    if (schema.items) for (let i = 0; i < value.length; i++) {
      const failed = explain(schema.items, value[i], path + '[' + i + ']');
      if (failed) return failed;
    }
    if (schema.contains && !value.some(item => explain(schema.contains, item, path) === null)) return path + ' contains';
  }
  return null;
}
function walk(schema: any, path: string) {
  if (!schema || typeof schema !== 'object') return;
  if (Array.isArray(schema)) return schema.forEach((item, index) => walk(item, path + '[' + index + ']'));
  if (schema.$ref) {
    assert.deepEqual(Object.keys(schema), ['$ref'], path);
    assert.ok(resolve(schema.$ref), schema.$ref);
    return;
  }
  for (const key of Object.keys(schema)) {
    if (key === 'format') {
      assert.equal(schema.format, 'date-time', path);
      assert.equal(schema.pattern, lexical.source, path);
    }
    if (!applied.has(key) && !annotations.has(key)) throw new Error('unchecked keyword ' + key + ' at ' + path);
  }
  if (schema.$defs) for (const [key, sub] of Object.entries(schema.$defs)) walk(sub, path + '/$defs/' + key);
  if (schema.properties) for (const [key, sub] of Object.entries(schema.properties)) walk(sub, path + '/' + key);
  if (schema.additionalProperties && typeof schema.additionalProperties === 'object') walk(schema.additionalProperties, path + '/additional');
  if (schema.propertyNames) walk(schema.propertyNames, path + '/propertyNames');
  if (schema.items) walk(schema.items, path + '/items');
  if (schema.allOf) walk(schema.allOf, path + '/allOf');
  if (schema.if) walk(schema.if, path + '/if');
  if (schema.then) walk(schema.then, path + '/then');
  if (schema.contains) walk(schema.contains, path + '/contains');
}
function accepts(profile: unknown) {
  try { validateProfile(profile); return true; } catch { return false; }
}
function proof(profile: any, extra: Record<string, unknown> = {}) {
  return { kind: 'contract_test', ref: 'synthetic-fixture', observedAt: '2026-12-01T09:00:00Z', expiresAt: '2026-12-01T11:00:00Z', scopeFingerprint: profile.scope.fingerprint, ...extra };
}
function edit(change: (profile: any) => void) {
  const profile = structuredClone(example);
  change(profile);
  return profile;
}

test('profile schema keywords are checked and the read-only contract copies them', () => {
  walk(profileSchema, '#');
  assert.equal(profileSchema.$defs.nonBlank.pattern, '\\S');
  const spec = JSON.parse(readFileSync(new URL('../docs/openapi.json', import.meta.url), 'utf8'));
  const { $schema, $id, ...body } = profileSchema;
  assert.equal($schema, 'https://json-schema.org/draft/2020-12/schema');
  assert.equal($id, 'urn:inference-registry:inference-profile:v1');
  assert.deepEqual(spec.components.schemas.Profile, body);
});

test('validator and published schema agree except the documented residuals', () => {
  const cases: [string, unknown, boolean, boolean][] = [
    ['example', example, true, true],
    ['padded id', edit(p => { p.id = ' x '; }), true, true],
    ['version string', edit(p => { p.scope.engineVersion = '1.2'; }), true, true],
    ['offset timestamp', edit(p => { p.observedAt = '2026-12-01T00:00:00+01:00'; }), true, true],
    ['null expiry', edit(p => { p.capabilities['security.tool_free'].evidence = [proof(p, { expiresAt: null })]; }), true, true],
    ['passed emulated', edit(p => { const c = p.capabilities['security.tool_free']; c.qualification = 'passed'; c.support = 'emulated'; c.evidence = [proof(p)]; }), true, true],
    ['failed unknown support', edit(p => { const c = p.capabilities['security.tool_free']; c.qualification = 'failed'; c.support = 'unknown'; c.evidence = [proof(p)]; }), true, true],
    ['complete inventory', edit(p => { p.resourceInventories.tools.state = 'complete'; p.resourceInventories.tools.evidence = [{ kind: 'protocol', ref: 'list', observedAt: '2026-12-01T00:00:00Z', scopeFingerprint: p.scope.fingerprint }]; }), true, true],
    ['blank id', edit(p => { p.id = ' '; }), false, false],
    ['empty version', edit(p => { p.scope.engineVersion = ''; }), false, false],
    ['blank workspace', edit(p => { p.scope.workspaceRef = ' '; }), false, false],
    ['extra field', edit(p => { p.extra = true; }), false, false],
    ['unknown capability', edit(p => { p.capabilities['made.up'] = {}; }), false, false],
    ['bad timestamp', edit(p => { p.observedAt = 'yesterday'; }), false, false],
    ['bad evidence kind', edit(p => { p.capabilities['security.tool_free'].evidence = [{ kind: 'note', ref: 'x', observedAt: '2026-12-01T00:00:00Z', scopeFingerprint: p.scope.fingerprint }]; }), false, false],
    ['passed without proof', edit(p => { const c = p.capabilities['security.tool_free']; c.qualification = 'passed'; c.support = 'native'; c.evidence = []; }), false, false],
    ['passed unsupported', edit(p => { const c = p.capabilities['security.tool_free']; c.qualification = 'passed'; c.support = 'unsupported'; c.evidence = [proof(p)]; }), false, false],
    ['duplicate refs', edit(p => { p.resourceInventories.tools.refs = ['a', 'a']; }), false, false],
    ['blank ref', edit(p => { p.resourceInventories.tools.refs = [' ']; }), false, false],
    ['impossible instant', edit(p => { p.observedAt = '2026-13-40T99:99:99Z'; }), false, true],
    ['cross-scope proof', edit(p => { const c = p.capabilities['security.tool_free']; c.qualification = 'passed'; c.support = 'native'; c.evidence = [proof(p, { scopeFingerprint: 'other' })]; }), false, true],
    ['expiry before observation', edit(p => { p.capabilities['security.tool_free'].evidence = [proof(p, { observedAt: '2026-12-01T11:00:00Z', expiresAt: '2026-12-01T09:00:00Z' })]; }), false, true],
    ['equal expiry', edit(p => { p.capabilities['security.tool_free'].evidence = [proof(p, { expiresAt: '2026-12-01T09:00:00Z' })]; }), false, true],
    ['complete without evidence', edit(p => { p.resourceInventories.tools.state = 'complete'; }), false, true],
    ['complete other fingerprint', edit(p => { p.resourceInventories.tools.state = 'complete'; p.resourceInventories.tools.evidence = [{ kind: 'protocol', ref: 'list', observedAt: '2026-12-01T00:00:00Z', scopeFingerprint: 'other' }]; }), false, true],
  ];
  const residuals = cases.filter(([, , validatorOk, schemaOk]) => !validatorOk && schemaOk).map(([name]) => name);
  assert.deepEqual(residuals, ['impossible instant', 'cross-scope proof', 'expiry before observation', 'equal expiry', 'complete without evidence', 'complete other fingerprint']);
  for (const [name, profile, validatorOk, schemaOk] of cases) {
    assert.equal(accepts(profile), validatorOk, name);
    const failed = explain(profileSchema, profile);
    assert.equal(failed === null, schemaOk, name + ' ' + failed);
    assert.equal(validatorOk && !schemaOk, false, name);
  }
});
