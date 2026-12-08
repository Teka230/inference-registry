# Read-only consumer SDK (IR-7A)

`createRegistryConsumer` is a local client for one fixed consumer, workspace, account and session.
It reads the loopback registry and, when configured, the opt-in catalog. It does not refresh
discovery, call a model, select a provider, or accept a provider credential. The catalog bearer
is a host-injected local token, not an account secret.

Pass numeric ports only. Every request uses `127.0.0.1`. A caller-supplied `scope` is rejected;
the host binding is added by the client. Profiles, sources, comparison columns and search
results outside that binding are omitted or refused. Comparison columns, search results
and source entries must carry the four binding fields. A missing field is an invalid
response. An explicit null matches a null binding and is distinct from an omitted field.
A missing profile and an out-of-scope profile both return null.

Catalog search and comparison validate the request locally, then require the response
`schemaVersion`. Those HTTP shapes are documented in docs/catalog.openapi.json. Taxonomy bytes must match the copy shipped with this client. A passive
observation that carries authorization or a qualification other than `untested` is rejected.
Eligibility remains the registry matcher's advisory result. A candidate is not an offer.
The execution host must revalidate permissions and availability before it runs anything.

This client does not start either server, coordinate refresh across processes, or authenticate
evidence. The local catalog process is still a single trust domain. No installed engine is
contacted or qualified. Antigravity, Cursor and Vibe are not separate adapters.
