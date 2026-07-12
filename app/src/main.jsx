import React from "react";
import { createRoot } from "react-dom/client";
import App from "./App.jsx";

createRoot(document.getElementById("root")).render(<App />);

// Offline shell — the family ritual (Read Later → Mutoscope). The app is
// text-only and local-first, so the shell is all we cache; sync talks to
// Supabase over the network when it's configured.
if ("serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("./sw.js").catch(() => {});
  });
}
