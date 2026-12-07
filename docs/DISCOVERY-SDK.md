# Passive discovery adapter SDK (IR-2A)

An adapter reports observations, not permissions, offers or qualification. No inference or
prompt submission is part of this interface. The host supplies the exact profile scope.
The output is a v1 profile with unknown authorization and untested qualification.
It is intentionally ineligible for execution matching until independently authorized
and qualified. Unmentioned capabilities remain unknown.

Implement DiscoveryAdapter from src/discovery.ts. Return capability observations and
resource inventories; use complete only for an exhaustively enumerated set, partial for
incomplete lists, and error/unauthorized/unsupported/unknown for other outcomes.
An empty complete inventory differs from failure. Adapter IDs and resource refs must be
bounded opaque identifiers. Do not return credentials, absolute paths, raw payloads,
commands or URLs. The simple identifier check is not a general secret detector.

The host owns the deadline and propagates an AbortSignal; adapters must cooperate with
cancellation and close their own resources. A deadline does not kill arbitrary third-party
code. Install only trusted adapters. Errors are normalized without raw diagnostic text.

The alpha profile fingerprint is still a caller assertion, not an attestation. This SDK
does not reconcile existing proofs or authorize writes to the registry; callers must not
replace a previously qualified profile blindly. Active qualification, authenticated
ingestion, persistence, and resource metadata are separate future contracts.

Tests use synthetic adapters and do not call any model.
