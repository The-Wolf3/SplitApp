# SplitApp

Split shared costs with friends: trips, apartments, dinner clubs. Static web app (no build
step) with a swappable backend.

## What it does
- **Groups** (a trip or a category) with any number of people. People can be added by name
  before they have an account, then claim their spot when they join.
- **Secure sharing**: sign in with Google or email + password. A group is readable only by
  its members (enforced server-side in `firestore.rules`). Friends join with an 8-character
  invite code or link.
- **Expenses** with a name, amount, date, category, who paid (one or several people) and a
  split that defaults to **equal**. Switch to **By %** (prefilled with equal percentages),
  **By amount** or **By shares**. Rounding is exact to the cent.
- **Balances**: who's up and who's down, plus the payments needed to settle. "Simplify
  debts" (on by default) gives the fewest payments; turn it off to pay people back directly.
- **Pay in one tap**: a **Venmo** button opens Venmo with the recipient and exact amount
  filled in (uses their Venmo username, or their phone number as a fallback). **Zelle** has
  no public pre-fill link, so the button copies the recipient's phone/email and shows the
  amount to paste into your bank app. **Mark paid** records the settle-up.
- **Email**: "Email all" opens your mail app with the full who-owes-whom summary; each
  person also has their own email with just their amount and pay links.
- **Export / import** all your data as JSON (account menu), for backups and moving servers.
- Works offline-ish (Firestore cache), installable on a phone home screen, dark mode.

## Run it locally
Any static file server works:
```
python3 -m http.server 8080   # then open http://localhost:8080
npm test                      # money/split/balance logic tests (Node 20+)
```
With no Firebase config, the app runs in **local mode** (data stays in that browser).

## Set up Firebase (shared mode)
1. In the [Firebase console](https://console.firebase.google.com/), create a project.
2. **Build → Authentication → Sign-in method**: enable **Google** and **Email/Password**.
   Under **Settings → Authorized domains**, add your GitHub Pages domain
   (e.g. `yourname.github.io`).
3. **Build → Firestore Database**: create a database (production mode).
4. Deploy the security rules: `npx firebase-tools deploy --only firestore:rules --project <id>`
   (or paste `firestore.rules` into the console's Rules tab and publish).
5. **Project settings → Your apps → Web app**: copy the config object into
   `src/config.js` → `firebase: { ... }`. These keys are public by design; the rules are what
   protect the data.

## Deploy to GitHub Pages
Push this folder to a repo, then **Settings → Pages → Deploy from a branch → main / (root)**.
No build step.

## Moving to a home server later
The UI only talks to the backend through the contract in `src/data/README.md`.
`src/data/local.js` and `src/data/firebase.js` are the two implementations today. To
self-host, add `src/data/server.js` (e.g. a small REST + WebSocket API on your server),
register it in `src/data/index.js`, then move data across with Export → Import.

## Layout
```
index.html, styles.css      app shell
src/config.js               the one file to edit when deploying
src/core/                   pure money logic (cents, splits, balances, debt simplification)
src/data/                   backends (local, firebase) + the contract they implement
src/ui/                     views, dialogs, payment/email links
firestore.rules             server-side access control
test/                       node:test unit tests for src/core
```
