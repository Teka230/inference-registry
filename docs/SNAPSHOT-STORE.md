# SQLite snapshot store (IR-3B)

Uses Node's built-in node:sqlite (experimental in Node 22) without a new npm dependency.
Snapshots are append-only and deduplicated by content ID. The store verifies content
identity on reads. latest returns the most recent observation per adapter in a full
scope at the requested time, preserving ties. It deliberately retains expired latest
observations so that a resolver cannot silently revive an older snapshot.
The caller owns database location, file permissions, process lifecycle and retention.
Use a private directory for real metadata. No authenticated ingestion, encryption,
cross-machine synchronization or automatic retention is implemented. An integrity hash
is not a signature against a party able to change the database.
