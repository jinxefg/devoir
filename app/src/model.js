// Devoir's heart, kept pure so the checks can hold it to account.
//
// A *devoir* is a small owed act — something you owe the person you love.
// You don't "complete" one, you HONOR it. Honoring writes a Kept entry
// (the quiet record of devotion). Falling short opens a Repair: name what
// you dropped, say how you'll make it good, then make it good.
//
// State shape (everything the sync engine carries):
//   devoirs: [{ id, text, cadence, createdAt, updatedAt, shared, retired }]
//   kept:    [{ id, devoirId, text, note, kind, at }]        kind: honor | repair
//   repairs: [{ id, what, makeGood, devoirId, createdAt, mendedAt, updatedAt }]
//   settings: { name, partnerWord }   — partnerWord: what you call them ("her", "him", "them", a name)

export const CADENCES = ["once", "daily", "weekly"];

export const uid = () =>
  Date.now().toString(36) + Math.random().toString(36).slice(2, 8);

// Local calendar day — devoirs live in the sender's day, not UTC's.
export function dayKey(d = new Date()) {
  const p = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

export function emptyState() {
  return { devoirs: [], kept: [], repairs: [], settings: { name: "", partnerWord: "" } };
}

// ── Devoirs ──────────────────────────────────────────────────────────────────

export function addDevoir(state, { text, cadence = "once", shared = false }, now = new Date()) {
  const t = (text || "").trim();
  if (!t) return state;
  const d = {
    id: uid(),
    text: t,
    cadence: CADENCES.includes(cadence) ? cadence : "once",
    createdAt: now.toISOString(),
    updatedAt: now.toISOString(),
    shared: !!shared,
    retired: false,
  };
  return { ...state, devoirs: [d, ...state.devoirs] };
}

export function editDevoir(state, id, patch, now = new Date()) {
  return {
    ...state,
    devoirs: state.devoirs.map((d) =>
      d.id === id ? { ...d, ...patch, updatedAt: now.toISOString() } : d
    ),
  };
}

export function removeDevoir(state, id) {
  // The devoir goes; its Kept entries stay — what was honored stays honored.
  return { ...state, devoirs: state.devoirs.filter((d) => d.id !== id) };
}

export function lastHonoredAt(state, devoirId) {
  let last = null;
  for (const k of state.kept) {
    if (k.devoirId === devoirId && (!last || k.at > last)) last = k.at;
  }
  return last;
}

// Is this devoir asking to be honored today?
//   once   → until honored (then it retires)
//   daily  → once per local day
//   weekly → once per rolling 7 days
export function isDueToday(state, devoir, now = new Date()) {
  if (devoir.retired) return false;
  const last = lastHonoredAt(state, devoir.id);
  if (devoir.cadence === "once") return true; // honoring retires it
  if (!last) return true;
  if (devoir.cadence === "daily") return dayKey(new Date(last)) !== dayKey(now);
  const week = 7 * 24 * 3600 * 1000;
  return now - new Date(last) >= week;
}

export function dueToday(state, now = new Date()) {
  return state.devoirs.filter((d) => isDueToday(state, d, now));
}

// How long a recurring devoir has gone unhonored. Never a punishment — the
// UI renders this as a soft "gone quiet" line, and only after a real gap.
export function quietDays(state, devoir, now = new Date()) {
  if (devoir.retired || devoir.cadence === "once") return 0;
  const last = lastHonoredAt(state, devoir.id) || devoir.createdAt;
  return Math.floor((now - new Date(last)) / (24 * 3600 * 1000));
}

// ── Honoring → Kept ──────────────────────────────────────────────────────────

export function honorDevoir(state, devoirId, note = "", now = new Date()) {
  const devoir = state.devoirs.find((d) => d.id === devoirId);
  if (!devoir) return state;
  const entry = {
    id: uid(),
    devoirId,
    text: devoir.text,
    note: (note || "").trim(),
    kind: "honor",
    at: now.toISOString(),
  };
  const devoirs =
    devoir.cadence === "once"
      ? state.devoirs.map((d) =>
          d.id === devoirId ? { ...d, retired: true, updatedAt: now.toISOString() } : d
        )
      : state.devoirs;
  return { ...state, devoirs, kept: [entry, ...state.kept] };
}

export function removeKept(state, id) {
  return { ...state, kept: state.kept.filter((k) => k.id !== id) };
}

export function honoredOn(state, key) {
  return state.kept.filter((k) => dayKey(new Date(k.at)) === key);
}

// ── Repair ───────────────────────────────────────────────────────────────────

export function startRepair(state, { what, makeGood, devoirId = null }, now = new Date()) {
  const w = (what || "").trim();
  const m = (makeGood || "").trim();
  if (!w || !m) return state;
  const r = {
    id: uid(),
    what: w,
    makeGood: m,
    devoirId,
    createdAt: now.toISOString(),
    mendedAt: null,
    updatedAt: now.toISOString(),
  };
  return { ...state, repairs: [r, ...state.repairs] };
}

// Making it right closes the repair AND writes a Kept entry — repairing is
// itself a way of honoring what you owe.
export function mendRepair(state, id, now = new Date()) {
  const rep = state.repairs.find((r) => r.id === id);
  if (!rep || rep.mendedAt) return state;
  const entry = {
    id: uid(),
    devoirId: rep.devoirId,
    text: rep.makeGood,
    note: `Made right: ${rep.what}`,
    kind: "repair",
    at: now.toISOString(),
  };
  return {
    ...state,
    repairs: state.repairs.map((r) =>
      r.id === id ? { ...r, mendedAt: now.toISOString(), updatedAt: now.toISOString() } : r
    ),
    kept: [entry, ...state.kept],
  };
}

export function removeRepair(state, id) {
  return { ...state, repairs: state.repairs.filter((r) => r.id !== id) };
}

export function openRepairs(state) {
  return state.repairs.filter((r) => !r.mendedAt);
}

// ── Ledger ───────────────────────────────────────────────────────────────────

export function setShared(state, devoirId, shared, now = new Date()) {
  return editDevoir(state, devoirId, { shared: !!shared }, now);
}

export function sharedDevoirs(state) {
  return state.devoirs.filter((d) => d.shared && !d.retired);
}
