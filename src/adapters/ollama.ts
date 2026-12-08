import type { DiscoveryAdapter, DiscoveryObservation, InventoryObservation } from '../discovery.ts';

const validRef = (v: unknown): v is string => typeof v === 'string' &&
  /^[A-Za-z0-9][A-Za-z0-9._:@/+~-]{0,255}$/.test(v) && !v.includes('://') && !v.split('/').includes('..');

async function readJson(response: Response) {
  if (!response.ok || !response.body) throw new Error('metadata unavailable');
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > 2 * 1024 * 1024) throw new Error('metadata too large');
      chunks.push(value);
    }
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } finally { await reader.cancel().catch(() => {}); reader.releaseLock(); }
}

/** One architecture context_length from model_info. Conflicting or non-integer values stay unknown. */
function contextTokens(info: unknown) {
  if (!info || typeof info !== 'object' || Array.isArray(info)) return undefined;
  const values = new Set<number>();
  for (const [key, value] of Object.entries(info)) {
    if (!/^[a-z][a-z0-9]*\.context_length$/.test(key)) continue;
    if (!Number.isSafeInteger(value) || value < 1) return undefined;
    values.add(value);
  }
  return values.size === 1 ? [...values][0] : undefined;
}

/** Loopback-only passive metadata adapter; never pulls or runs a model. */
export function ollamaAdapter(options: { port?: number; fetcher?: typeof fetch } = {}): DiscoveryAdapter {
  const port = options.port ?? 11434;
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('invalid port');
  const base = 'http://127.0.0.1:' + port;
  const fetcher = options.fetcher ?? fetch;
  return { id: 'ollama-http', async discover({ scope, signal }) {
    if (scope.engineId !== 'ollama') throw new Error('scope mismatch');
    const req = async (path: '/api/tags' | '/api/show', init: RequestInit = {}) =>
      readJson(await fetcher(base + path, { ...init, signal, redirect: 'error' }));
    let models: InventoryObservation;
    let refs: string[];
    try {
      const data = await req('/api/tags');
      if (!data || !Array.isArray(data.models)) throw new Error('invalid tags');
      const names = data.models.map((m: any) => m?.name);
      refs = [...new Set<string>(names.filter(validRef))].slice(0, 2048);
      models = { state: names.every(validRef) && new Set(names).size <= 2048 ? 'complete' : 'partial',
        refs, source: 'protocol' };
    } catch { return { inventories: { models: { state: 'error', refs: [], source: 'protocol' } } }; }
    const result: DiscoveryObservation = { inventories: { models },
      capabilities: { 'resource.models': { support: 'native', availability: 'available', source: 'protocol' } } };
    if (!scope.modelId || !refs.includes(scope.modelId)) return result;
    try {
      const info = await req('/api/show', { method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ model: scope.modelId }) });
      const tokens = contextTokens(info?.model_info);
      if (tokens !== undefined) result.resources = [{ kind: 'models', ref: scope.modelId, metadata: { contextTokens: tokens } }];
      if (!Array.isArray(info?.capabilities)) return result;
      const map: Record<string, string[]> = { completion: ['input.text', 'output.text'], vision: ['input.image'],
        tools: ['tool.function_call'], embedding: ['output.embedding'], thinking: ['model.reasoning'] };
      for (const [name, ids] of Object.entries(map)) {
        if (!info.capabilities.includes(name)) continue;
        for (const id of ids) result.capabilities![id] = { support: 'native', availability: 'unknown', source: 'protocol' };
      }
    } catch { /* Model metadata was not obtained; leave its capabilities unknown. */ }
    return result;
  } };
}
