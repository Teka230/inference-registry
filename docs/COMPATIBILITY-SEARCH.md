# Compatibility search (IR-4B)

A deterministic search, not a router. Required and preferred capability IDs must
be disjoint. Required resource references use exact kind/ref pairs. Numeric filters:
minContextTokens, minOutputTokens, maxLatencyMs and minRemainingRequests.

Search returns eligible, candidate, unknown or excluded for each in-scope profile.
Every result includes that profile's scope. The consumer refuses a result whose
consumer, workspace, account or session differs from its binding.
Known denial, failure, unavailability, unsupported capability or insufficient
known limit excludes; missing support/inventory/measurement is unknown. A candidate
has the requested support/claims but is not qualified to execute. The only eligible
result in this alpha is a capability-only request passing the original trusted
profile matcher. Resource presence and model limits are advisory, so a request
with either additional filter can never be execution-eligible.

Context/output limits use metadata for the exact selected model, never a different
model or a provider-wide maximum. Latency and remaining requests have no scoped
measurement contract yet; these criteria deliberately return unknown. Preferred
capabilities are explained but do not rank results. No paid calls, credentials,
authorization grants or silent fallback. The execution runtime must revalidate.
