# Capability matrix (IR-4A)

compareCatalog provides a versioned, deterministic read view of the 89 capability IDs.
Columns represent concrete scoped profiles, not model brands. Callers may select IDs
and rows; an exact consumer/workspace/account/session scope is mandatory. The same
core matching predicate determines eligibility for trusted profiles.

Discovery and trusted profiles are separate entries, never implicitly joined.
A protocol observation is discovered, a catalog or documentation claim is declared,
and a trusted profile is qualified only if the existing match rules pass. Support,
availability, authorization, qualification, evidence kinds and exclusion reasons are
returned separately. Missing capability means unknown. A label is a display aid,
not a new authorization decision. Expired passive observations must already have been
removed by resolveSnapshots at the same as-of time. No inference or ranking occurs.

Trusted profiles are still a local trusted-input alpha, not authenticated attestations.
The caller owns provenance and input sanitization. No cross-scope joins, numeric
qualification, or provider selection are added by this slice.
