import { createApp } from "./app";
import { createDatabase } from "./db/connection";
import { createSupabaseTokenVerifier, parseAdminEmails } from "./http/auth";

const port = Number(process.env.PORT ?? 4000);

createApp(createDatabase(), {
  verifyToken: createSupabaseTokenVerifier(),
  adminEmails: parseAdminEmails(),
  cronSecret: process.env.CRON_SECRET,
}).listen(port, "127.0.0.1", () => {
  console.log(`MTG Inventory API listening on http://localhost:${port}`);
});
