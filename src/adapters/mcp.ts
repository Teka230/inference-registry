import type { DiscoveryAdapter, DiscoveryObservation } from '../discovery.ts';
import { inventory, inventoryError, isRecord, listPages, validRef, type MetadataRpc } from './rpc-inventory.ts';

/** Inspect a single, already connected MCP server, not an engine's effective tools. */
export function mcpToolsAdapter(rpc: MetadataRpc, serverRef: string): DiscoveryAdapter {
  if (!validRef(serverRef)) throw new Error('invalid server reference');
  return { id: 'mcp-tools', async discover({ scope, signal }) {
    if (scope.connectorId !== 'mcp' || scope.modelId !== null) throw new Error('MCP metadata scope required');
    const result: DiscoveryObservation = { inventories: {
      mcp: inventory([serverRef], false)
    }, capabilities: {} };
    try {
      const page = await listPages(rpc, 'tools/list', {}, 'tools', signal);
      const names = page.items.map(v => isRecord(v) && validRef(v.name) ? serverRef + '/' + v.name : null);
      result.inventories!.tools = inventory(names, page.complete);
      result.capabilities!['resource.tools'] = { support: 'native', availability: 'available', source: 'protocol' };
    } catch { result.inventories!.tools = inventoryError(); }
    return result;
  } };
}
