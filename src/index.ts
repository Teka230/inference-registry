export { taxonomy, profileSchema, validateProfile, makeRegistry, match } from './core.ts';
export * from './discovery.ts';
export { modelsDevAdapter } from './adapters/models-dev.ts';
export { ollamaAdapter } from './adapters/ollama.ts';
export { codexAdapter } from './adapters/codex.ts';
export { acpAdapter } from './adapters/acp.ts';
export { mcpToolsAdapter } from './adapters/mcp.ts';
export type { MetadataRpc } from './adapters/rpc-inventory.ts';
