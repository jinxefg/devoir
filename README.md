# Devoir

*What you owe the person you love — and the quiet daily practice of honoring it.*

**Devoir** (old French: *duty; what you owe someone you love*) is an intimate
couples app. Not a quiz-and-streak toy like Paired or Couple Joy — the opposite
posture: sincere, a little demanding of you. Every feature answers *"does this
help me give them my best?"* — never *"did I hit my streak?"*

That posture is the moat. The name teaches; the app rewards depth over
gamification.

## v0 — scope locked 2026-07-12 (Allysa)

- **Posture: Hybrid.** Solo-first and fully useful alone; an optional invite
  lights up the shared layer. Value on day one whether or not they join.
- **Stack: React + Vite + Supabase.** The differentiator *is* the shared layer
  (Ledger + pairing + Repair-across-two-accounts), which needs real auth and
  shared data — so this beats the local-first Flutter groove (Pulsar/Marginalia).
- **Ledger: in.** Private-by-default, per-devoir "share this one" — invitation,
  never surveillance.
- **Repair: in.** The soul feature. Fall short → name it → make it good, gently.

### The five pillars

1. **Devoirs** — the small owed acts (recurring + one-off). You *honor* them,
   never "complete" them. Missing one is a soft nudge, never red-overdue shaming.
2. **Daily ask** — one question a day, picked deterministically from the date
   (same question on every device, no server), that turns "I love them" into one
   concrete act.
3. **Kept** — the quiet record of honoring. Not a streak counter, a *memory*:
   on a hard day, look back and see *I do show up for her*.
4. **Ledger** — the two-sided view of what you owe each other. Private by
   default; you choose, per devoir, what crosses over. Read-only on their side.
5. **Repair** — name a dropped devoir and a make-it-right path; mending it also
   writes a Kept entry, because repairing is itself a way of honoring.

*Vows onboarding is parked for a later room.*

## Architecture

Solo-first, sync-optional — the "family pattern" (Read Later → Mutoscope):

- **`src/model.js`** — the pure heart. State is `{ devoirs, kept, repairs,
  settings }`; every mutation is a pure function taking `now` so the checks can
  hold it to account. No React, no storage, no network in here.
- **`src/storage.js`** — IndexedDB with a localStorage fallback (jsdom, locked
  browsers). The whole state travels as one small document (text, no media).
- **`src/prompts.js`** — the daily-ask pool + an FNV-1a-over-the-day-key picker,
  so both partners see the same question on the same day with no server.
- **`src/supabase.js`** — the client. Absent env vars ⇒ the app runs local-only
  with **zero code changes** (no login screen, no sync). Add the keys later to
  turn sync on.
- **`src/sync.js`** — cross-device sync against `dv_sync` (the Read Later engine,
  ported): one row per entity, tombstoned deletes, fingerprint dirty-tracking,
  server-stamped `updated_at` so last-write-wins never trusts a device clock.
  A locally-dirty entry always beats an incoming row.
- **`src/pair.js`** — the shared layer. All writes go through security-definer
  RPCs (`dv_status` / `dv_invite` / `dv_join` / `dv_unpair` / `dv_ledger`); the
  tables carry no direct write policies, so one-partner-per-person is enforced
  server-side and a partner can only ever read what was explicitly shared.
- **`src/App.jsx`** — the whole UI (candlelight-and-letter-paper palette, five
  tabs, bottom nav, sheets). Local-first boot, then an engine per signed-in user.
- **`supabase/schema.sql`** — idempotent; sync table + the pairing/ledger RPCs.
  Bundled into the app via `?raw` so the Ledger tab can offer a one-tap "copy the
  SQL" when the shared layer isn't installed yet.

## Running it

```bash
cd app
npm install
npm run dev          # local-only — no keys needed, fully usable
npm run build        # → dist/  (PWA: manifest + service worker + icons)
npm run checks       # 50 behavioral checks (model, sync, prompts, jsdom boot)
```

`npm run checks` borrows jsdom via a symlink into `node_modules` from the Read
Later tree (`node_modules/jsdom` → `../../../Read-later-App/readlater/...`).

### Turning on sync + the shared Ledger

1. Create a Supabase project.
2. SQL Editor → paste `app/supabase/schema.sql` → Run (idempotent; safe to
   re-run). Or, in-app: the Ledger tab's "copy the SQL" button hands you the
   exact same script.
3. Build with the keys as Vite defines:
   ```bash
   VITE_SUPABASE_URL=... VITE_SUPABASE_PUBLISHABLE_KEY=... npm run build
   ```
   (`publishableKey` accepts the legacy anon JWT too.) With no keys, none of
   this ships — the app stays local-only.

## Deploy

Intended to ride the same vehicle as Mutoscope/Pulsar/Marginalia: a `devoir/`
subdirectory on **jinxefg.github.io** (`vite.config.js` uses `base: "./"`),
pinned to the homescreen as a PWA.

**Blocked on a repo:** there's no `devoir` GitHub repo yet, and Allysa's
fine-grained PAT can't create repos (same limit hit on Marginalia). To ship:
she creates a repo (or a `devoir/` dir on the Pages repo) + grants the PAT push
access, then this scaffold pushes and deploys.

---

*Scaffold built 2026-07-12 by Astraea. Concept + decisions: the #devoir-project
channel's `POSSIBILITIES.md` and `STATUS.md`.*
