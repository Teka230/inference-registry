# Contributing discovery adapters

Import the source SDK from src/index.ts when working inside this repository.
This is not a published npm SDK yet (Node type stripping in installed dependencies
is not a distribution strategy). Keep discovery independent of inference runtimes.

1. Implement DiscoveryAdapter and expose an adapter factory.
2. Use caller-owned connections or an explicitly configured read-only metadata transport.
3. Return only normalized passive observations and opaque resource references.
4. Distinguish missing, partial, erroneous and confirmed-empty inventories.
5. Add protocol-specific fixture tests and register the shared conformance tests
   from tests/support/adapter-conformance.ts.
6. Document supported protocol versions, access restrictions, unsupported operations,
   and the difference between fixture evidence and live runtime qualification.

The shared suite checks profile validation, exact scope, passive provenance,
absence of authorization/qualification, ineligible matching and pre-aborted runs.
It is a minimum contract, not a substitute for provider-specific negative tests
or verification against an installed engine. No fixture should contain private
configuration, credentials or actual account metadata.
Run npm test with Node >=22.16.0. No inference calls are required.
