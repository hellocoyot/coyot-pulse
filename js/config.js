// ─────────────────────────────────────────────────────────────────────────────
// Coyot Pulse · backend configuration
//
// When the site is served by the Coyot Pulse server (server/server.mjs — the AIC
// deployment), the server replaces this file with BACKEND = 'server' automatically.
// Nothing to edit for that setup.
//
// Opened any other way (GitHub Pages, a plain static server), the app runs in
// DEMO MODE: data stays in this browser only — handy for trying things out.
//
// Optional: fill FIREBASE_CONFIG and set BACKEND = 'firebase' to use Firebase instead.
// ─────────────────────────────────────────────────────────────────────────────
export const BACKEND = 'demo';

export const FIREBASE_CONFIG = {
  apiKey: '',
  authDomain: '',
  projectId: '',
  appId: ''
};
