import React, { useEffect, useMemo, useRef, useState, useCallback } from "react";
import {
  emptyState, addDevoir, editDevoir, removeDevoir, honorDevoir, removeKept,
  startRepair, mendRepair, removeRepair, openRepairs, dueToday, isDueToday,
  quietDays, setShared, lastHonoredAt, dayKey, CADENCES,
} from "./model.js";
import { promptForDay } from "./prompts.js";
import { loadState, saveState, loadKV, saveKV } from "./storage.js";
import { supabase, syncConfigured, friendlyAuthError } from "./supabase.js";
import { createSyncEngine } from "./sync.js";
import { pairStatus, createInvite, joinWithCode, unpair, partnerLedger } from "./pair.js";
import SCHEMA_SQL from "../supabase/schema.sql?raw";

// ── Palette — candlelight and letter paper. Warm, quiet, never gamified. ────
const P = {
  bg: "#F6EFE4",
  card: "#FDFAF3",
  cardHi: "#F3E9D8",
  border: "#E5D9C7",
  ink: "#362720",
  muted: "#8B7A6B",
  faint: "#B4A593",
  rose: "#A85751",
  roseSoft: "rgba(168,87,81,0.10)",
  sage: "#66784F",
  sageSoft: "rgba(102,120,79,0.13)",
  gold: "#B08A4E",
  danger: "#9C4038",
};
const SERIF = "Georgia, 'Times New Roman', serif";
const SANS = "system-ui, -apple-system, sans-serif";

// ── Tiny icon kit (inline SVG, stroke style) ─────────────────────────────────
const ICONS = {
  plus: "M12 5v14M5 12h14",
  x: "M6 6l12 12M18 6L6 18",
  check: "M5 13l4 4L19 7",
  user: "M12 12a4 4 0 100-8 4 4 0 000 8zM4 21c0-4 4-6 8-6s8 2 8 6",
  pencil: "M4 20l4-1L20 7l-3-3L5 16l-1 4z",
  trash: "M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3",
  sync: "M21 12a9 9 0 01-15.5 6.2M3 12a9 9 0 0115.5-6.2M18.5 2v4h-4M5.5 22v-4h4",
  copy: "M9 9h11v12H9zM5 15V3h11",
  sun: "M12 8a4 4 0 100 8 4 4 0 000-8zM12 2v2M12 20v2M2 12h2M20 12h2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M19.1 4.9l-1.4 1.4M6.3 17.7l-1.4 1.4",
  heart: "M12 21C7 16.5 3 13 3 8.8 3 6 5.2 4 7.8 4c1.7 0 3.2.9 4.2 2.3C13 4.9 14.5 4 16.2 4 18.8 4 21 6 21 8.8c0 4.2-4 7.7-9 12.2z",
  book: "M4 19.5A2.5 2.5 0 016.5 17H20M6.5 2H20v20H6.5A2.5 2.5 0 014 19.5v-15A2.5 2.5 0 016.5 2z",
  mend: "M12 21C7 16.5 3 13 3 8.8 3 6 5.2 4 7.8 4c1.7 0 3.2.9 4.2 2.3C13 4.9 14.5 4 16.2 4 18.8 4 21 6 21 8.8c0 4.2-4 7.7-9 12.2zM9 9.5l2.5 1.5-2 2 2.5 1.5",
  ledger: "M12 3v18M4 7h5v10H4zM15 7h5v10h-5z",
};
function Ico({ d, color = P.ink, size = 20, width = 1.7 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path d={d} stroke={color} strokeWidth={width} strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}
function Spin({ size = 15, color = P.card }) {
  return (
    <span style={{
      width: size, height: size, border: `2px solid ${color}`, borderTopColor: "transparent",
      borderRadius: "50%", display: "inline-block", animation: "spin 0.8s linear infinite",
    }} />
  );
}

function timeAgo(iso) {
  const s = Math.max(1, Math.floor((Date.now() - new Date(iso)) / 1000));
  if (s < 60) return `${s}s`;
  if (s < 3600) return `${Math.floor(s / 60)}m`;
  if (s < 86400) return `${Math.floor(s / 3600)}h`;
  return `${Math.floor(s / 86400)}d`;
}
function niceDate(iso) {
  return new Date(iso).toLocaleDateString(undefined, { month: "long", day: "numeric" });
}

const CADENCE_LABEL = { once: "once", daily: "every day", weekly: "each week" };

// ── Shared bits ──────────────────────────────────────────────────────────────
const sheetWrap = {
  position: "fixed", inset: 0, background: "rgba(54,39,32,0.45)", zIndex: 120,
  display: "flex", flexDirection: "column", justifyContent: "flex-end",
};
const sheetBody = {
  background: P.bg, borderRadius: "22px 22px 0 0", padding: "20px 20px calc(30px + env(safe-area-inset-bottom))",
  borderTop: `1px solid ${P.border}`, maxHeight: "85dvh", overflowY: "auto",
};
const inp = {
  width: "100%", background: P.card, border: `1px solid ${P.border}`,
  borderRadius: 12, padding: "13px 14px", color: P.ink, fontSize: 16,
  boxSizing: "border-box", fontFamily: "inherit", marginTop: 10,
};
const primaryBtn = (disabled) => ({
  marginTop: 14, width: "100%", padding: "14px 0", borderRadius: 12, border: "none",
  background: disabled ? P.border : P.rose, color: disabled ? P.muted : P.card,
  fontWeight: 700, fontSize: 15, cursor: disabled ? "default" : "pointer",
  display: "flex", alignItems: "center", justifyContent: "center", gap: 8, fontFamily: "inherit",
});
const ghostBtn = {
  background: "none", border: "none", color: P.muted, fontSize: 13, cursor: "pointer",
  padding: 6, textDecoration: "underline", textDecorationColor: P.border, fontFamily: "inherit",
};
const chip = (active, color = P.rose) => ({
  padding: "7px 14px", borderRadius: 999, fontSize: 13.5, cursor: "pointer", fontFamily: "inherit",
  border: `1px solid ${active ? color : P.border}`,
  background: active ? color : P.card, color: active ? P.card : P.muted, fontWeight: active ? 600 : 400,
});

function SheetHeader({ title, onClose }) {
  return (
    <>
      <div style={{ width: 36, height: 4, background: P.border, borderRadius: 2, margin: "0 auto 16px" }} />
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 6 }}>
        <span style={{ fontWeight: 700, fontSize: 18, fontFamily: SERIF, color: P.ink }}>{title}</span>
        <button onClick={onClose} aria-label="Close" style={{ background: "none", border: "none", cursor: "pointer", padding: 4 }}>
          <Ico d={ICONS.x} color={P.muted} size={18} />
        </button>
      </div>
    </>
  );
}

