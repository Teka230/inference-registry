# Explorer gateway (IR-6A)

Local read-only server. It serves only three explicitly supplied static assets,
taxonomy and fixed-scope comparison/search. The existing MCP tool bridge keeps
the upstream token and scope in the server process. Browser requests cannot
supply an upstream URL, token or scope. POST requests require exact loopback
origin and a custom header. Cross-site requests and frames are rejected.
Bind to 127.0.0.1 only; this is a single local trust domain, not user authentication.
A local process can still read the configured catalog. The upstream server remains
trusted. No discovery refresh or inference is exposed. No remote deployment is
supported by this alpha.
