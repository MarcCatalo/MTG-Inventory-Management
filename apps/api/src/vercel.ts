import { createApp } from "./app";
import { createDatabase } from "./db/connection";

// Vercel Function entry: one Express app handles every /api/* request.
// The pool is created once per warm instance and reused across requests.
const app = createApp(createDatabase());

export default app;
