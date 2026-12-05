import { createClient } from "@supabase/supabase-js";
import type { RequestHandler } from "express";

/** Verifies a bearer token and returns the signed-in user's email, or null if invalid. */
export type TokenVerifier = (token: string) => Promise<{ email: string } | null>;

// Public project settings (same values the browser uses); env vars override.
const DEFAULT_SUPABASE_URL = "https://lfznbseqxevhaadjmdzy.supabase.co";
const DEFAULT_SUPABASE_PUBLISHABLE_KEY = "sb_publishable_6psLUR7hWYtsZ9oQbq_CTQ_bO2MNtgs";

/**
 * Verifies Supabase Auth access tokens. getClaims() checks the JWT signature
 * locally via the project's JWKS when asymmetric keys are in use, and falls
 * back to asking Supabase Auth otherwise.
 */
export function createSupabaseTokenVerifier(
  supabaseUrl = process.env.SUPABASE_URL ?? DEFAULT_SUPABASE_URL,
  supabaseKey = process.env.SUPABASE_PUBLISHABLE_KEY ?? DEFAULT_SUPABASE_PUBLISHABLE_KEY,
): TokenVerifier {
  const supabase = createClient(supabaseUrl, supabaseKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  return async (token) => {
    const { data, error } = await supabase.auth.getClaims(token);
    const email = data?.claims?.email;
    if (error || typeof email !== "string") {
      return null;
    }
    return { email };
  };
}

/** Parses ADMIN_EMAILS ("a@x.com, b@y.com") into a lowercase set. */
export function parseAdminEmails(value = process.env.ADMIN_EMAILS): Set<string> {
  return new Set(
    (value ?? "")
      .split(",")
      .map((email) => email.trim().toLowerCase())
      .filter(Boolean),
  );
}

/**
 * Requires a valid Supabase session whose email is on the admin allowlist.
 * An empty allowlist denies everyone, so a missing env var fails closed.
 */
export function requireAdmin(
  verifyToken: TokenVerifier,
  adminEmails: Set<string>,
): RequestHandler {
  return (request, response, next) => {
    const header = request.headers.authorization ?? "";
    const token = header.startsWith("Bearer ") ? header.slice("Bearer ".length) : "";

    if (!token) {
      response.status(401).json({ error: "Sign in required" });
      return;
    }

    verifyToken(token)
      .then((user) => {
        if (!user) {
          response.status(401).json({ error: "Session expired or invalid" });
          return;
        }
        if (!adminEmails.has(user.email.toLowerCase())) {
          response.status(403).json({ error: "This account is not an admin" });
          return;
        }
        response.locals.adminEmail = user.email;
        next();
      })
      .catch(next);
  };
}
