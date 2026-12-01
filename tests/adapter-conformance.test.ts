import { readFileSync } from 'node:fs';
import { registerPassiveAdapterConformance } from './support/adapter-conformance.ts';
import { modelsDevAdapter, ollamaAdapter, codexAdapter, acpAdapter, mcpToolsAdapter } from '../src/index.ts';
const scope = JSON.parse(readFileSync(new URL('../examples/unqualified.profile.json', import.meta.url), 'utf8')).scope;
registerPassiveAdapterConformance('Models.dev', { ...scope, providerId: 'fixture', modelId: 'a' },
  () => modelsDevAdapter({ fixture: { models: { a: { reasoning: true } } } }));
registerPassiveAdapterConformance('Ollama', { ...scope, engineId: 'ollama', connectorId: 'http', modelId: null },
  () => ollamaAdapter({ fetcher: async () => Response.json({ models: [{ name: 'a' }] }) }));
registerPassiveAdapterConformance('Codex', scope, () => codexAdapter(async () => ({ data: [] })));
registerPassiveAdapterConformance('ACP', { ...scope, engineId: 'cursor', connectorId: 'acp', protocolVersion: '1' },
  () => acpAdapter({ protocolVersion: 1, agentInfo: { name: 'fixture' }, agentCapabilities: { loadSession: true } }));
registerPassiveAdapterConformance('MCP', { ...scope, engineId: 'mcp-server', connectorId: 'mcp', modelId: null },
  () => mcpToolsAdapter(async () => ({ tools: [{ name: 'read' }] }), 'fixture'));
