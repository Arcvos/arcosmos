import { createFileRoute } from "@tanstack/react-router";
import { relayToAuth } from "#/server/auth-relay";

// The OAuth authorization server's metadata (RFC 8414), for apps connecting to someone's
// account, as MCP clients do at the API's /mcp. The issuer is this site's /auth, so its
// metadata is here by the RFC's rule (the issuer's path after /.well-known/...). The API
// writes it (api/src/oauth.ts); this route relays it as /auth/* is relayed.
export const Route = createFileRoute("/.well-known/oauth-authorization-server/auth")({
  server: { handlers: { GET: relayToAuth } },
});
