'use strict';
// Signing in and the account's documents, through Firebase (project in js/firebase-config.js).
// Firebase is only loaded when someone uses Sign in, so offline play never needs the internet.
// Passwords go straight to Firebase: the game never keeps, shows or logs them.

const FIREBASE_SDK = 'https://www.gstatic.com/firebasejs/13.5.1/';

const CLOUD_MESSAGES = {
  'auth/invalid-credential': 'Wrong email or password.',
  'auth/wrong-password': 'Wrong email or password.',
  'auth/user-not-found': 'Wrong email or password.',
  'auth/email-already-in-use': 'That email already has an account. Sign in instead.',
  'auth/weak-password': 'Use at least 6 characters.',
  'auth/missing-password': 'Use at least 6 characters.',
  'auth/invalid-email': 'That is not an email address.',
  'auth/missing-email': 'That is not an email address.',
  'auth/network-request-failed': 'No internet. You can still play offline.',
  'filz/load-failed': 'No internet. You can still play offline.',
  'auth/unauthorized-domain': "Sign-in works from the game's web address, not from a file.",
  'auth/operation-not-supported-in-this-environment': "Sign-in works from the game's web address, not from a file.",
  'auth/too-many-requests': 'Too many tries. Wait a minute, then try again.',
  'auth/popup-closed-by-user': '',
  'auth/cancelled-popup-request': '',
};

const Cloud = {
  ready: false,
  user: null,       // { uid, email, name } while signed in
  lastError: null,
  sdk: null,
  auth: null,
  db: null,
  loading: null,
  listeners: [],

  // Loads Firebase once; true when it is ready. Waits for Firebase to say who (if anyone) is signed in.
  init() {
    if (this.loading) return this.loading;
    this.loading = (async () => {
      try {
        if (location.protocol === 'file:') throw { code: 'auth/unauthorized-domain' };
        const [app, auth, fs] = await Promise.all(
          ['firebase-app.js', 'firebase-auth.js', 'firebase-firestore.js'].map(f => import(FIREBASE_SDK + f)));
        this.sdk = { app, auth, fs };
        const fb = app.initializeApp(FIREBASE_CONFIG);
        this.auth = auth.getAuth(fb);
        this.db = fs.getFirestore(fb);
        try { await auth.getRedirectResult(this.auth); } catch { /* back from Google without signing in */ }
        await new Promise(resolve => {
          let first = true;
          auth.onAuthStateChanged(this.auth, u => {
            this.user = this.who(u);
            if (first) {
              first = false;
              resolve();
            } else this.listeners.forEach(fn => fn(this.user));
          });
        });
        this.ready = true;
        return true;
      } catch (e) {
        this.lastError = e && e.code ? e : { code: 'filz/load-failed' };
        this.loading = null; // try again next time
        return false;
      }
    })();
    return this.loading;
  },

  who(u) { return u ? { uid: u.uid, email: u.email || '', name: u.displayName || '' } : null; },

  // fn(user or null) each time someone signs in or out after init.
  onUser(fn) { this.listeners.push(fn); },

  // Each sign-in gives back who signed in: { uid, email, name }.
  async signInEmail(email, password) {
    const cred = await this.sdk.auth.signInWithEmailAndPassword(this.auth, email.trim(), password);
    return (this.user = this.who(cred.user));
  },

  async createAccount(email, password) {
    const cred = await this.sdk.auth.createUserWithEmailAndPassword(this.auth, email.trim(), password);
    return (this.user = this.who(cred.user));
  },

  // Google in a popup; where popups are blocked, the whole page goes to Google and comes back
  // (beforeLeave runs first, so the game knows to sign you in when it loads again).
  async signInGoogle(beforeLeave) {
    const { GoogleAuthProvider, signInWithPopup, signInWithRedirect } = this.sdk.auth;
    const provider = new GoogleAuthProvider();
    try {
      const cred = await signInWithPopup(this.auth, provider);
      return (this.user = this.who(cred.user));
    } catch (e) {
      if (!e || e.code !== 'auth/popup-blocked') throw e;
      if (beforeLeave) beforeLeave();
      await signInWithRedirect(this.auth, provider);
      return new Promise(() => {}); // the page is leaving
    }
  },

  async signOut() {
    if (this.auth) await this.sdk.auth.signOut(this.auth);
    this.user = null;
  },

  async resetPassword(email) {
    await this.sdk.auth.sendPasswordResetEmail(this.auth, email.trim());
  },

  async getDoc(path) {
    const { doc, getDoc } = this.sdk.fs;
    const snap = await getDoc(doc(this.db, path));
    return snap.exists() ? snap.data() : null;
  },

  async setDoc(path, obj) {
    const { doc, setDoc } = this.sdk.fs;
    await setDoc(doc(this.db, path), obj);
  },

  async deleteDoc(path) {
    const { doc, deleteDoc } = this.sdk.fs;
    await deleteDoc(doc(this.db, path));
  },

  // What to tell the player about a failed sign-in ('' means say nothing).
  message(err) {
    if (location.protocol === 'file:') return CLOUD_MESSAGES['auth/unauthorized-domain'];
    const code = err && err.code;
    return code in CLOUD_MESSAGES ? CLOUD_MESSAGES[code] : 'Sign-in failed. Try again.';
  },

  // Checked before asking Firebase, so an empty or broken address never leaves the game.
  checkEmail(email) {
    return /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test((email || '').trim()) ? '' : CLOUD_MESSAGES['auth/invalid-email'];
  },
};
