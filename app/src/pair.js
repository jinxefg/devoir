// The shared layer — pairing and the partner's side of the Ledger.
// Solo-first: everything here is optional, and every call degrades to a
// friendly "not installed yet" until the one-time schema paste happens.
// All writes go through security-definer RPCs (the tables have zero direct
// policies), so one-partner-per-person is enforced server-side.

import { supabase, isNotInstalled, friendlyAuthError } from "./supabase.js";

function wrap(error) {
  if (!error) return null;
  if (isNotInstalled(error)) return { notInstalled: true, message: "The shared layer isn't installed yet." };
  return { notInstalled: false, message: friendlyAuthError(error) };
}

// One-call snapshot: { paired, partner_name, since, invite_code }.
export async function pairStatus() {
  const { data, error } = await supabase.rpc("dv_status");
  return { data, error: wrap(error) };
}

// Mint (or re-fetch) my invite code. Server refuses if I'm already paired.
export async function createInvite(myName) {
  const { data, error } = await supabase.rpc("dv_invite", { my_name: myName || "" });
  return { code: data, error: wrap(error) };
}

// Redeem their code — pairs the two accounts. Returns the partner's name.
export async function joinWithCode(code, myName) {
  const { data, error } = await supabase.rpc("dv_join", {
    invite_code: (code || "").trim().toUpperCase(),
    my_name: myName || "",
  });
  return { partnerName: data, error: wrap(error) };
}

export async function unpair() {
  const { error } = await supabase.rpc("dv_unpair");
  return { error: wrap(error) };
}

// The partner's side of the Ledger: their shared devoirs plus the Kept
// entries that belong to those devoirs. Read-only, invitation-only —
// only what they chose to share ever crosses over.
export async function partnerLedger() {
  const { data, error } = await supabase.rpc("dv_ledger");
  return { data: data || { devoirs: [], kept: [] }, error: wrap(error) };
}
