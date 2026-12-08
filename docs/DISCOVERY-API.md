# Explicit discovery refresh (IR-3D)

createDiscoveryApi is a separate, opt-in Node HTTP server factory. The caller supplies
a snapshot store, trusted adapter instances, fixed scopes and lifetimes, and a high
entropy bearer token (at least 32 bytes). Bind it to 127.0.0.1. The peer must be
127.0.0.1, and a cross-site fetch metadata header is refused before the bearer is
checked. This is a local single-trust-domain alpha, not multi-tenant authentication.

- GET /v1/discovery/sources: configured sources and refresh status.
- GET /v1/discovery/sources/{id}: resolved passive view, or null before discovery.
- POST /v1/discovery/sources/{id}/refresh: explicitly run the configured metadata adapter.

No client-selected URLs, commands, credentials, scopes or request bodies. Reading does
not refresh. Overlap and the cap of four are refresh claims in the shared snapshot
store, so processes that open the same database file share them. A claim lasts 15
seconds and is released when the refresh handler finishes. `refreshing` is true while
a live claim exists. A process that exits without releasing blocks that scope until
the claim expires. Failed discovery writes an empty passive snapshot to supersede old
claims; cancellation on disconnect does not persist a result. Only trusted cooperative
adapters should be installed. An adapter may continue internally after a deadline if
it ignores cancellation.

The original read-only API is unchanged; the discovery server is not yet a standalone
CLI or a combined production service. Resolved profiles are not qualified offers.
The scoped read-only consumer in CONSUMER-SDK.md can read this server and does not refresh.
The opt-in HTTP contract is docs/catalog.openapi.json. It describes this server only.
Per-application authorization remains future work. Codex, ACP, and MCP still do not emit per-resource numeric metadata.

Source IDs must be URL path-safe. A full scope and adapter ID may be bound only once.
