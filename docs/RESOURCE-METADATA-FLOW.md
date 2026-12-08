# Resource metadata flow (IR-4D)

The passive SDK now accepts optional typed descriptors and returns validated resources
alongside the v1 profile. A descriptor must refer to an enumerated resource. The same
validator is used before persistence. Discovery refresh carries descriptors into
SQLite, resolution, matrix and search. Models.dev v1 limit.context and limit.output
are imported only for the selected, listed model; positive safe integers only.
They are catalog claims, not tested context limits or authorization. Ollama records
one model_info architecture.context_length the same way and does not parse num_ctx.
Missing values are unknown. No quota or latency measurement is performed. No external catalog data
or private account information is bundled.
