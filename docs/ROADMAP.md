# Roadmap

| Phase | Deliverable | State |
| --- | --- | --- |
| IR-0 | Taxonomy and versioned profile schema | Alpha candidate |
| IR-1 | Read-only registry core and deterministic matching | Initial implementation |
| IR-2 | Observation and resource descriptors, adapter SDK, evidence resolution, SQLite persistence | Fixture implementation |
| IR-3 | Passive discovery: Ollama, Codex App Server, ACP, MCP tools, model API catalogs | Fixture implementation |
| IR-4 | Effective profile resolution, typed constraints, freshness, scoped qualification and authorization | Fixture implementation |
| IR-5 | API contract stabilization, comparison, MCP and consumer SDK | Fixture implementation; consumer client is IR-7A |
| IR-6 | Explorer UI and adapter conformance test suite | Fixture implementation; browser DOM not qualified |
| IR-7 | Real-world integrations and security hardening | IR-7A through IR-7H; live integration not started |

IR-2 through IR-6 on main are local fixture implementations. They do not prove an installed
engine version. Antigravity, Cursor and Vibe are not separate adapters; an ACP fixture is not
a qualification of those products. IR-7A is a scoped read-only consumer. IR-7B publishes the opt-in catalog HTTP contract.
IR-7C aligns the published profile schema with the closed validator where JSON Schema can
express the rule. Calendar validity, expiry order and same-scope fingerprints stay in the
validator. IR-7D stores refresh claims in the shared snapshot file so local processes
share the overlap refusal and the cap of four. IR-7E requires the read-only listener's
peer to be IPv4 loopback and refuses cross-site fetch metadata. IR-7F records one
Ollama model_info context_length as a passive descriptor and ignores num_ctx.
IR-7G puts the profile scope on every search result and the consumer refuses one
outside its binding. IR-7H makes the MCP bridge refuse a compare column or search
result outside its fixed scope, and treats a missing binding field as invalid
rather than as null. Live integration remains unstarted.

## After this alpha

Inference Registry keeps discovery, descriptions, capabilities, provenance and
consultation. Further Registry changes wait for a behavior observed on a real
engine and recorded without fabricating a capability.

Inference Connect owns real integrations, protocols, sessions and execution.
Inference UI owns how those descriptions are shown and used. The Explorer in
this repository is a local fixture viewer. Its browser DOM is not a qualified
Registry capability.

Release gates: conformance tests for every adapter, no fabricated capability claims, evidence provenance, documented security boundary, independent consumer integration. No inference quota consumption without explicit opt-in. No orchestration runtime in the registry.
