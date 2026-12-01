# MCP quickstart (synthetic demo)

Run with Node >=22.16.0 from the repository root. This is a fixture, not an
installed-engine qualification. In a shell generate a temporary local token:

    export IR_MCP_TOKEN="$(node -e 'console.log(require("node:crypto").randomBytes(32).toString("hex"))')"
    export IR_MCP_PORT=8789
    export IR_MCP_SCOPE='{"consumerRef":"example-consumer","workspaceRef":null}'
    node --experimental-strip-types examples/mcp-catalog.ts &
    DEMO_PID=$!
    trap 'kill "$DEMO_PID" 2>/dev/null || true' EXIT

Wait for the ready message. Explicitly refresh the synthetic source:

    curl -fsS -X POST -H "Authorization: Bearer $IR_MCP_TOKEN" \
      http://127.0.0.1:8789/v1/discovery/sources/demo/refresh

Launch the stdio bridge with an MCP client that supports 2025-11-25. Configure
the command as an absolute Node executable, args ["--experimental-strip-types",
"/absolute/path/inference-registry/src/mcp-stdio.ts"], and the three environment
variables above via the client's local secret/config mechanism. Do not commit
the token. Client configuration formats differ; no particular host is qualified.

Call registry_search with {"required":["output.text"],"limits":{"minContextTokens":8192}}.
Expect a candidate, not an eligible offer. Reading through MCP must not refresh.
The example uses a synthetic catalog and in-memory SQLite; no model is called.

The subprocess integration test uses real stdio, HTTP and SQLite with the
same synthetic data. It does not use a third-party MCP SDK or client.
