import { createApp } from "./app";
import { createDatabase } from "./db/connection";
import { createSupabaseTokenVerifier, parseAdminEmails } from "./http/auth";

// Vercel Function entry: one Express app handles every /api/* request.
// The pool and verifier are created once per warm instance and reused.
const app = createApp(createDatabase(), {
  verifyToken: createSupabaseTokenVerifier(),
  adminEmails: parseAdminEmails(),
  cronSecret: process.env.CRON_SECRET,
});

export default app;
