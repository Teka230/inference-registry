import type { DiscoveryAdapter, DiscoveryObservation } from '../discovery.ts';
import { inventory, inventoryError, isRecord, listPages, type MetadataRpc } from './rpc-inventory.ts';

/** Use an already initialized, caller-owned Codex App Server connection. */
export function codexAdapter(rpc: MetadataRpc, options: { workspacePath?: string } = {}): DiscoveryAdapter {
  return { id: 'codex-app-server', async discover({ scope, signal }) {
    if (scope.engineId !== 'codex' || scope.connectorId !== 'app-server') throw new Error('scope mismatch');
    const result: DiscoveryObservation = { capabilities: {}, inventories: {} };
    const listed = (kind: string, refs: unknown[], complete: boolean) => {
      result.inventories![kind] = inventory(refs, complete);
      result.capabilities!['resource.' + kind] = { support: 'native', availability: 'available', source: 'protocol' };
    };
    try {
      const models = await listPages(rpc, 'model/list', { limit: 100 }, 'data', signal);
      listed('models', models.items.map(v => isRecord(v) ? v.model ?? v.id : null), models.complete);
    } catch { result.inventories!.models = inventoryError(); }
    signal.throwIfAborted();
    try {
      const value = await rpc('skills/list', options.workspacePath ? { cwds: [options.workspacePath] } : {}, signal);
      if (!isRecord(value) || !Array.isArray(value.data)) throw new Error('invalid skills');
      const names: unknown[] = [];
      let complete = true;
      for (const entry of value.data) {
        if (!isRecord(entry) || !Array.isArray(entry.skills)) { complete = false; continue; }
        if (Array.isArray(entry.errors) && entry.errors.length) complete = false;
        for (const skill of entry.skills) names.push(isRecord(skill) ? skill.name : null);
      }
      listed('skills', names, complete);
    } catch { result.inventories!.skills = inventoryError(); }
    signal.throwIfAborted();
    try {
      const servers = await listPages(rpc, 'mcpServerStatus/list', { limit: 100 }, 'data', signal);
      listed('mcp', servers.items.map(v => isRecord(v) ? v.name : null), servers.complete);
      const tools: unknown[] = [];
      let complete = servers.complete;
      for (const server of servers.items) {
        if (!isRecord(server) || typeof server.name !== 'string' || !isRecord(server.tools)) { complete = false; continue; }
        for (const name of Object.keys(server.tools)) tools.push(server.name + '/' + name);
      }
      // This is the MCP tool subset, never the full native tool inventory.
      listed('tools', tools, false);
    } catch { result.inventories!.mcp = inventoryError(); result.inventories!.tools = inventoryError(); }
    return result;
  } };
}
