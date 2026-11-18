// Better Auth's browser client, for signing in and out and knowing who is signed in. Its
// requests go to this site's /auth/* routes (routes/auth/$.ts), which relay them to the
// API Worker, where Better Auth runs. Use it in components only: on the server there is no
// session to read this way (server functions read the cookie: server/session.ts).
import { createAuthClient } from "better-auth/react";

/** Where the site serves Better Auth (AUTH_BASE in api/src/auth.ts). */
const AUTH_BASE = "/auth";

export const authClient = createAuthClient({ basePath: AUTH_BASE });

export type Provider = "google" | "github";
