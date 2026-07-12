// Supabase client — auth, sync, and the shared Ledger live behind these two
// env vars. When they're absent the app runs local-only: no login screen, no
// sync, zero code changes to turn it on later (the family pattern).
import { createClient } from "@supabase/supabase-js";

const url = import.meta.env.VITE_SUPABASE_URL;
const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY;

export const syncConfigured = Boolean(url && key);

export const supabase = syncConfigured
  ? createClient(url, key, {
      auth: {
        // Implicit flow — the one that survives phone-mail-app link opens
        // (the Marginalia lesson). detectSessionInUrl picks up the tokens.
        detectSessionInUrl: true,
        persistSession: true,
        autoRefreshToken: true,
      },
    })
  : null;

// Raw Supabase auth errors are hostile — translate the ones people hit.
export function friendlyAuthError(error) {
  const msg = (error && error.message) || "Something went wrong.";
  if (/rate limit/i.test(msg))
    return "Email limit reached for now — wait a bit, or sign in with your password instead.";
  if (/invalid login credentials/i.test(msg))
    return "Email or password didn't match.";
  if (/at least 6/i.test(msg) || /password should be/i.test(msg))
    return "Password needs at least 6 characters.";
  if (/network|fetch/i.test(msg))
    return "Couldn't reach the server — check your connection and try again.";
  return msg;
}

// "The tables aren't installed yet" — every dv_* call can hit this until the
// one-time SQL paste happens; callers show the copy-the-SQL hint instead.
export function isNotInstalled(error) {
  return !!error && /could not find|does not exist|schema cache|PGRST20[25]|42P01/i.test(
    `${error.code || ""} ${error.message || ""}`
  );
}
