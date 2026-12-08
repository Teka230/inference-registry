# Ollama passive HTTP discovery

The adapter accepts a loopback port (default 11434) and reads /api/tags. When an explicitly
selected model appears in that inventory, it reads /api/show for that model. It never uses
/api/generate, /api/chat, /api/embed, /api/pull or a remote URL. Redirects fail closed.
Responses are bounded to 2 MiB and the SDK supplies a deadline. Tags and show are metadata,
not evidence that a generation will succeed. Only the successful inventory call is marked
available. Missing or unrecognized capability flags remain unknown. When model_info contains
exactly one positive integer key of the form architecture.context_length, that number is
stored as passive contextTokens on the selected model. A second value, a non-integer, or a
nested key leaves the limit unknown. num_ctx, Modelfile text, parameters, templates, licenses
and local paths are not retained. num_ctx can disagree with the GGUF context length and is
not the recorded limit. Scope is caller supplied; version and configuration fingerprints are
not independently validated by this adapter.

References: https://docs.ollama.com/api/tags and https://docs.ollama.com/api/show.
Tests use a local HTTP fixture and injected fetch, not a running Ollama installation.
