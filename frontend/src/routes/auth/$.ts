import { createFileRoute } from "@tanstack/react-router";
import { relayToAuth } from "#/server/auth-relay";

// Sign-in. Better Auth runs in the API Worker (api/src/auth.ts), and this site relays its
// /auth/* requests there unchanged (server/auth-relay.ts): the provider's callback
// (/auth/callback/<provider>) comes back here, and so do an app's OAuth requests when it
// connects to someone's account (the API's /mcp, api/src/oauth.ts).
export const Route = createFileRoute("/auth/$")({
  server: { handlers: { GET: relayToAuth, POST: relayToAuth } },
});