// ── Sheets ───────────────────────────────────────────────────────────────────
function DevoirSheet({ initial, partnerWord, onSave, onClose }) {
  const editing = !!initial?.id;
  const [text, setText] = useState(initial?.text || "");
  const [cadence, setCadence] = useState(initial?.cadence || "once");
  const [shared, setSharedFlag] = useState(initial?.shared || false);
  return (
    <div style={sheetWrap} onClick={onClose}>
      <div style={sheetBody} onClick={(e) => e.stopPropagation()}>
        <SheetHeader title={editing ? "This devoir" : "A new devoir"} onClose={onClose} />
        <p style={{ color: P.muted, fontSize: 13.5, margin: "0 0 4px", lineHeight: 1.5 }}>
          Something you owe {partnerWord || "them"} — your attention, your word, your showing up.
        </p>
        <textarea value={text} onChange={(e) => setText(e.target.value)} rows={2}
          placeholder="Really listen when she's had a hard day…"
          style={{ ...inp, resize: "none", lineHeight: 1.5 }} autoFocus={!editing} />
        <div style={{ display: "flex", gap: 8, marginTop: 12 }}>
          {CADENCES.map((c) => (
            <button key={c} onClick={() => setCadence(c)} style={chip(cadence === c)}>{CADENCE_LABEL[c]}</button>
          ))}
        </div>
        <label style={{ display: "flex", alignItems: "center", gap: 10, marginTop: 16, cursor: "pointer" }}>
          <input type="checkbox" checked={shared} onChange={(e) => setSharedFlag(e.target.checked)}
            style={{ width: 18, height: 18, accentColor: P.rose }} />
          <span style={{ fontSize: 13.5, color: P.muted, lineHeight: 1.45 }}>
            Show this one on our shared ledger <span style={{ color: P.faint }}>(private unless you choose)</span>
          </span>
        </label>
        <button disabled={!text.trim()} onClick={() => onSave({ text, cadence, shared })} style={primaryBtn(!text.trim())}>
          {editing ? "Keep the changes" : "Take it on"}
        </button>
      </div>
    </div>
  );
}

