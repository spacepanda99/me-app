# Me App

Mike's private personal app, an installable web app (PWA) hosted on GitHub Pages.

- **Live:** https://spacepanda99.github.io/me-app/ (open it in Chrome, then use ⋮ → Cast, save and share → Install page as app)
- **Login:** Google sign-in through Firebase Auth (project `skillsprouts-f2787`, shared with ProfilePilot).
- **Security:** this repo and the page are public; the data is not. Everything lives under Firestore `meapp/**`, and the rule for it (in the ProfilePilot repo's `firestore.rules`) lets only the owner's verified Google account read or write. Any other account is refused and signed out. Don't put secrets in this repo.
- **Sign-in domain:** `spacepanda99.github.io` is on the Firebase Auth authorized-domains list.
- **Icon:** the anime portrait from `C:\Mikes Stuff\AnimePortrait\out\mike.png` (`icons/`).

## Tabs
- **Claude Skills:** a list of skills (name, what it does, where it lives, tags, notes), stored in `meapp/main/skills`.

## Adding a tab
Add a button in the `.tabs` nav and a `<section class="panel">` in `index.html`, then its logic in `app.js`. Keep data under `meapp/` so the owner-only rule covers it. Bump `CACHE` in `sw.js` when you change files.
