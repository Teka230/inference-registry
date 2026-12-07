import type { DiscoveryAdapter, DiscoveryObservation, CapabilityObservation } from '../discovery.ts';

const record = (v: unknown): v is Record<string, any> => !!v && typeof v === 'object' && !Array.isArray(v);
const ref = (v: string) => /^[A-Za-z0-9][A-Za-z0-9._:@/+~-]{0,255}$/.test(v) && !v.includes('://') && !v.split('/').includes('..');

/** Import caller-supplied Models.dev v1 JSON, without fetching or invoking anything. */
export function modelsDevAdapter(catalog: unknown): DiscoveryAdapter {
  return { id: 'models-dev-v1', async discover({ scope }) {
    if (!scope.providerId || !record(catalog) || !Object.hasOwn(catalog, scope.providerId)) {
      return { inventories: { models: { state: 'unknown', refs: [], source: 'catalog' } } };
    }
    const provider = catalog[scope.providerId];
    if (!record(provider) || !record(provider.models)) throw new Error('invalid catalog');
    const ids = Object.keys(provider.models);
    const refs = ids.filter(id => ref(id) && record(provider.models[id])).slice(0, 2048);
    const result: DiscoveryObservation = { inventories: { models: {
      state: refs.length === ids.length ? 'complete' : 'partial', refs, source: 'catalog'
    } } };
    const id = scope.modelId;
    if (!id || !refs.includes(id) || !Object.hasOwn(provider.models, id) || !record(provider.models[id])) return result;
    const model = provider.models[id];
    const metadata: {contextTokens?:number;outputTokens?:number} = {};
    if (Number.isSafeInteger(model.limit?.context) && model.limit.context > 0) metadata.contextTokens=model.limit.context;
    if (Number.isSafeInteger(model.limit?.output) && model.limit.output > 0) metadata.outputTokens=model.limit.output;
    if (Object.keys(metadata).length) result.resources=[{kind:'models',ref:id,metadata}];
    const caps: Record<string, CapabilityObservation> = {};
    const observe = (key: string, value: unknown) => {
      if (typeof value === 'boolean') caps[key] = { support: value ? 'native' : 'unsupported',
        availability: 'unknown', source: 'catalog' };
    };
    observe('model.reasoning', model.reasoning);
    observe('tool.function_call', model.tool_call);
    for (const direction of ['input', 'output'] as const) {
      const modalities = model.modalities?.[direction];
      if (!Array.isArray(modalities)) continue;
      for (const name of ['text', 'image', 'audio', 'video']) {
        if (modalities.some(v => typeof v === 'string' && (v === name || v.startsWith(name + '/'))))
          observe(direction + '.' + name, true);
      }
    }
    // structured_output alone does not establish strict JSON Schema semantics.
    // Model metadata does not establish access to a tool, a session or an authenticated account.
    result.capabilities = caps;
    return result;
  } };
}
