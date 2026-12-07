# Ollama passive HTTP discovery

The adapter accepts a loopback port (default 11434) and reads /api/tags. When an explicitly
selected model appears in that inventory, it reads /api/show for that model. It never uses
/api/generate, /api/chat, /api/embed, /api/pull or a remote URL. Redirects fail closed.
Responses are bounded to 2 MiB and the SDK supplies a deadline. Tags and show are metadata,
not evidence that a generation will succeed. Only the successful inventory call is marked
available. Missing or unrecognized capability flags remain unknown. Scope is caller supplied;
version and configuration fingerprints are not independently validated by this adapter.

References: https://docs.ollama.com/api/tags and https://docs.ollama.com/api/show.
Tests use a local HTTP fixture and injected fetch, not a running Ollama installation.
