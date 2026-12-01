# Codex App Server passive discovery

Uses an initialized caller-owned RPC connection. Does not launch Codex, read account
credentials, start a thread, call turn/start, or change configuration. The caller must
bind that connection to the stated scope; the registry does not verify its identity.
The optional workspacePath is passed only to skills/list, never included in the output.
Reads model/list, skills/list and mcpServerStatus/list; list pagination is bounded.
MCP tools are always a partial tool inventory, not native tools. A listed skill or tool
does not establish that it is enabled or authorized. Unknown RPC versions and failures
are not converted into empty lists. No tool-free qualification is inferred.
Fixture tests do not establish compatibility with any installed Codex version.

Protocol reference: https://developers.openai.com/codex/app-server/
