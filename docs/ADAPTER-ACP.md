# ACP v1 observation adapter

Imports initialize responses and optionally the configOptions of an existing session.
No processes are launched; it does not initialize, authenticate, create a session,
change its config, or prompt an agent. The host binds the snapshots to the stated scope.
Supports any ACP v1 engine exposing this shape, not a qualification of Cursor, AGY or Vibe.
Agent identity is a partial inventory. Subagent exposure is learned from runtime events,
not from an agent capability at initialization. MCP transport flags are not proof that
tools are configured. Session modes do not prove permission enforcement. Unknown fields,
missing options, and future protocol majors are not guessed.

References:
https://agentclientprotocol.com/protocol/v1/initialization
https://agentclientprotocol.com/protocol/v1/session-config-options
https://agentclientprotocol.com/protocol/v1/subagents
