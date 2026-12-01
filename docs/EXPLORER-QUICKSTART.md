# Explorer quickstart

Run with Node >=22.16.0 from the repository root:

    node --experimental-strip-types examples/explorer-demo.ts

Open http://127.0.0.1:8790 in a browser. The demo creates four **synthetic**
catalog, Ollama, Codex and ACP profiles using fixtures, a local SQLite store,
and the actual catalog API. No installed engines, model calls or credentials.
The observations expire after one hour; restart the demo to seed new ones.

To connect to an existing catalog service, configure IR_MCP_PORT, IR_MCP_TOKEN,
IR_MCP_SCOPE and optionally IR_EXPLORER_PORT, then run:

    node --experimental-strip-types src/explorer.ts

The service must bind to 127.0.0.1. Open that exact address, not localhost.
The token and scope are supplied to the server only, not the browser.
Anyone able to access the local Explorer can read its fixed-scope view.
Do not expose it on a network or treat it as multi-user authentication.
The demo and normal Explorer do not automatically refresh provider discovery.

The demo header explicitly labels synthetic data. Set IR_EXPLORER_PORT=0 for an ephemeral port; the launcher prints its actual URL. The subprocess integration test covers the real gateway and catalog, not browser DOM interaction.
