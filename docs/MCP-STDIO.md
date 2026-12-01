# MCP stdio bridge (IR-5B)

This intentionally small dependency-free transport targets the handshake-era
2025-11-25 protocol: initialize, notifications/initialized, ping, tools/list,
and tools/call. Unsupported methods receive JSON-RPC errors; stdout contains
only newline-delimited protocol messages. Frames are capped at 64 KiB.
Requests are handled sequentially with bounded HTTP calls. Mid-request
cancellation, Streamable HTTP, modern 2026-07-28 lifecycle, and third-party
client conformance are not implemented or claimed.

Run an existing authenticated catalog service on 127.0.0.1, then launch:

    IR_MCP_PORT=8789 IR_MCP_SCOPE='{"consumerRef":"example-consumer","workspaceRef":null}' \
      IR_MCP_TOKEN="<inject locally>" node --experimental-strip-types src/mcp-stdio.ts

Supply the token from the local host's secret mechanism. Never commit it, put
it in tool arguments or expose the bridge to an untrusted process. The host
defines a fixed scope for the bridge process; the underlying HTTP token still
has single-trust-domain access. This is not a tenant isolation mechanism.

References:
https://modelcontextprotocol.io/specification/2025-11-25/basic/lifecycle
https://modelcontextprotocol.io/specification/2025-11-25/basic/transports