function HonorSheet({ devoir, onHonor, onClose }) {
  const [note, setNote] = useState("");
  return (
    <div style={sheetWrap} onClick={onClose}>
      <div style={sheetBody} onClick={(e) => e.stopPropagation()}>
        <SheetHeader title="Honored" onClose={onClose} />
        <p style={{ fontFamily: SERIF, fontSize: 16, color: P.ink, margin: "4px 0 2px", lineHeight: 1.5 }}>
          “{devoir.text}”
        </p>
        <input value={note} onChange={(e) => setNote(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && onHonor(note)}
          placeholder="A word about it, if you want one" style={inp} />
        <button onClick={() => onHonor(note)} style={primaryBtn(false)}>
          <Ico d={ICONS.check} color={P.card} size={17} /> Keep it
        </button>
      </div>
    </div>
  );
}

function RepairSheet({ initial, devoirs, onStart, onClose }) {
  const [what, setWhat] = useState(initial?.what || "");
  const [makeGood, setMakeGood] = useState("");
  const [devoirId, setDevoirId] = useState(initial?.devoirId || null);
  const ready = what.trim() && makeGood.trim();
  return (
    <div style={sheetWrap} onClick={onClose}>
      <div style={sheetBody} onClick={(e) => e.stopPropagation()}>
        <SheetHeader title="Make it right" onClose={onClose} />
        <p style={{ color: P.muted, fontSize: 13.5, margin: "0 0 2px", lineHeight: 1.55 }}>
          You owed and it slipped. That happens to people who love each other.
          Name it, then say how you'll make it good.
        </p>
        <textarea value={what} onChange={(e) => setWhat(e.target.value)} rows={2}
          placeholder="What I dropped…" style={{ ...inp, resize: "none", lineHeight: 1.5 }} autoFocus />
        <textarea value={makeGood} onChange={(e) => setMakeGood(e.target.value)} rows={2}
          placeholder="Here's how I'll make it good…" style={{ ...inp, resize: "none", lineHeight: 1.5 }} />
        {devoirs.length > 0 && (
          <select value={devoirId || ""} onChange={(e) => setDevoirId(e.target.value || null)}
            style={{ ...inp, appearance: "none" }}>
            <option value="">Not tied to a devoir</option>
            {devoirs.map((d) => <option key={d.id} value={d.id}>{d.text.slice(0, 60)}</option>)}
          </select>
        )}
        <button disabled={!ready} onClick={() => onStart({ what, makeGood, devoirId })} style={primaryBtn(!ready)}>
          I'll make it right
        </button>
      </div>
    </div>
  );
}

function AccountSheet({ email, syncState, onSyncNow, onSignOut, onClose }) {
  const [pw, setPw] = useState("");
  const [pwMsg, setPwMsg] = useState(null);
  const [busy, setBusy] = useState(false);
  const status = syncState.status === "syncing" ? "Syncing…"
    : syncState.status === "error" ? `Sync failed: ${syncState.error}`
    : syncState.at ? `Synced ${timeAgo(syncState.at)} ago`
    : "Waiting for first sync";
  const setPassword = async () => {
    setBusy(true); setPwMsg(null);
    const { error } = await supabase.auth.updateUser({ password: pw });
    setBusy(false);
    if (error) setPwMsg({ ok: false, text: friendlyAuthError(error) });
    else { setPwMsg({ ok: true, text: "Password set — any device can sign in with it now." }); setPw(""); }
  };
  const rowBtn = {
    width: "100%", padding: "13px 0", borderRadius: 12, border: `1px solid ${P.border}`,
    background: P.card, color: P.ink, fontWeight: 600, fontSize: 14, cursor: "pointer", fontFamily: "inherit",
  };
  return (
    <div style={sheetWrap} onClick={onClose}>
      <div style={sheetBody} onClick={(e) => e.stopPropagation()}>
        <SheetHeader title="Account" onClose={onClose} />
        <div style={{ display: "flex", gap: 12, alignItems: "center", marginBottom: 14 }}>
          <span style={{
            width: 40, height: 40, borderRadius: 12, background: P.roseSoft,
            display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0,
          }}>
            <Ico d={ICONS.user} color={P.rose} size={20} />
          </span>
          <span style={{ minWidth: 0 }}>
            <span style={{ display: "block", fontWeight: 600, fontSize: 15, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{email}</span>
            <span style={{ display: "block", color: syncState.status === "error" ? P.danger : P.muted, fontSize: 13, marginTop: 2 }}>{status}</span>
          </span>
        </div>
        <button onClick={onSyncNow} disabled={syncState.status === "syncing"} style={rowBtn}>Sync now</button>
        <div style={{ display: "flex", gap: 8, marginTop: 8 }}>
          <input type="password" autoComplete="new-password" value={pw} placeholder="New password (6+)"
            onChange={(e) => setPw(e.target.value)}
            style={{
              flex: 1, background: P.card, border: `1px solid ${P.border}`, borderRadius: 12,
              padding: "0 13px", color: P.ink, fontSize: 14, fontFamily: "inherit",
            }} />
          <button onClick={setPassword} disabled={busy || pw.length < 6}
            style={{ ...rowBtn, width: "auto", padding: "13px 16px", opacity: busy || pw.length < 6 ? 0.6 : 1 }}>
            {busy ? "…" : "Set password"}
          </button>
        </div>
        {pwMsg && <p style={{ color: pwMsg.ok ? P.sage : P.danger, fontSize: 12.5, margin: "8px 0 0" }}>{pwMsg.text}</p>}
        <button onClick={onSignOut} style={{ ...rowBtn, marginTop: 14, background: "transparent", color: P.danger }}>Sign out</button>
      </div>
    </div>
  );
}

// ── Auth screen ──────────────────────────────────────────────────────────────
function Wordmark({ size = 40 }) {
  return (
    <span style={{ fontFamily: SERIF, fontStyle: "italic", fontSize: size, color: P.rose, letterSpacing: "0.5px" }}>
      devoir
    </span>
  );
}

function AuthScreen({ onSkip }) {
  const [stage, setStage] = useState("email");
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const validEmail = () => /^\S+@\S+\.\S+$/.test(email.trim());

  const sendLink = async () => {
    if (!validEmail()) { setErr("That doesn't look like an email address."); return; }
    setBusy(true); setErr("");
    const { error } = await supabase.auth.signInWithOtp({
      email: email.trim(),
      options: { emailRedirectTo: window.location.origin + window.location.pathname },
    });
    setBusy(false);
    if (error) { setErr(friendlyAuthError(error)); return; }
    setStage("code");
  };
  const verify = async () => {
    if (!code.trim()) { setErr("Type the code from the email."); return; }
    setBusy(true); setErr("");
    const { error } = await supabase.auth.verifyOtp({ email: email.trim(), token: code.trim(), type: "email" });
    setBusy(false);
    if (error) setErr(/expired|invalid/i.test(error.message) ? "That code didn't work — check it or resend." : friendlyAuthError(error));
  };
  const signInPassword = async () => {
    if (!validEmail()) { setErr("That doesn't look like an email address."); return; }
    setBusy(true); setErr("");
    const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
    setBusy(false);
    if (error) setErr(friendlyAuthError(error));
  };

  return (
    <div style={{
      background: P.bg, minHeight: "100dvh", color: P.ink, fontFamily: SANS,
      display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center",
      padding: "24px 20px",
    }}>
      <div style={{ width: "100%", maxWidth: 380, textAlign: "center" }}>
        <Wordmark size={44} />
        <p style={{ color: P.muted, fontSize: 14, lineHeight: 1.6, margin: "10px 0 22px" }}>
          {stage === "code"
            ? <>Check <span style={{ color: P.ink }}>{email.trim()}</span> — tap the link, or type the 6-digit code here.</>
            : "What you owe the person you love. Sign in and it follows you across devices."}
        </p>
        <div style={{ textAlign: "left" }}>
          {stage === "email" && (
            <>
              <input type="email" autoComplete="email" inputMode="email" value={email}
                onChange={(e) => setEmail(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && sendLink()}
                placeholder="you@example.com" style={inp} />
              <button onClick={sendLink} disabled={busy} style={primaryBtn(busy)}>
                {busy ? <><Spin /> Sending…</> : "Email me a login link"}
              </button>
              <div style={{ textAlign: "center", marginTop: 10 }}>
                <button onClick={() => { setStage("password"); setErr(""); }} style={ghostBtn}>
                  Sign in with a password instead
                </button>
              </div>
            </>
          )}
          {stage === "code" && (
            <>
              <input inputMode="numeric" autoComplete="one-time-code" value={code}
                onChange={(e) => setCode(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && verify()}
                placeholder="6-digit code" style={{ ...inp, letterSpacing: "0.15em" }} />
              <button onClick={verify} disabled={busy} style={primaryBtn(busy)}>
                {busy ? <><Spin /> Checking…</> : "Sign in"}
              </button>
              <div style={{ display: "flex", justifyContent: "center", gap: 14, marginTop: 12 }}>
                <button onClick={sendLink} disabled={busy} style={ghostBtn}>Resend email</button>
                <button onClick={() => { setStage("email"); setCode(""); setErr(""); }} style={ghostBtn}>Different email</button>
              </div>
            </>
          )}
          {stage === "password" && (
            <>
              <input type="email" autoComplete="email" inputMode="email" value={email}
                onChange={(e) => setEmail(e.target.value)} placeholder="you@example.com" style={inp} />
              <input type="password" autoComplete="current-password" value={password}
                onChange={(e) => setPassword(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && signInPassword()}
                placeholder="Password" style={inp} />
              <button onClick={signInPassword} disabled={busy} style={primaryBtn(busy)}>
                {busy ? <><Spin /> Signing in…</> : "Sign in"}
              </button>
              <div style={{ textAlign: "center", marginTop: 10 }}>
                <button onClick={() => { setStage("email"); setErr(""); }} style={ghostBtn}>
                  Email me a link instead
                </button>
              </div>
            </>
          )}
          {err && <p style={{ color: P.danger, fontSize: 13, margin: "12px 0 0", lineHeight: 1.5 }}>{err}</p>}
        </div>
        <div style={{ marginTop: 30 }}>
          <button onClick={onSkip} style={{ ...ghostBtn, color: P.faint }}>
            Skip for now — keep everything on this device only
          </button>
        </div>
      </div>
    </div>
  );
}

// ── Cards ────────────────────────────────────────────────────────────────────
function DevoirCard({ devoir, state, onHonor, onEdit, quiet, onRepairQuiet }) {
  const last = lastHonoredAt(state, devoir.id);
  return (
    <div style={{
      background: P.card, border: `1px solid ${P.border}`, borderRadius: 14,
      padding: "14px 15px", marginBottom: 10,
    }}>
      <div style={{ display: "flex", gap: 10, alignItems: "flex-start" }}>
        <div style={{ flex: 1, minWidth: 0 }}>
          <p style={{ margin: 0, fontFamily: SERIF, fontSize: 15.5, lineHeight: 1.5, color: devoir.retired ? P.faint : P.ink }}>
            {devoir.text}
          </p>
          <p style={{ margin: "6px 0 0", fontSize: 12, color: P.faint }}>
            {CADENCE_LABEL[devoir.cadence]}
            {devoir.shared && <span style={{ color: P.gold }}> · on the ledger</span>}
            {devoir.retired && <span style={{ color: P.sage }}> · honored {last ? niceDate(last) : ""}</span>}
            {!devoir.retired && last && devoir.cadence !== "once" && ` · last honored ${timeAgo(last)} ago`}
          </p>
          {quiet >= 3 && !devoir.retired && (
            <p style={{ margin: "7px 0 0", fontSize: 12.5, color: P.muted, fontStyle: "italic" }}>
              Gone quiet for {quiet} days.{" "}
              <button onClick={onRepairQuiet} style={{ ...ghostBtn, padding: 0, fontSize: 12.5, color: P.rose }}>
                Make it right?
              </button>
            </p>
          )}
        </div>
        <div style={{ display: "flex", gap: 6, flexShrink: 0, alignItems: "center" }}>
          {onEdit && (
            <button onClick={onEdit} aria-label="Edit" style={{ background: "none", border: "none", cursor: "pointer", padding: 5 }}>
              <Ico d={ICONS.pencil} color={P.faint} size={16} />
            </button>
          )}
          {!devoir.retired && onHonor && (
            <button onClick={onHonor} style={{
              border: `1px solid ${P.sage}`, background: P.sageSoft, color: P.sage,
              borderRadius: 999, padding: "8px 14px", fontSize: 13, fontWeight: 600,
              cursor: "pointer", fontFamily: "inherit", whiteSpace: "nowrap",
            }}>
              Honored
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

function KeptCard({ entry, onRemove }) {
  return (
    <div style={{
      background: P.card, border: `1px solid ${P.border}`, borderRadius: 14,
      padding: "13px 15px", marginBottom: 9,
    }}>
      <div style={{ display: "flex", gap: 10, alignItems: "flex-start" }}>
        <div style={{ flex: 1, minWidth: 0 }}>
          <p style={{ margin: 0, fontFamily: SERIF, fontSize: 15, lineHeight: 1.5, color: P.ink }}>
            {entry.kind === "repair" && <span style={{ color: P.rose }}>mended · </span>}
            {entry.text}
          </p>
          {entry.note && (
            <p style={{ margin: "5px 0 0", fontSize: 13, color: P.muted, fontStyle: "italic", lineHeight: 1.45 }}>
              {entry.note}
            </p>
          )}
          <p style={{ margin: "6px 0 0", fontSize: 11.5, color: P.faint }}>
            {new Date(entry.at).toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" })}
          </p>
        </div>
        {onRemove && (
          <button onClick={onRemove} aria-label="Remove" style={{ background: "none", border: "none", cursor: "pointer", padding: 5 }}>
            <Ico d={ICONS.x} color={P.faint} size={14} />
          </button>
        )}
      </div>
    </div>
  );
}

function EmptyNote({ children }) {
  return (
    <p style={{
      textAlign: "center", color: P.faint, fontSize: 13.5, lineHeight: 1.6,
      fontStyle: "italic", margin: "42px 24px", fontFamily: SERIF,
    }}>{children}</p>
  );
}

function SectionTitle({ children }) {
  return (
    <h2 style={{
      fontSize: 12, fontWeight: 700, letterSpacing: "0.09em", textTransform: "uppercase",
      color: P.faint, margin: "22px 2px 10px",
    }}>{children}</h2>
  );
}

// ── Ledger tab ───────────────────────────────────────────────────────────────
function LedgerTab({ state, session, apply, onWantAuth, toast }) {
  const [pair, setPair] = useState(null); // dv_status payload
  const [ledger, setLedger] = useState(null); // dv_ledger payload
  const [err, setErr] = useState(null); // {notInstalled, message}
  const [codeInput, setCodeInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [copiedSql, setCopiedSql] = useState(false);
  const partnerWord = state.settings?.partnerName || "";

  const refresh = useCallback(async () => {
    if (!session) return;
    const st = await pairStatus();
    if (st.error) { setErr(st.error); return; }
    setErr(null);
    setPair(st.data);
    if (st.data?.paired) {
      const lg = await partnerLedger();
      if (lg.error) setErr(lg.error);
      else setLedger(lg.data);
    }
  }, [session]);

  useEffect(() => { refresh(); }, [refresh]);

  const mintInvite = async () => {
    setBusy(true);
    const { code, error } = await createInvite(state.settings?.name || "");
    setBusy(false);
    if (error) { setErr(error); return; }
    setPair((p) => ({ ...(p || {}), paired: false, invite_code: code }));
  };
  const join = async () => {
    setBusy(true);
    const { partnerName, error } = await joinWithCode(codeInput, state.settings?.name || "");
    setBusy(false);
    if (error) {
      setErr(error.notInstalled ? error : null);
      toast(error.notInstalled ? "The shared layer isn't installed yet." :
        /code not found/i.test(error.message) ? "That code didn't match." :
        /already paired/i.test(error.message) ? "One of you is already paired." :
        /your own code/i.test(error.message) ? "That's your own code." : error.message);
      return;
    }
    if (partnerName && !partnerWord) {
      apply((s) => ({ ...s, settings: { ...s.settings, partnerName } }));
    }
    toast(`Paired${partnerName ? ` with ${partnerName}` : ""}. The ledger is lit.`);
    refresh();
  };
  const copySql = async () => {
    try {
      await navigator.clipboard.writeText(SCHEMA_SQL);
      setCopiedSql(true);
      setTimeout(() => setCopiedSql(false), 1600);
    } catch { /* ignore */ }
  };

  const card = { background: P.card, border: `1px solid ${P.border}`, borderRadius: 14, padding: "15px 16px", marginBottom: 12 };
  const active = state.devoirs.filter((d) => !d.retired);

  return (
    <div>
      <p style={{ color: P.muted, fontSize: 13.5, lineHeight: 1.6, margin: "4px 2px 16px" }}>
        Two sides of what you owe each other. Everything is private unless you
        choose to share it — the ledger is an invitation, never a scoreboard.
      </p>

      <SectionTitle>Your side {partnerWord && `— what you owe ${partnerWord}`}</SectionTitle>
      <div style={card}>
        <input value={partnerWord}
          onChange={(e) => apply((s) => ({ ...s, settings: { ...s.settings, partnerName: e.target.value } }))}
          placeholder="What do you call them? (a name, 'her', 'him'…)"
          style={{ ...inp, marginTop: 0, fontSize: 14, padding: "10px 12px" }} />
        <input value={state.settings?.name || ""}
          onChange={(e) => apply((s) => ({ ...s, settings: { ...s.settings, name: e.target.value } }))}
          placeholder="And your name, for their side of the ledger"
          style={{ ...inp, fontSize: 14, padding: "10px 12px" }} />
      </div>
      {active.length === 0 ? (
        <EmptyNote>No devoirs yet — take one on and choose whether it belongs on the ledger.</EmptyNote>
      ) : (
        active.map((d) => (
          <div key={d.id} style={{ ...card, marginBottom: 9, display: "flex", alignItems: "center", gap: 12 }}>
            <div style={{ flex: 1, minWidth: 0 }}>
              <p style={{ margin: 0, fontFamily: SERIF, fontSize: 14.5, lineHeight: 1.45, color: P.ink }}>{d.text}</p>
            </div>
            <label style={{ display: "flex", alignItems: "center", gap: 7, cursor: "pointer", flexShrink: 0 }}>
              <input type="checkbox" checked={!!d.shared}
                onChange={(e) => apply((s) => setShared(s, d.id, e.target.checked))}
                style={{ width: 17, height: 17, accentColor: P.rose }} />
              <span style={{ fontSize: 12, color: d.shared ? P.rose : P.faint }}>shared</span>
            </label>
          </div>
        ))
      )}

      <SectionTitle>{ledger?.partner_name ? `${ledger.partner_name}'s side` : "Their side"}</SectionTitle>

      {!syncConfigured && (
        <div style={card}>
          <p style={{ margin: 0, color: P.muted, fontSize: 13.5, lineHeight: 1.6 }}>
            This build runs on this device only — the shared ledger needs the synced build.
          </p>
        </div>
      )}

      {syncConfigured && !session && (
        <div style={card}>
          <p style={{ margin: "0 0 10px", color: P.muted, fontSize: 13.5, lineHeight: 1.6 }}>
            Sign in to light up the shared side — then invite {partnerWord || "them"} with a six-letter code.
          </p>
          <button onClick={onWantAuth} style={primaryBtn(false)}>Sign in</button>
        </div>
      )}

      {syncConfigured && session && err?.notInstalled && (
        <div style={card}>
          <p style={{ margin: "0 0 10px", color: P.muted, fontSize: 13.5, lineHeight: 1.6 }}>
            The shared layer isn't installed on the server yet — one SQL paste in the
            Supabase dashboard turns it on (SQL Editor → paste → Run).
          </p>
          <button onClick={copySql} style={{ ...primaryBtn(false), marginTop: 4 }}>
            <Ico d={ICONS.copy} color={P.card} size={16} /> {copiedSql ? "Copied ✓" : "Copy the SQL"}
          </button>
        </div>
      )}

      {syncConfigured && session && !err?.notInstalled && pair && !pair.paired && (
        <div style={card}>
          <p style={{ margin: "0 0 6px", color: P.muted, fontSize: 13.5, lineHeight: 1.6 }}>
            Solo for now — and fully yours. When you're both ready, pair up:
          </p>
          {pair.invite_code ? (
            <div style={{ textAlign: "center", margin: "12px 0" }}>
              <span style={{
                fontFamily: SERIF, fontSize: 30, letterSpacing: "0.35em", color: P.rose,
                background: P.roseSoft, borderRadius: 12, padding: "10px 18px 10px 26px",
              }}>{pair.invite_code}</span>
              <p style={{ color: P.faint, fontSize: 12.5, margin: "10px 0 0" }}>
                Give {partnerWord || "them"} this code — they enter it below on their own device.
              </p>
            </div>
          ) : (
            <button onClick={mintInvite} disabled={busy} style={primaryBtn(busy)}>
              {busy ? <Spin /> : `Invite ${partnerWord || "them"}`}
            </button>
          )}
          <div style={{ display: "flex", gap: 8, marginTop: 12 }}>
            <input value={codeInput} onChange={(e) => setCodeInput(e.target.value.toUpperCase())}
              placeholder="Or enter their code"
              style={{ ...inp, marginTop: 0, flex: 1, letterSpacing: "0.12em" }} />
            <button onClick={join} disabled={busy || codeInput.trim().length < 6}
              style={{ ...primaryBtn(busy || codeInput.trim().length < 6), marginTop: 0, width: "auto", padding: "0 18px" }}>
              Pair
            </button>
          </div>
        </div>
      )}

      {syncConfigured && session && pair?.paired && (
        <>
          {(!ledger || ledger.devoirs.length === 0) ? (
            <EmptyNote>
              Paired with {ledger?.partner_name || "your person"} — nothing shared from their side yet.
              What they share will appear here, in their words.
            </EmptyNote>
          ) : (
            ledger.devoirs.map((d) => {
              const honored = (ledger.kept || []).filter((k) => k.devoirId === d.id);
              const last = honored.length ? honored.map((k) => k.at).sort().slice(-1)[0] : null;
              return (
                <div key={d.id} style={card}>
                  <p style={{ margin: 0, fontFamily: SERIF, fontSize: 15, lineHeight: 1.5, color: P.ink }}>{d.text}</p>
                  <p style={{ margin: "6px 0 0", fontSize: 12, color: P.faint }}>
                    {honored.length > 0
                      ? <>honored {honored.length} {honored.length === 1 ? "time" : "times"}{last && ` · last ${timeAgo(last)} ago`}</>
                      : "taken on"}
                  </p>
                </div>
              );
            })
          )}
          <div style={{ textAlign: "center", marginTop: 6 }}>
            <button onClick={async () => { await unpair(); setLedger(null); refresh(); toast("Unpaired."); }}
              style={{ ...ghostBtn, color: P.faint, fontSize: 12 }}>
              Unpair
            </button>
          </div>
        </>
      )}
    </div>
  );
}

// ── App ──────────────────────────────────────────────────────────────────────
export default function App() {
  const [state, setState] = useState(null);
  const [tab, setTab] = useState("today");
  const [session, setSession] = useState(null);
  const [skipAuth, setSkipAuth] = useState(() => {
    try { return localStorage.getItem("dv_skip_auth") === "1"; } catch { return false; }
  });
  const [sheet, setSheet] = useState(null); // {kind, ...payload}
  const [toastMsg, setToastMsg] = useState(null);
  const [syncState, setSyncState] = useState({ status: "idle", at: null, error: null });
  const [askText, setAskText] = useState("");
  const engineRef = useRef(null);
  const stateRef = useRef(null);
  const pushTimer = useRef(null);
  const toastTimer = useRef(null);
  stateRef.current = state;

  const toast = useCallback((msg) => {
    setToastMsg(msg);
    clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToastMsg(null), 2600);
  }, []);

  // Boot: local state first — the app is whole without a server.
  useEffect(() => {
    (async () => {
      const stored = await loadState();
      setState(stored && stored.devoirs ? { ...emptyState(), ...stored } : emptyState());
    })();
  }, []);

  // Session lifecycle.
  useEffect(() => {
    if (!syncConfigured) return;
    supabase.auth.getSession().then(({ data }) => setSession(data.session));
    const { data: sub } = supabase.auth.onAuthStateChange((_e, s) => setSession(s));
    return () => sub.subscription.unsubscribe();
  }, []);

  const runFullSync = useCallback(async () => {
    const engine = engineRef.current;
    if (!engine || !stateRef.current) return;
    setSyncState((s) => ({ ...s, status: "syncing" }));
    try {
      const res = await engine.fullSync(stateRef.current);
      if (res) {
        if (res.changed) setState(res.state);
        setSyncState({ status: "idle", at: new Date().toISOString(), error: null });
      }
    } catch (e) {
      setSyncState({ status: "error", at: null, error: e.message });
    }
  }, []);

  // Engine per signed-in user; first sync is the auto-import.
  useEffect(() => {
    if (!session || !state) { engineRef.current = null; return; }
    if (!engineRef.current) {
      engineRef.current = createSyncEngine(supabase, session.user.id, { load: loadKV, save: saveKV });
      runFullSync();
    }
  }, [session, state, runFullSync]);

  // Sync when the app comes back to the front.
  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState === "visible" && engineRef.current) runFullSync();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, [runFullSync]);

  // Persist + debounced push on every change.
  const booted = useRef(false);
  useEffect(() => {
    if (!state) return;
    if (!booted.current) { booted.current = true; return; }
    saveState(state);
    if (engineRef.current) {
      clearTimeout(pushTimer.current);
      pushTimer.current = setTimeout(async () => {
        try {
          await engineRef.current.pushChanges(stateRef.current);
          setSyncState((s) => (s.status === "error" ? s : { ...s, at: new Date().toISOString() }));
        } catch (e) {
          setSyncState({ status: "error", at: null, error: e.message });
        }
      }, 1800);
    }
  }, [state]);

  const apply = useCallback((fn) => setState((s) => fn(s)), []);

  if (!state) return null;

  if (syncConfigured && !session && !skipAuth) {
    return (
      <AuthScreen onSkip={() => {
        try { localStorage.setItem("dv_skip_auth", "1"); } catch { /* ignore */ }
        setSkipAuth(true);
      }} />
    );
  }

  const today = dayKey();
  const due = dueToday(state);
  const honoredToday = state.kept.filter((k) => dayKey(new Date(k.at)) === today);
  const askDone = state.settings?.askDay === today;
  const prompt = promptForDay(today);
  const open = openRepairs(state);
  const mended = state.repairs.filter((r) => r.mendedAt);
  const activeDevoirs = state.devoirs.filter((d) => !d.retired);
  const retiredDevoirs = state.devoirs.filter((d) => d.retired);
  const partnerWord = state.settings?.partnerName || "";

  const takeOnAsk = () => {
    if (!askText.trim()) return;
    apply((s) => {
      const next = addDevoir(s, { text: askText, cadence: "once" });
      return { ...next, settings: { ...next.settings, askDay: today } };
    });
    setAskText("");
    toast("Taken on — it's owed today.");
  };
  const skipAsk = () => {
    apply((s) => ({ ...s, settings: { ...s.settings, askDay: today } }));
  };

  const navItems = [
    { key: "today", label: "Today", icon: ICONS.sun },
    { key: "devoirs", label: "Devoirs", icon: ICONS.heart },
    { key: "kept", label: "Kept", icon: ICONS.book },
    { key: "repair", label: "Repair", icon: ICONS.mend },
    { key: "ledger", label: "Ledger", icon: ICONS.ledger },
  ];

  const honorFlow = (devoir) => setSheet({ kind: "honor", devoir });

  return (
    <div style={{ background: P.bg, minHeight: "100dvh", color: P.ink, fontFamily: SANS }}>
      <style>{`@keyframes spin { to { transform: rotate(360deg); } }
        html { background: ${P.bg}; }
        textarea:focus, input:focus, select:focus { outline: 2px solid ${P.rose}33; }`}</style>

      {/* Header */}
      <header style={{
        display: "flex", alignItems: "center", justifyContent: "space-between",
        padding: "calc(14px + env(safe-area-inset-top)) 18px 10px",
        maxWidth: 560, margin: "0 auto", boxSizing: "border-box",
      }}>
        <Wordmark size={26} />
        {syncConfigured && (
          <button
            onClick={() => (session ? setSheet({ kind: "account" }) : setSkipAuth(false))}
            aria-label="Account"
            style={{ background: "none", border: "none", cursor: "pointer", padding: 6 }}>
            <Ico d={ICONS.user} color={session ? P.rose : P.faint} size={21} />
          </button>
        )}
      </header>

      <main style={{ maxWidth: 560, margin: "0 auto", padding: "4px 18px calc(120px + env(safe-area-inset-bottom))" }}>
        {tab === "today" && (
          <div>
            <p style={{ fontFamily: SERIF, fontSize: 15, color: P.muted, margin: "2px 2px 14px" }}>
              {new Date().toLocaleDateString(undefined, { weekday: "long", month: "long", day: "numeric" })}
            </p>

            {!askDone && (
              <div style={{
                background: P.cardHi, border: `1px solid ${P.border}`, borderRadius: 16,
                padding: "17px 17px 14px", marginBottom: 18,
              }}>
                <p style={{ margin: 0, fontSize: 11.5, fontWeight: 700, letterSpacing: "0.09em", textTransform: "uppercase", color: P.gold }}>
                  Today's ask
                </p>
                <p style={{ margin: "9px 0 2px", fontFamily: SERIF, fontSize: 17.5, lineHeight: 1.45, color: P.ink }}>
                  {prompt}
                </p>
                <input value={askText} onChange={(e) => setAskText(e.target.value)}
                  onKeyDown={(e) => e.key === "Enter" && takeOnAsk()}
                  placeholder="One concrete act…" style={{ ...inp, background: P.card }} />
                <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                  <button disabled={!askText.trim()} onClick={takeOnAsk}
                    style={{ ...primaryBtn(!askText.trim()), flex: 1 }}>
                    Take it on
                  </button>
                  <button onClick={skipAsk} style={{ ...ghostBtn, marginTop: 14, flexShrink: 0 }}>not today</button>
                </div>
              </div>
            )}

            <SectionTitle>Owed today</SectionTitle>
            {due.length === 0 ? (
              <EmptyNote>
                Nothing owed right now. {activeDevoirs.length === 0 ? "Take on your first devoir — small is perfect." : "Everything's honored. Go be with them."}
              </EmptyNote>
            ) : (
              due.map((d) => (
                <DevoirCard key={d.id} devoir={d} state={state}
                  quiet={quietDays(state, d)}
                  onHonor={() => honorFlow(d)}
                  onRepairQuiet={() => setSheet({ kind: "repair", initial: { what: d.text, devoirId: d.id } })} />
              ))
            )}

            {honoredToday.length > 0 && (
              <>
                <SectionTitle>Kept today</SectionTitle>
                {honoredToday.map((k) => <KeptCard key={k.id} entry={k} />)}
              </>
            )}
          </div>
        )}

        {tab === "devoirs" && (
          <div>
            <p style={{ color: P.muted, fontSize: 13.5, lineHeight: 1.6, margin: "4px 2px 16px" }}>
              The small owed acts — not chores, not tasks. Things you owe {partnerWord || "the person you love"}.
            </p>
            {activeDevoirs.length === 0 && retiredDevoirs.length === 0 && (
              <EmptyNote>
                Start with one true thing — “no phone at dinner,” “call when I say I will.”
              </EmptyNote>
            )}
            {activeDevoirs.map((d) => (
              <DevoirCard key={d.id} devoir={d} state={state}
                quiet={quietDays(state, d)}
                onHonor={() => honorFlow(d)}
                onEdit={() => setSheet({ kind: "devoir", initial: d })}
                onRepairQuiet={() => setSheet({ kind: "repair", initial: { what: d.text, devoirId: d.id } })} />
            ))}
            {retiredDevoirs.length > 0 && (
              <>
                <SectionTitle>Honored & done</SectionTitle>
                {retiredDevoirs.map((d) => (
                  <DevoirCard key={d.id} devoir={d} state={state}
                    onEdit={() => setSheet({ kind: "devoir", initial: d })} />
                ))}
              </>
            )}
          </div>
        )}

        {tab === "kept" && (
          <div>
            <p style={{ color: P.muted, fontSize: 13.5, lineHeight: 1.6, margin: "4px 2px 4px" }}>
              The quiet record. Not a streak — a memory. On a hard day, look here:
              you do show up.
            </p>
            {state.kept.length > 0 && (
              <p style={{ fontFamily: SERIF, fontSize: 14, color: P.gold, margin: "10px 2px 16px", fontStyle: "italic" }}>
                Honored {state.kept.length} {state.kept.length === 1 ? "time" : "times"} and counting.
              </p>
            )}
            {state.kept.length === 0 ? (
              <EmptyNote>Nothing kept yet. The first honoring will land here and stay.</EmptyNote>
            ) : (
              state.kept.map((k) => (
                <KeptCard key={k.id} entry={k} onRemove={() => apply((s) => removeKept(s, k.id))} />
              ))
            )}
          </div>
        )}

        {tab === "repair" && (
          <div>
            <p style={{ color: P.muted, fontSize: 13.5, lineHeight: 1.6, margin: "4px 2px 16px" }}>
              Falling short isn't the end of anything — it's owed work. Name it,
              make it good. This is the part most people skip. You don't.
            </p>
            <button onClick={() => setSheet({ kind: "repair" })} style={{ ...primaryBtn(false), marginTop: 2 }}>
              I dropped something
            </button>

            {open.length > 0 && (
              <>
                <SectionTitle>Owed a mend</SectionTitle>
                {open.map((r) => (
                  <div key={r.id} style={{
                    background: P.card, border: `1px solid ${P.border}`, borderLeft: `3px solid ${P.rose}`,
                    borderRadius: 14, padding: "14px 15px", marginBottom: 10,
                  }}>
                    <p style={{ margin: 0, fontSize: 13, color: P.muted, lineHeight: 1.5 }}>{r.what}</p>
                    <p style={{ margin: "7px 0 0", fontFamily: SERIF, fontSize: 15, lineHeight: 1.5, color: P.ink }}>
                      “{r.makeGood}”
                    </p>
                    <div style={{ display: "flex", gap: 10, marginTop: 11, alignItems: "center" }}>
                      <button onClick={() => { apply((s) => mendRepair(s, r.id)); toast("Mended — and kept."); }}
                        style={{
                          border: `1px solid ${P.sage}`, background: P.sageSoft, color: P.sage,
                          borderRadius: 999, padding: "8px 15px", fontSize: 13, fontWeight: 600,
                          cursor: "pointer", fontFamily: "inherit",
                        }}>
                        I made it right
                      </button>
                      <button onClick={() => apply((s) => removeRepair(s, r.id))}
                        style={{ ...ghostBtn, fontSize: 12, color: P.faint }}>let it go</button>
                    </div>
                  </div>
                ))}
              </>
            )}

            {mended.length > 0 && (
              <>
                <SectionTitle>Made right</SectionTitle>
                {mended.map((r) => (
                  <div key={r.id} style={{
                    background: P.card, border: `1px solid ${P.border}`, borderRadius: 14,
                    padding: "12px 15px", marginBottom: 9, opacity: 0.75,
                  }}>
                    <p style={{ margin: 0, fontFamily: SERIF, fontSize: 14, lineHeight: 1.5, color: P.ink }}>{r.makeGood}</p>
                    <p style={{ margin: "5px 0 0", fontSize: 11.5, color: P.sage }}>
                      made right {niceDate(r.mendedAt)}
                    </p>
                  </div>
                ))}
              </>
            )}
            {open.length === 0 && mended.length === 0 && (
              <EmptyNote>Nothing to repair. May it stay that way a while.</EmptyNote>
            )}
          </div>
        )}

        {tab === "ledger" && (
          <LedgerTab state={state} session={session} apply={apply} toast={toast}
            onWantAuth={() => setSkipAuth(false)} />
        )}
      </main>

      {/* FAB — take on a devoir, from anywhere */}
      {(tab === "today" || tab === "devoirs") && (
        <button onClick={() => setSheet({ kind: "devoir" })} aria-label="New devoir" style={{
          position: "fixed", right: 20, bottom: "calc(86px + env(safe-area-inset-bottom))",
          width: 56, height: 56, borderRadius: 18, border: "none", background: P.rose,
          boxShadow: "0 6px 18px rgba(168,87,81,0.35)", cursor: "pointer",
          display: "flex", alignItems: "center", justifyContent: "center", zIndex: 90,
        }}>
          <Ico d={ICONS.plus} color={P.card} size={24} width={2.2} />
        </button>
      )}

      {/* Bottom nav */}
      <nav style={{
        position: "fixed", left: 0, right: 0, bottom: 0, zIndex: 100,
        background: P.card, borderTop: `1px solid ${P.border}`,
        paddingBottom: "env(safe-area-inset-bottom)",
      }}>
        <div style={{ maxWidth: 560, margin: "0 auto", display: "flex" }}>
          {navItems.map((it) => (
            <button key={it.key} onClick={() => setTab(it.key)} style={{
              flex: 1, background: "none", border: "none", cursor: "pointer",
              padding: "10px 0 8px", display: "flex", flexDirection: "column",
              alignItems: "center", gap: 3, fontFamily: "inherit",
            }}>
              <Ico d={it.icon} color={tab === it.key ? P.rose : P.faint} size={21} width={tab === it.key ? 2 : 1.7} />
              <span style={{ fontSize: 10.5, color: tab === it.key ? P.rose : P.faint, fontWeight: tab === it.key ? 700 : 400 }}>
                {it.label}
              </span>
            </button>
          ))}
        </div>
      </nav>

      {/* Toast */}
      {toastMsg && (
        <div style={{
          position: "fixed", left: "50%", transform: "translateX(-50%)",
          bottom: "calc(96px + env(safe-area-inset-bottom))", zIndex: 130,
          background: P.ink, color: P.bg, borderRadius: 999, padding: "10px 18px",
          fontSize: 13.5, maxWidth: "86vw", boxShadow: "0 4px 14px rgba(54,39,32,0.3)",
        }}>{toastMsg}</div>
      )}

      {/* Sheets */}
      {sheet?.kind === "devoir" && (
        <DevoirSheet initial={sheet.initial} partnerWord={partnerWord}
          onClose={() => setSheet(null)}
          onSave={(vals) => {
            if (sheet.initial?.id) {
              apply((s) => editDevoir(s, sheet.initial.id, vals));
              toast("Kept the changes.");
            } else {
              apply((s) => addDevoir(s, vals));
              toast("Taken on.");
            }
            setSheet(null);
          }} />
      )}
      {sheet?.kind === "honor" && (
        <HonorSheet devoir={sheet.devoir}
          onClose={() => setSheet(null)}
          onHonor={(note) => {
            apply((s) => honorDevoir(s, sheet.devoir.id, note));
            setSheet(null);
            toast("Kept. It counts.");
          }} />
      )}
      {sheet?.kind === "repair" && (
        <RepairSheet initial={sheet.initial} devoirs={activeDevoirs}
          onClose={() => setSheet(null)}
          onStart={(vals) => {
            apply((s) => startRepair(s, vals));
            setSheet(null);
            setTab("repair");
            toast("Named. Now make it good.");
          }} />
      )}
      {sheet?.kind === "account" && session && (
        <AccountSheet email={session.user.email} syncState={syncState}
          onSyncNow={runFullSync}
          onSignOut={async () => { await supabase.auth.signOut(); setSheet(null); }}
          onClose={() => setSheet(null)} />
      )}
    </div>
  );
}
