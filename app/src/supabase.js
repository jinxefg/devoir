// Supabase REMOVED — interim local-only mode (2026-12-09, Allysa's call).
//
// The whole fleet is moving OFF Supabase (its free-tier auto-pause kept taking
// the apps down). Until the PocketBase host is up, Devoir runs purely local —
// no sign-in, no sync, no shared/paired Ledger. That's the path the app already
// took whenever the backend env vars were absent; this module just makes it
// unconditional so a deploy can't re-point at the dead host.
//
// syncConfigured is hard-false, so App.jsx never builds a sync engine, never
// renders the login screen, and never makes a Supabase call. Nothing here
// imports @supabase/supabase-js anymore.
//
// Reversing this is the PocketBase port (dv_* tables become PB collections):
// the shared-Ledger pairing is rebuilt there. The merge engine in sync.js is
// untouched. See projects/pocketbase-migration/.

export const syncConfigured = false;
export const supabase = null;

// Raw auth errors are hostile — translate the ones people hit. Kept (pure, no
// dependency) so the dormant auth UI still compiles; unused while local-only.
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

// "The tables aren't installed yet" — kept so the dormant Ledger UI compiles;
// unused while local-only.
export function isNotInstalled(error) {
  return !!error && /could not find|does not exist|schema cache|PGRST20[25]|42P01/i.test(
    `${error.code || ""} ${error.message || ""}`
  );
}
