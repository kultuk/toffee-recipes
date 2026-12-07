# Plan: recipes from users

Users sign in, write recipes on the site, and share them by link. The main page shows only
recipes the owner approves.

## Recipe states

| State | Who sees it | How it gets there |
|---|---|---|
| by link (default) | anyone with the link | the user saves it; live at once |
| waiting | same, plus the owner's approval list | the user taps "הצעה לעמוד הראשי" |
| public | everyone: main page and search | the owner approves it |
| hidden | nobody but the author and the owner | the owner hides it (reports, abuse) |

Editing a public recipe: the change is live at once on its link; the main page keeps the
approved version until the owner approves the change.

## Pages

- **Main page**: public recipes only, built at deploy time (fast, link previews, found by search engines).
  Approving a recipe triggers a rebuild.
- **By-link recipe page** `/r/?id=…`: drawn in the browser from Convex, with the full table, doubling,
  vegan toggle, cooking mode, cards, timers and share. Not indexed; ids are random.
- **Profile page** `/u/?id=…`: a user's display name and all their recipes that are not hidden.
  Public but reachable only by link; random id; not indexed.
- **המתכונים שלי**: the signed-in user's recipes with their state; edit, delete, copy link,
  suggest for the main page, copy profile link.
- **Editor**: step builder like the table: each step, then the ingredients it adds. Optional number
  for an amount so doubling works. Photos shrunk and stripped of metadata in the browser.
- **Admin** (owner only): waiting recipes (approve/reject), reports, hide.

## Stack

- Site stays static on GitHub Pages (Astro).
- Backend: Convex (database, login, photo storage, functions). Free plan, no card, no pausing found at sign-up.
- Login: Convex Auth with Google. Email links later, once the site has its own domain
  (the email sender needs a verified domain). No passkeys: they cannot move to another provider.
- Pages that need login are React islands (Convex Auth's client is React). Public pages use plain JS.

## Keeping a move away from Convex cheap

1. The site never calls Convex directly: everything goes through `src/lib/api.ts`.
2. Recipes keep the YAML shape (`title`, `tags`, `steps[]` with `do` and `add`, amounts as in `src/lib/scale.ts`).
3. Identity is the Google account's email, which any provider can match.
4. `npx convex export` downloads all data and photos.

## Stages

1. ✅ **Backend and by-link pages**: schema, recipe functions, Google login, editor, by-link recipe page
   with the full table and cooking mode.
2. ✅ **המתכונים שלי** and the profile page.
3. ✅ Suggest for the main page, admin approval page, rebuild on approve.
4. (Proposed to skip) Move the owner's YAML recipes into Convex. The main page already mixes YAML recipes with approved user recipes.
5. ✅ Report button, posting limits, privacy page, account deletion.
6. ✅ (asked for later) Users list on /admin/ with blocking.
7. ✅ (asked for later) 50 recipes per user, with requests for more; storage total on /admin/; nightly cleanup of unused photos.

What the owner still has to check, and the going-live steps: `TESTING.md`.

## Needs the owner

- Google Cloud: an OAuth client (free, no card). Steps given when stage 1 is ready to test.
- Production Convex deployment and its URL in the GitHub build, before going live.
