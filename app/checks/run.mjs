// Devoir behavioral checks — the pure heart first (model, prompts, the sync
// engine against a fake Supabase), then the real built bundle booted in jsdom
// with the network stubbed. Run from app/:  node checks/run.mjs
// (jsdom is symlinked into node_modules from the Read Later tree.)

import { readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { JSDOM } from "jsdom";

const APP = join(dirname(fileURLToPath(import.meta.url)), "..");
let passed = 0, failed = 0;
const ok = (name, cond) => {
  if (cond) { passed++; console.log(`  ✓ ${name}`); }
  else { failed++; console.log(`  ✗ ${name}`); }
};

// ── 1. model.js — the pure heart ─────────────────────────────────────────────
console.log("model.js");
const M = await import(join(APP, "src/model.js"));
{
  const t0 = new Date("2026-07-12T09:00:00Z");
  let s = M.emptyState();
  ok("empty state has the four collections", Array.isArray(s.devoirs) && Array.isArray(s.kept) && Array.isArray(s.repairs) && !!s.settings);

  s = M.addDevoir(s, { text: "  no phone at dinner  ", cadence: "daily" }, t0);
  ok("addDevoir trims + keeps cadence", s.devoirs.length === 1 && s.devoirs[0].text === "no phone at dinner" && s.devoirs[0].cadence === "daily");
  ok("blank devoir is a no-op", M.addDevoir(s, { text: "   " }, t0).devoirs.length === 1);
  ok("bad cadence falls back to once", M.addDevoir(M.emptyState(), { text: "x", cadence: "hourly" }, t0).devoirs[0].cadence === "once");

  const daily = s.devoirs[0];
  ok("daily devoir is due before any honoring", M.isDueToday(s, daily, t0) === true);

  // Honor it → a Kept entry, cadence stays (daily recurs).
  s = M.honorDevoir(s, daily.id, "she smiled", t0);
  ok("honor writes a Kept entry", s.kept.length === 1 && s.kept[0].kind === "honor" && s.kept[0].note === "she smiled");
  ok("daily devoir survives honoring", s.devoirs[0].retired === false);
  ok("daily not due again same day", M.isDueToday(s, s.devoirs[0], new Date("2026-07-12T22:00:00Z")) === false);
  ok("daily due again next day", M.isDueToday(s, s.devoirs[0], new Date("2026-07-13T08:00:00Z")) === true);

  // once-cadence retires on honor.
  let o = M.addDevoir(M.emptyState(), { text: "call mom back", cadence: "once" }, t0);
  o = M.honorDevoir(o, o.devoirs[0].id, "", t0);
  ok("once devoir retires when honored", o.devoirs[0].retired === true);
  ok("retired devoir is never due", M.isDueToday(o, o.devoirs[0], t0) === false);

  // weekly cadence
  let w = M.addDevoir(M.emptyState(), { text: "plan a date", cadence: "weekly" }, t0);
  w = M.honorDevoir(w, w.devoirs[0].id, "", t0);
  ok("weekly not due 3 days later", M.isDueToday(w, w.devoirs[0], new Date("2026-07-15T09:00:00Z")) === false);
  ok("weekly due 8 days later", M.isDueToday(w, w.devoirs[0], new Date("2026-07-20T09:00:00Z")) === true);

  // quietDays — soft, never for once/retired.
  ok("quietDays counts the gap for recurring", M.quietDays(s, s.devoirs[0], new Date("2026-07-16T09:00:00Z")) === 4);
  ok("quietDays is 0 for a once devoir", M.quietDays(o, o.devoirs[0], new Date("2026-08-01T09:00:00Z")) === 0);

  // removeDevoir keeps its Kept history — what was honored stays honored.
  const before = s.kept.length;
  s = M.removeDevoir(s, s.devoirs[0].id);
  ok("removeDevoir drops the devoir but keeps Kept", s.devoirs.length === 0 && s.kept.length === before);

  // Ledger sharing.
  let l = M.addDevoir(M.emptyState(), { text: "share me", cadence: "once", shared: false }, t0);
  l = M.setShared(l, l.devoirs[0].id, true, t0);
  ok("setShared flips the flag", M.sharedDevoirs(l).length === 1);
  l = M.honorDevoir(l, l.devoirs[0].id, "", t0); // once → retires
  ok("retired devoirs drop off the shared set", M.sharedDevoirs(l).length === 0);
}

// ── 2. Repair → Kept ─────────────────────────────────────────────────────────
console.log("repair");
{
  const t0 = new Date("2026-07-12T12:00:00Z");
  let s = M.emptyState();
  ok("repair needs both fields", M.startRepair(s, { what: "forgot", makeGood: "" }, t0).repairs.length === 0);
  s = M.startRepair(s, { what: "forgot to call", makeGood: "call tonight, no excuses" }, t0);
  ok("startRepair opens a repair", M.openRepairs(s).length === 1 && s.repairs[0].mendedAt === null);
  const rid = s.repairs[0].id;
  s = M.mendRepair(s, rid, t0);
  ok("mend closes the repair", M.openRepairs(s).length === 0 && s.repairs[0].mendedAt !== null);
  ok("mend also writes a Kept entry (repairing is honoring)", s.kept.length === 1 && s.kept[0].kind === "repair" && /Made right/.test(s.kept[0].note));
  ok("double-mend is a no-op", M.mendRepair(s, rid, t0).kept.length === 1);
}

// ── 3. prompts.js — deterministic daily ask ──────────────────────────────────
console.log("prompts.js");
const PR = await import(join(APP, "src/prompts.js"));
{
  ok("prompt is stable for a given day", PR.promptForDay("2026-07-12") === PR.promptForDay("2026-07-12"));
  ok("prompt is in the pool", PR.PROMPTS.includes(PR.promptForDay("2026-07-12")));
  const spread = new Set(Array.from({ length: 30 }, (_, i) => PR.promptForDay(`2026-08-${String(i + 1).padStart(2, "0")}`)));
  ok("prompts spread across the month (not one repeated)", spread.size >= 8);
}

// ── 4. sync.js — cross-device roundtrip against a fake Supabase ───────────────
console.log("sync.js");
const { createSyncEngine } = await import(join(APP, "src/sync.js"));
{
  // Fake server: one shared table keyed by (user_id, collection, id), server
  // stamps a monotonic updated_at on every upsert (the real trigger's job).
  function fakeServer() {
    const rows = new Map(); // key -> {user_id, collection, id, data, deleted, updated_at}
    let clock = 0;
    const key = (u, c, i) => `${u}|${c}|${i}`;
    return {
      from() {
        const q = { _filters: [], _gt: null };
        const builder = {
          select() { return builder; },
          eq(col, val) { q._filters.push([col, val]); return builder; },
          gt(col, val) { q._gt = [col, val]; return builder; },
          order() { return builder; },
          range() { return builder; },
          then(resolve) {
            let out = [...rows.values()];
            for (const [col, val] of q._filters) out = out.filter((r) => r[col] === val);
            if (q._gt) out = out.filter((r) => r[q._gt[0]] > q._gt[1]);
            out.sort((a, b) => a.updated_at - b.updated_at || String(a.id).localeCompare(String(b.id)));
            resolve({ data: out.map((r) => ({ ...r })), error: null });
          },
          upsert(incoming) {
            for (const r of incoming) {
              clock += 1;
              rows.set(key(r.user_id, r.collection, r.id), { ...r, updated_at: clock });
            }
            return Promise.resolve({ error: null });
          },
        };
        return builder;
      },
    };
  }

  const server = fakeServer();
  const memStore = () => { const m = new Map(); return { load: async (k) => m.get(k) ?? null, save: async (k, v) => { m.set(k, JSON.parse(JSON.stringify(v))); } }; };
  const USER = "user-1";

  // Device A: add two devoirs + honor one, then fullSync (uploads everything).
  const t0 = new Date("2026-07-12T09:00:00Z");
  let a = M.addDevoir(M.emptyState(), { text: "listen fully", cadence: "daily" }, t0);
  a = M.addDevoir(a, { text: "call mom", cadence: "once" }, t0);
  const engA = createSyncEngine(server, USER, memStore());
  const resA = await engA.fullSync(a);
  ok("device A pushes its local rows + settings", resA.pushed === 3); // 2 devoirs + the settings meta doc

  // Device B: fresh, empty — first fullSync is the auto-import (pulls A's data).
  const engB = createSyncEngine(server, USER, memStore());
  const resB = await engB.fullSync(M.emptyState());
  ok("device B pulls A's devoirs (auto-import)", resB.changed && resB.state.devoirs.length === 2);
  ok("device B pull is ordered newest-first", resB.state.devoirs[0].text === "call mom");

  // Device A honors the daily one → new Kept row → B pulls it.
  a = M.honorDevoir(a, a.devoirs.find((d) => d.text === "listen fully").id, "good day", t0);
  await engA.pushChanges(a);
  const resB2 = await engB.fullSync(resB.state);
  ok("device B pulls the new Kept entry", resB2.state.kept.length === 1 && resB2.state.kept[0].note === "good day");

  // Device A deletes a devoir → tombstone propagates.
  a = M.removeDevoir(a, a.devoirs.find((d) => d.text === "call mom").id);
  await engA.pushChanges(a);
  const resB3 = await engB.fullSync(resB2.state);
  ok("device B honors the tombstoned delete", !resB3.state.devoirs.some((d) => d.text === "call mom"));

  // Local-dirty-wins: B edits a devoir it also received; pull must not clobber it.
  let bState = resB3.state;
  const target = bState.devoirs[0];
  bState = M.editDevoir(bState, target.id, { text: "listen fully, phone away" }, t0);
  const resB4 = await engB.fullSync(bState); // pull happens before push
  ok("local edit survives the pull (dirty wins)", resB4.state.devoirs.find((d) => d.id === target.id).text === "listen fully, phone away");
  // And A sees B's edit after B's push.
  const resA2 = await engA.fullSync(a);
  ok("A converges on B's edit", resA2.state.devoirs.find((d) => d.id === target.id)?.text === "listen fully, phone away");
}

// ── 5. The real bundle, booted in jsdom (no server) ──────────────────────────
console.log("bundle (jsdom)");
const distDir = join(APP, "dist", "assets");
const bundleFile = readdirSync(distDir).find((f) => f.endsWith(".js"));
const bundle = readFileSync(join(distDir, bundleFile), "utf8");
ok("no Supabase keys baked in", !/[a-z0-9]{15,}\.supabase\.co/.test(bundle) && !/eyJ[A-Za-z0-9_-]{20,}/.test(bundle));
ok("schema SQL is bundled for the copy-paste hint", bundle.includes("dv_sync") && bundle.includes("create table"));

async function boot({ preload = null } = {}) {
  const dom = new JSDOM(`<!doctype html><html><body><div id="root"></div></body></html>`, {
    url: "https://jinxefg.github.io/devoir/",
    runScripts: "outside-only", pretendToBeVisual: true,
  });
  const { window } = dom;
  window.indexedDB = undefined; // force the localStorage fallback path
  window.fetch = async () => ({ ok: false, status: 599, json: async () => ({}) });
  window.navigator.clipboard || Object.defineProperty(window.navigator, "clipboard", { value: { writeText: async () => {} } });
  if (preload) for (const [k, v] of Object.entries(preload)) window.localStorage.setItem(k, v);
  window.eval(bundle);
  await new Promise((r) => setTimeout(r, 120));
  return { dom, window, doc: window.document };
}

{
  const { doc } = await boot();
  ok("boots to Today with the wordmark", doc.body.textContent.includes("devoir"));
  ok("no auth screen without Supabase keys", !doc.body.textContent.toLowerCase().includes("login link"));
  ok("shows the daily ask", doc.body.textContent.includes("Today's ask"));
  ok("all five tabs render", ["Today", "Devoirs", "Kept", "Repair", "Ledger"].every((t) => doc.body.textContent.includes(t)));
  ok("empty Today invites a first devoir", doc.body.textContent.includes("first devoir"));
}

{
  // Seed one honored + one open devoir via the app's own storage key.
  const state = {
    devoirs: [
      { id: "d1", text: "no phone at dinner", cadence: "daily", createdAt: "2026-07-12T00:00:00Z", updatedAt: "2026-07-12T00:00:00Z", shared: true, retired: false },
    ],
    kept: [
      { id: "k1", devoirId: "d1", text: "no phone at dinner", note: "we talked for an hour", kind: "honor", at: "2026-07-11T20:00:00Z" },
    ],
    repairs: [
      { id: "r1", what: "snapped at her", makeGood: "apologize properly", devoirId: null, createdAt: "2026-07-11T00:00:00Z", mendedAt: null, updatedAt: "2026-07-11T00:00:00Z" },
    ],
    settings: { name: "", partnerName: "her" },
  };
  const { doc, window } = await boot({ preload: { dv_state: JSON.stringify(state) } });
  ok("seeded devoir shows on Today", doc.body.textContent.includes("no phone at dinner"));

  const keptTab = [...doc.querySelectorAll("button")].find((b) => b.textContent.trim() === "Kept");
  keptTab.click();
  await new Promise((r) => setTimeout(r, 60));
  ok("Kept tab shows the memory + count", doc.body.textContent.includes("we talked for an hour") && doc.body.textContent.includes("Honored 1 time"));

  const repairTab = [...doc.querySelectorAll("button")].find((b) => b.textContent.trim() === "Repair");
  repairTab.click();
  await new Promise((r) => setTimeout(r, 60));
  ok("Repair tab shows the open mend", doc.body.textContent.includes("apologize properly"));
  const mend = [...doc.querySelectorAll("button")].find((b) => b.textContent.includes("I made it right"));
  mend.click();
  await new Promise((r) => setTimeout(r, 80));
  const stored = JSON.parse(window.localStorage.getItem("dv_state"));
  ok("mending closes the repair and writes a Kept entry", stored.repairs[0].mendedAt && stored.kept.length === 2);

  const ledgerTab = [...doc.querySelectorAll("button")].find((b) => b.textContent.trim() === "Ledger");
  ledgerTab.click();
  await new Promise((r) => setTimeout(r, 60));
  ok("Ledger shows the shared devoir on your side", doc.body.textContent.includes("no phone at dinner"));
  ok("local-only build says the shared side needs sync", doc.body.textContent.includes("this device only"));
}

{
  // Take on a devoir from the FAB → it lands and appears.
  const { doc, window } = await boot();
  const fab = [...doc.querySelectorAll("button")].find((b) => b.getAttribute("aria-label") === "New devoir");
  ok("the take-on FAB exists", !!fab);
  fab.click();
  await new Promise((r) => setTimeout(r, 60));
  const ta = doc.querySelector("textarea");
  const setter = Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, "value").set;
  setter.call(ta, "really listen tonight");
  ta.dispatchEvent(new window.Event("input", { bubbles: true }));
  await new Promise((r) => setTimeout(r, 40));
  // "Take it on" is also the daily-ask button (disabled); the sheet renders
  // last in the DOM, so its button is the final match.
  const take = [...doc.querySelectorAll("button")].filter((b) => b.textContent.trim() === "Take it on").at(-1);
  take.click();
  await new Promise((r) => setTimeout(r, 80));
  const stored = JSON.parse(window.localStorage.getItem("dv_state"));
  ok("new devoir is saved", stored.devoirs.length === 1 && stored.devoirs[0].text === "really listen tonight");
  ok("new devoir shows on Today", doc.body.textContent.includes("really listen tonight"));

  // Honor it → Kept.
  const honored = [...doc.querySelectorAll("button")].find((b) => b.textContent.trim() === "Honored");
  honored.click();
  await new Promise((r) => setTimeout(r, 60));
  const keep = [...doc.querySelectorAll("button")].find((b) => b.textContent.trim() === "Keep it");
  keep.click();
  await new Promise((r) => setTimeout(r, 80));
  const after = JSON.parse(window.localStorage.getItem("dv_state"));
  ok("honoring writes a Kept entry", after.kept.length === 1 && after.kept[0].text === "really listen tonight");
}

console.log(`\n${passed}/${passed + failed} checks passed`);
if (failed) process.exit(1);
