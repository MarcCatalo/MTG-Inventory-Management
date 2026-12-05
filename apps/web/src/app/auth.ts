import { createClient, type Session } from "@supabase/supabase-js";
import { useEffect, useState } from "react";

// Public project settings. The publishable key is designed to ship in the
// browser; data access is enforced by the API (and RLS), not by this key.
const SUPABASE_URL =
  import.meta.env.VITE_SUPABASE_URL ?? "https://lfznbseqxevhaadjmdzy.supabase.co";
const SUPABASE_PUBLISHABLE_KEY =
  import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY ??
  "sb_publishable_6psLUR7hWYtsZ9oQbq_CTQ_bO2MNtgs";

export const supabase = createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY);

export type AdminSession =
  | { status: "loading" }
  | { status: "signedOut" }
  | { status: "signedIn"; email: string };

function toAdminSession(session: Session | null): AdminSession {
  return session?.user.email
    ? { status: "signedIn", email: session.user.email }
    : { status: "signedOut" };
}

/** Tracks the Supabase Auth session, including refreshes and sign-outs in other tabs. */
export function useAdminSession(): AdminSession {
  const [session, setSession] = useState<AdminSession>({ status: "loading" });

  useEffect(() => {
    void supabase.auth.getSession().then(({ data }) => setSession(toAdminSession(data.session)));
    const { data } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      setSession(toAdminSession(nextSession));
    });
    return () => data.subscription.unsubscribe();
  }, []);

  return session;
}

export async function getAccessToken(): Promise<string | null> {
  const { data } = await supabase.auth.getSession();
  return data.session?.access_token ?? null;
}

export async function signIn(email: string, password: string): Promise<string | null> {
  const { error } = await supabase.auth.signInWithPassword({ email, password });
  return error ? error.message : null;
}

export async function signOut(): Promise<void> {
  await supabase.auth.signOut();
}
