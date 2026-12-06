// ─────────────────────────────────────────────────────────────────────────────
// Coyot Pulse · Firebase configuration
//
// Paste the config from Firebase Console → Project settings → Your apps → Web app.
// These values are NOT secrets (every Firebase web app ships them to the browser);
// access is protected by firestore.rules.
//
// While apiKey still says "YOUR_API_KEY", the app runs in DEMO MODE: everything is
// stored in this browser only (great for trying it out — open host + player in two tabs).
// ─────────────────────────────────────────────────────────────────────────────
export const FIREBASE_CONFIG = {
  apiKey: 'YOUR_API_KEY',
  authDomain: 'YOUR_PROJECT.firebaseapp.com',
  projectId: 'YOUR_PROJECT',
  storageBucket: 'YOUR_PROJECT.appspot.com',
  messagingSenderId: '',
  appId: ''
};
