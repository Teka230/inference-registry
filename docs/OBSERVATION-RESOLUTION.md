# Conservative observation resolution (IR-3C)

Resolve only identical full scope keys. Take the newest non-future snapshot per adapter,
retain ties, then exclude expired snapshots. Never fall back to older data after expiry.
Conflicting known capability claims become unknown; unknown is not a negative claim.
Inventory unions are partial unless all participating reports agree on a complete list.
Conflicting metadata fields are omitted and reported. The result includes participating
and stale/superseded snapshot IDs and preserves observation evidence.

This is an advisory view, not an offer or permission grant. Passive observations never
produce a qualified capability. Resource metadata is not merged into execution constraints.
A future authority-aware resolver must distinguish declared versus negotiated claims,
negative observations, model/provider scope inheritance and active qualification records.
