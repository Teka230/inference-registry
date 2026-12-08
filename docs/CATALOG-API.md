# Catalog comparison API (IR-4C)

The opt-in authenticated discovery server now exposes POST /v1/catalog/compare
and POST /v1/catalog/search. Both accept JSON (maximum 64 KiB), require the same
exact scope as the pure SDK, and read existing observations only. They do not
refresh or invoke engines. A configured source without observations is represented
as an unknown profile. The host may also supply separate trusted v1 profiles at
startup; IDs must not collide. No automatic qualification merge is performed.

Example request to compare:
{"scope":{"consumerRef":"example-consumer","workspaceRef":null},"capabilityIds":["output.text","tool.mcp"]}

Example request to search:
{"scope":{"consumerRef":"example-consumer","workspaceRef":null},"required":["output.text"],"limits":{"minContextTokens":8192}}

The same local bearer token is a single trust-domain credential, not tenant
authorization. Scopes filter results; they do not prove caller identity. Each
search result echoes the profile scope so a client can refuse a foreign binding.
Results are not execution authorization. Multiple configured adapter IDs in the same scope
can expose the same resolved view. The read-only bootstrap server remains unchanged.
The source entry point exports the new store, matrix, search and server factory.
The machine-readable contract for this listener is docs/catalog.openapi.json.
