# Passive resource snapshots (IR-3A)

A discovery-snapshot/v1 wraps a passive v1 profile, adapter ID, explicit expiry,
and optional typed resource descriptors. Descriptors are scoped to inventory
references and cannot add resources. Absent metadata means unknown. Metadata
is a claim by that adapter, not proof of actual selectability or invocation.
No raw tool schemas, paths, credentials, or arbitrary metadata are retained.
Opaque identifiers are not a general secret detector.

makeSnapshot validates provenance and computes a canonical content SHA-256 and
a separate hash of the full scope. Neither hash is an attestation; the caller
must bind the real connection and fingerprint. The lifetime is an observation
freshness window, not a qualification lifetime. Passive snapshots never confer
authorization or active qualification. Models.dev copies limit.context and
limit.output for the selected listed model. Ollama copies a single model_info
architecture.context_length the same way and drops Modelfile text. Codex, ACP
and MCP still omit per-resource numeric metadata. Listing a resource does not
mark it selectable or invocable.
