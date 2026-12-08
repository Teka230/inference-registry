# Explicit discovery refresh (IR-3D)

createDiscoveryApi is a separate, opt-in Node HTTP server factory. The caller supplies
a snapshot store, trusted adapter instances, fixed scopes and lifetimes, and a high
entropy bearer token (at least 32 bytes). Bind it to 127.0.0.1. This is a local
single-trust-domain alpha, not multi-tenant authentication.

- GET /v1/discovery/sources: configured sources and refresh status.
- GET /v1/discovery/sources/{id}: resolved passive view, or null before discovery.
- POST /v1/discovery/sources/{id}/refresh: explicitly run the configured metadata adapter.

No client-selected URLs, commands, credentials, scopes or request bodies. Reading does
not refresh. The service blocks overlapping refreshes in the same scope and limits
concurrent refreshes to four. Failed discovery writes an empty passive snapshot to
supersede old claims; cancellation on disconnect does not persist a result. Only
trusted cooperative adapters should be installed. An adapter may continue internally
after a deadline if it ignores cancellation.

The original read-only API is unchanged; the discovery server is not yet a standalone
CLI or a combined production service. Resolved profiles are not qualified offers.
The scoped read-only consumer in CONSUMER-SDK.md can read this server and does not refresh.
The opt-in HTTP contract is docs/catalog.openapi.json. It describes this server only.
Per-application authorization, adapter metadata enrichment and cross-process refresh
coordination remain future work.

Source IDs must be URL path-safe. A full scope and adapter ID may be bound only once.
