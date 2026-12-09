// App configuration. This is the only file you should need to edit to deploy.
//
// backend: 'local'    → everything stays in this browser (localStorage). Great for trying it out.
//          'firebase' → shared groups with friends via Firebase Auth + Firestore.
//          'auto'     → 'firebase' if a Firebase config is filled in below, else 'local'.
//
// Later, a self-hosted backend can be added as another adapter in src/data/ without
// touching the UI (see src/data/README.md for the contract).
export const config = {
  backend: 'auto',
  firebaseSdkVersion: '13.5.0',
  // Paste the web app config from Firebase console → Project settings → Your apps.
  // These values are not secrets; access is enforced by firestore.rules.
  firebase: {
    apiKey: 'AIzaSyDKcarhX9adqA9-DcAG2aY8xtpjPu4B1a4',
    authDomain: 'splitapp-5a91b.firebaseapp.com',
    projectId: 'splitapp-5a91b',
    storageBucket: 'splitapp-5a91b.firebasestorage.app',
    messagingSenderId: '799976800002',
    appId: '1:799976800002:web:92136581db5d5763734c1b',
  },
};
