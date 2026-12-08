# Inference Registry

**Know what your AI engines can do, before deciding how to use them.**

Inference Registry is an experimental, provider-neutral capability catalog for inference sources: model APIs, local models, coding agents, CLI harnesses and specialized engines. It is designed to be the discovery and compatibility layer upstream of any router or orchestrator.

## What it is (and is not)

- A versioned vocabulary of 89 capabilities across ten domains.
- A context-scoped profile schema separating support, availability, authorization and qualification.
- A deterministic compatibility matcher with explicit exclusion reasons.
- A local read-only JSON API and embeddable core.
- Opt-in fixture surfaces for passive discovery, SQLite snapshots, catalog comparison, MCP and a local Explorer.
- A scoped read-only consumer client. See [consumer SDK](docs/CONSUMER-SDK.md).

It is **not** an inference gateway, agent runner, prompt rewriting service, policy enforcement sandbox or orchestrator. It does not execute prompts. It does not assert that a discovered model or tool is safe or usable. Fixture discovery is not a qualification of an installed engine.

## Quick start

Requires Node.js 22.16+. This alpha uses Node's experimental TypeScript stripping and has no npm dependencies.

```sh
npm test
npm start
curl http://127.0.0.1:8788/v1/taxonomy
```

The default registry is empty. To inspect an intentionally unqualified example:

```sh
node -e 'console.log(JSON.stringify([require("./examples/unqualified.profile.json")]))' > /tmp/ir-demo.json
INFERENCE_REGISTRY_PROFILES=/tmp/ir-demo.json npm start
```

In another terminal:

```sh
curl -X POST http://127.0.0.1:8788/v1/match \
  -H 'Content-Type: application/json' \
  -d '{"required":["security.tool_free"],"scope":{"consumerRef":"example-consumer","workspaceRef":null}}'
```

The example is excluded. It is not a measurement of a real engine. The matcher never calls a model and never ranks or selects an engine on behalf of an orchestrator.

## API (alpha)

| Method | Path | Purpose |
| --- | --- | --- |
| GET | `/health` | Service health |
| GET | `/v1/taxonomy` | Capability definitions |
| GET | `/v1/schema/profile` | Profile JSON Schema |
| GET | `/v1/profiles` | Loaded profiles |
| GET | `/v1/profiles/{id}` | A specific profile |
| POST | `/v1/match` | Required and preferred capability matching |

See [architecture](docs/ARCHITECTURE.md), [roadmap](docs/ROADMAP.md), [consumer SDK](docs/CONSUMER-SDK.md), [read-only API contract](docs/openapi.json), [catalog contract](docs/catalog.openapi.json) and [contribution guide](CONTRIBUTING.md).

## Security and maturity

Version **0.1.0-alpha.0**. Local development only. IR-2 through IR-6 are fixture implementations: passive discovery, SQLite snapshots, catalog comparison, an MCP stdio bridge and a local Explorer. None of them qualifies an installed engine. `npm start` remains the unauthenticated read-only registry. The discovery server is a separate opt-in listener with a local bearer token. There is no multi-tenant access control and no active qualification. The loader trusts the supplied local profile file and proof references; it does not authenticate external evidence. Scope matching is not a security boundary. Do not expose any HTTP service outside a single trusted local environment or load sensitive data. The read-only API accepts only an IPv4 loopback peer, rejects a non-loopback Host, an Origin, or cross-site fetch metadata, and binds loopback by default. See [SECURITY.md](SECURITY.md).

License: Apache-2.0. No third-party engine implementation is bundled.
