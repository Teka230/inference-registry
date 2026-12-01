import type { DiscoveryAdapter, DiscoveryObservation } from '../discovery.ts';
import { inventory, isRecord } from './rpc-inventory.ts';

/** ACP v1 snapshots supplied by an existing, caller-owned connection. */
export function acpAdapter(initialized: unknown, session?: unknown): DiscoveryAdapter {
  return { id: 'acp-v1', async discover({ scope }) {
    if (scope.connectorId !== 'acp' || !isRecord(initialized) || initialized.protocolVersion !== 1 ||
        (scope.protocolVersion !== null && scope.protocolVersion !== '1')) throw new Error('incompatible ACP scope');
    const result: DiscoveryObservation = { capabilities: {}, inventories: {} };
    const observe = (id: string, value: unknown) => {
      if (typeof value === 'boolean') result.capabilities![id] = {
        support: value ? 'native' : 'unsupported', availability: 'unknown', source: 'protocol'
      };
    };
    const caps = initialized.agentCapabilities;
    if (isRecord(caps)) {
      observe('session.resume', caps.loadSession);
      if (isRecord(caps.promptCapabilities)) {
        observe('input.image', caps.promptCapabilities.image);
        observe('input.audio', caps.promptCapabilities.audio);
        observe('input.context_attachment', caps.promptCapabilities.embeddedContext);
      }
    }
    observe('input.text', true);
    if (isRecord(initialized.agentInfo) && typeof initialized.agentInfo.name === 'string') {
      result.inventories!.agents = inventory([initialized.agentInfo.name], false);
    }
    // A session snapshot cannot establish a global list of models or agents.
    if (session === undefined) return result;
    if (!scope.sessionRef || !isRecord(session)) throw new Error('session scope required');
    if (Array.isArray(session.configOptions)) {
      for (const [category, kind] of [['model', 'models'], ['mode', 'profiles']] as const) {
        const options = session.configOptions.filter((v: unknown) => isRecord(v) && v.category === category && v.type === 'select');
        if (options.length === 0) continue;
        const refs: unknown[] = [];
        let complete = true;
        for (const option of options) {
          if (!Array.isArray(option.options)) { complete = false; continue; }
          for (const value of option.options) {
            if (isRecord(value) && Array.isArray(value.options)) {
              for (const entry of value.options) refs.push(isRecord(entry) ? entry.value : null);
            } else refs.push(isRecord(value) ? value.value : null);
          }
        }
        result.inventories![kind] = inventory(refs, complete);
        if (category === 'model' && refs.length > 0) observe('model.select', true);
      }
    }
    return result;
  } };
}
