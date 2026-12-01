# MCP tools inventory

The host supplies an existing connected MCP server and an opaque server reference.
This adapter only issues tools/list, follows bounded pagination, and stores names
namespaced by server. No tools/call, resources/read or prompts/get is implemented.
A complete tool inventory refers only to the server inspected, not the set of tools
exposed to a particular inference model. Use a distinct MCP metadata scope; no model
ID is allowed. Joining server observations to an effective engine/session inventory
requires an explicit binding and policy check in a future resolver.
Tool descriptions, schemas and annotations are intentionally not retained by this
alpha. A richer resource descriptor will need sanitization and provenance.
Source: https://modelcontextprotocol.io/specification/2025-11-25/server/tools
