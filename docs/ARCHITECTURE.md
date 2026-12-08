# Architecture — alpha 0.1

## Boundary

The registry describes concrete inference access paths. One profile represents an engine, connector, model (if known), version, execution profile, account reference, consumer, workspace and optional session. The same model can appear in many profiles. Registry clients own decisions and execution; discovery and matching are separate from active qualification. An engine runtime must revalidate effective permissions and availability before executing anything.

This repository is Inference Registry: discovery, descriptions, capabilities, provenance and consultation. Inference Connect is the separate surface for real integrations, protocols, sessions and execution. Inference UI is the separate surface for presenting and using those descriptions. The local Explorer is a fixture viewer inside this repository, not that UI product.

## Data model

- Capability definition: stable identifier, scope, priority, qualification criterion. P0 means early consumer importance, not mandatory engine support.
- Observation: dated source fact at a specific scope. Passive snapshots can be appended in the local SQLite store; that store is not an authenticated history.
- Effective profile: resolved state, constraints and evidence references. Alpha loads an already-resolved profile rather than reconciling multiple observations.
- Resource inventory: models, agents, tools, skills, MCP servers, plugins, apps, commands and profiles. An empty complete inventory is different from an unknown, partial, erroneous or unauthorized inventory. Passive resource descriptors are claims about listed refs, not proof that a resource can be selected or invoked.

The five dimensions are model, provider/access, harness, transport and profile/context. Capabilities are independent of actual resource names. An agent being listed does not establish that it can be selected or invoked. Native support differs from adapter emulation; an emulation must not silently widen permissions or change semantics.

## Matching semantics

A required capability must have native support (or emulated support if expressly permitted), available status, allowed authorization, passed qualification and a non-expired, non-future same-fingerprint proof of kind contract_test, live_probe or observation. Evidence without explicit expiration is not sufficient for an eligible result in this alpha. This is intentionally conservative. Missing capability means unknown. Preferred capabilities are reported separately and never used to rank results. Only profiles within the exact requested consumer and workspace scope are considered; unspecified account and session references default to null. The matcher does not resolve constraints such as minimum context size, schema keyword support or latency yet. It is a Boolean capability compatibility filter, not an execution authorization.

The published profile schema and the closed validator agree on closed fields, enums, non-blank strings, the lexical timestamp shape, and the requirement that a passed qualification names native or emulated support. The validator also rejects calendar-invalid instants, evidence that does not expire after it was observed, and qualification proofs or complete inventories whose fingerprint differs from the profile scope. Those three checks are not expressed in the schema. Taxonomy identifiers are aligned. This is not a general JSON Schema proof, and the schema does not authorize execution. Fingerprints are opaque assertions, not cryptographic attestations. Ingestion is trusted and offline. Future versions must bind evidence to a canonical configuration fingerprint, distinguish evidence verdicts, expire availability separately, detect conflicting observations and authenticate the qualification authority.

## API and implementation

A pure local registry core supplies profile reads and matching. The default HTTP service is a thin read-only wrapper over that core. It accepts a peer of 127.0.0.1, requires a loopback Host, and refuses Origin or cross-site fetch metadata. No profile writes, tool calls, remote URLs, model calls, prompt execution, credential handling or process spawning are included. The local input file must contain only sanitized metadata. Passive adapters report observations and explicit discovery errors. They do not authorize or qualify. Active probes stay separate and opt-in. The read-only consumer binds one scope and does not refresh discovery.

## External references (design only)

- [Models.dev](https://github.com/anomalyco/models.dev): model metadata
- [LiteLLM](https://github.com/BerriAI/litellm): provider parameters and model capabilities
- [Vercel AI SDK](https://github.com/vercel/ai): inference abstractions
- [ACP](https://github.com/agentclientprotocol/agent-client-protocol): agent protocol negotiation
- [MCP](https://github.com/modelcontextprotocol/modelcontextprotocol): tool discovery and schemas
- [A2A](https://a2a-protocol.org/latest/specification/): agent cards
- [OASF](https://github.com/agntcy/oasf): agent metadata and taxonomies
- [Claw Orchestrator](https://github.com/Enderfga/claw-orchestrator): runtime controllability, native versus fallback support

These are architectural references, not dependencies. No claim is made that any external project is integrated or qualified.
