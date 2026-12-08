# Read-only orchestrator tools (IR-5A)

The bridge exposes registry_taxonomy, registry_compare and registry_search.
It talks to the existing catalog HTTP server on 127.0.0.1 using its bearer
token. The host fixes the consumer/workspace/account/session scope; a tool call
cannot change it, refresh sources, start a model, or invoke a listed tool.
The default port is 8789; the host must bind the catalog service explicitly.
Requests and responses are bounded. Upstream diagnostics are not echoed.
A compare column or search result must carry the four binding fields. A missing
field is an invalid response, and a field outside the fixed scope is refused.
Other response fields remain claims from that local process. Use a private local
trust domain, not an untrusted multi-user host.
The bridge is not a qualification authority and never chooses a provider.
Protocol transport is added separately.
