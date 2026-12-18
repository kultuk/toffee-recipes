# המתכונים של טופי

Static recipe site (Astro), Hebrew and right-to-left. The owner's recipes are YAML files; user recipes
(see `PLAN.md`) live in Convex. Live since 2026-12-16.

## Commands
- `npm install`
- `npm run dev`
- `npm run build` (output in `dist/`)
- `npm run dev:convex` (Convex backend; keep it running while working on `convex/`)

## Layout
- `src/data/recipes/*.yaml`: one recipe per file (`title`, `added` date, `order`, `steps[]` with `do` and optional `add`). The main page lists newest `added` first (`order` breaks ties) and shows the date on each card.
- `src/lib/table.ts` (`tableHtml`, drawn by `src/components/RecipeTable.astro` and by user recipe pages; styles in `src/styles/table.css`): tabular layout. One instruction per column; each step cell spans
  every ingredient added so far (steps before any ingredient get a row of their own, labelled "לפני שמתחילים", above the first ingredient; the other steps start at the first ingredient, under a blank cell), with one light-bordered empty cell
  per remaining row below. On recipe pages the steps' heading row stays under the small header bar while a long table scrolls by (`stickyHead`, a transform, since the sideways scroller stops CSS sticky). With a mouse the table drags sideways and shows a scrollbar that is always visible, below it and a second one above it (`topScrollbar` in `table.ts`, kept in step); when it is wider than the screen, arrow buttons above it (`#back`, `#fwd` in the recipe page's `.hint` row, on the left; the variant picker is on its right) scroll it, which also covers Firefox, where the scrollbar can stay hidden.
- `astro.config.mjs`: `site` and `base` come from `GITHUB_REPOSITORY`. Prefix internal links with `import.meta.env.BASE_URL`.
- `.github/workflows/deploy.yml`: deploys to GitHub Pages on push to `main`.

## Amounts
An ingredient or step is a plain string (never scales) or `{qty, many, one?, half?, quarter?, at?}`
(`at` maps a page factor to fixed text, e.g. `0.5: 6 כפות חלב`);
see `src/lib/scale.ts`. The page dropdown offers 0.5, 1, 2, 3, 4, 5.

## Variants
A recipe may have variants (`src/lib/variants.ts`): "טבעוני", or "פשטידת בצל" from "פשטידת חצילים". The recipe page's
"גרסה" picker (`#variant`, unlabelled, in the row above the table, one at a time, kept in `?v=`) draws the table again from `#recipe-data`; cooking mode, the shared link
and print follow it. Stored one entry per step with only what changes (`do`, `swap` by ingredient index or null to
remove, `extra`), in the YAML files and pastes as a `variants:` block after the steps (`name`, `title?`, `replace`,
`remove`, `add`, keyed by a line's text, or `"<step instruction or number> / <text>"` for one step; `base:` names the
base recipe, default "רגיל"). `readVariants`/`variantsYaml` convert, with Hebrew errors and a "did you mean". An
amount's old `vegan: {...}` is still read as a "טבעוני" variant (`variantsOf`); harira uses the new block.
Editor: a tab per variant (`VariantTab` in `Editor.tsx`), each base line beside its replacement. Backend: `variants`
and `baseName` on recipes and `published` (`cleanVariants`); saves from older pages keep them while they fit.

## Share
Recipe pages have icon buttons for print and share. Share sends the page's link (`location.href`, so it keeps the
chosen variant `?v=`) through the phone's share sheet, or copies it and says "הקישור הועתק" (`shareLink` in
`src/lib/api.ts`). `src/lib/share.ts` (`shareRecipe`: a PNG of the title, the table with the current amounts and the
address) is kept but unused, in case the picture comes back.

## Search and tags
Each recipe YAML has `tags`. The main page filters by tags (`?tag=a&tag=b`: a recipe needs all of them) and by
typed words matched against title, tags and ingredients. Tag buttons: the 5 most used (by recipes the reader can see
there), the chosen ones, and "עוד תגיות" for all of them. A signed-in reader's own recipes, other users' ones they
favourite and those of users they have a heart on (`recipes.personal`, cards from `<template id="personal">`) count
in the buttons and show only in a search (typed words or chosen tags); other users' recipes appear only if approved for the main page.

## Phone view
Below 48rem, recipe lists (main page, user pages, favourites) have a switch (`src/components/ViewSwitch.astro`,
`src/islands/ViewSwitch.tsx`, logic and icons in `src/lib/view.ts`): one card per row, or 3 per row with photo
(square) and name only (no counts, tags, date or card buttons; status stays). Kept in localStorage `toffee.view` and
set as `html.view-grid` by an inline script in `Base.astro` before drawing. Styles: `index.astro` (main page) and
`src/styles/view.css` (user pages' `.recipe-cards`). Wide screens ignore it.

## Cooking mode
Script in `src/pages/recipes/[id].astro`: highlights one step and its ingredients, shows it in a
bottom bar (the instruction, then its new ingredients as a bulleted list), scrolls the table toward the top of the screen (as far as the page allows), and requests a screen wake lock.
Starting cooking mode opens `#cards` at once (closing them leaves the bar; its full-screen button reopens them); each card has its own ✕. On wide screens (48rem+) the card is 36rem×44rem at most, centered over the faded page, without real full screen (phones get real full screen). One card per step (new ingredients on top as a checklist, ticks kept until the page reloads; the instruction in bold in
the middle, "שלב x מתוך n" at the bottom) in a right-to-left scroll-snap track, so a swipe changes cards. Tapping the
card's left third goes to the next step, the right third to the previous one; arrow keys and Esc work too.
Steps whose text names a time ("15 דקות", "דקה", "חצי שעה", "שעתיים"…) get a start/stop/reset timer on their full-screen
card only (`src/lib/timer.ts`); one timer per step, it beeps and vibrates at zero.

## Fonts
Headings (and the share image title) use 'Toffee', the owner's handwriting font (`src/fonts/Toffee-Regular.woff2`,
declared in `src/styles/fonts.css`). It has Hebrew, digits and punctuation only; other characters fall back to Amatic SC.

## Ink borders
Frames look like comic panels: add class `ink` (`src/layouts/Base.astro`). Its `::after` draws a thick black
border bent by the SVG filter `#wobble` (feTurbulence + feDisplacementMap), so content inside is not distorted.
Dropdowns can't draw `::after`, so wrap each `<select>` in `<span class="select ink">` (styles in `Base.astro`).
The recipe table's frame is on `.frame`, outside the horizontal scroller, so it stays put when the table scrolls.

## Logo
`src/images/logo.png` (transparent, margins trimmed) and the site name come from `src/components/SiteHeader.astro`,
used on every page; scrolling down, the big logo and site name shrink (scroll-linked, in the header's script) into a
small fixed bar (`.mini`: small logo, site name, and on recipe pages the
recipe's name, following the h1; a name that doesn't fit beside the site name goes to its own line and wraps, never "…")
at the top (so a recipe's name, and a variant's, is at most `MAX_TITLE` = 45 characters, in `convex/validators.ts`:
two lines in the bar on a narrow phone); its height is kept in `--mini-h`, which the table's `scroll-margin-top` uses to stay clear of it; on recipe pages both are one link to the main page. Recipe page order: header, centered title
and tags, photo, controls (quantity on the left), table. Headings are black (`--ink`).
`public/favicon.png` (64px) and `public/apple-touch-icon.png` (180px, cream background) are made from it.
Home-screen app: `public/manifest.webmanifest` (relative `start_url`/`scope`/icons, so it works under the GitHub base
path; standalone, cream `#fbf6ee`), linked with the iOS meta tags in `Base.astro`. Icons `public/icon-192.png`,
`icon-512.png` and `icon-maskable-512.png` (logo smaller, for Android's round crop), made from the logo with sharp.
Offline: `src/offline/integration.mjs` writes `dist/sw.js` after each build (`src/offline/sw.js` with BASE, a
VERSION hash of the files and the worker, and FILES: every built file but `og/`). It saves them all at install;
pages are network-first (4 s, then this build's saved copy, `?…` ignored), site files saved-first, public Convex
queries (`/api/query` without a login) network-first with the last answer kept, Convex photos saved once seen.
Registered in `Base.astro` in production builds only (not `npm run dev`; test with `npm run build` and the
`preview` launch config). `#offline` in `Base.astro` shows when the device is offline. Each build has a BUILD id
(`<meta name="build">` in every page, and in the worker); when a newer worker takes over an open page, `#new-version`
offers "רענון" (never reloads by itself, so cooking mode isn't cut). Backend changes should keep working for pages
from the previous build, which can stay open for days in an installed app.

## Link previews
`src/lib/og.ts` draws og:image files at build time (`src/pages/og/[id].jpg.ts`, `og/site.jpg`), 1200×630:
the recipe photo with the logo bottom right and the recipe name on an ink-bordered label beside it; without a photo,
the logo with the site name (and the recipe name) under it. Text is drawn with opentype.js from
`src/fonts/Toffee-Regular.ttf`; Hebrew is reordered by hand, and paths are serialized by our own `pathData`
(opentype.js's `toPathData` can emit NaN). Base.astro sets the og/twitter tags; URLs are absolute only in the GitHub build.

## Photos
Put a photo in `src/images/` and add `image: ../../images/<file>.jpg` to the recipe YAML.
Cards without a photo show a colored placeholder.

## Source and status
- The first 3 recipes were copied from the owner's Google Sheet "מתכונים" (no automatic sync); ג'בטות was sent in chat.
- Checked at phone width in headless Chromium only, not on a real device.
- Deployed to GitHub Pages: repo kultuk/toffee-recipes, site https://kultuk.github.io/toffee-recipes/

## User recipes (Convex)
Plan and stages: `PLAN.md`. Read `convex/_generated/ai/guidelines.md` before writing Convex code.
- `convex/`: schema (`users`, `recipes` with random `slug` and `status` link/waiting/public/hidden), `recipes.ts`
  (get, mine, profile, save, remove), `photos.ts` (`upload`: the only way photos come in, checked for size and real JPEG/PNG/WebP bytes before storing; no upload URLs), `users.ts`, `auth.ts` (Convex Auth, Google only).
- The site reaches Convex only through `src/lib/api.ts` (public pages; when the public answer is "not found"
  and the reader is signed in, it asks again with the login read from Convex Auth's localStorage session,
  so authors and the owner see hidden recipes and blocked users' pages) and `src/islands/backend.tsx`
  (React islands with login), so a move to another backend rewrites those two files and `convex/`.
- `src/components/RecipeBody.astro` + `src/lib/recipePage.ts` (`initRecipePage`) serve both the built recipe
  pages and `/r/?id=` (a user recipe drawn in the browser). `/edit/` is the editor (`src/islands/Editor.tsx`);
  an ingredient starting with a number doubles, an instruction never does.
- Quick entry: `/format/` describes the paste format (title, tags, steps with `do`/`add`, ingredients as plain lines)
  and gives a prompt to copy into any AI chat (`src/lib/recipePrompt.ts`, includes the tag list). The editor has two
  modes (tabs): "טופס" and "למתקדמים: הדבקה" (`Advanced` in `Editor.tsx`), which replaces the title, tags and steps
  with one YAML box (copy-prompt button, table preview with a quantity picker; the photo stays). Each switch carries the
  recipe over: form → YAML with `toYaml` (plain lines; a full amount object only when it holds more, e.g. vegan),
  YAML → form with `src/lib/importRecipe.ts` (YAML or JSON, a ```yaml block, lost indentation, the owner's amount
  objects). Saving works from either mode. Both modes show the table preview (`TablePreview`) under the steps.
- `/u/?id=` (`src/islands/UserPage.tsx`): a user's page, by link only: name and recipes that aren't hidden. For the
  user themself it is also where they manage everything (a row of icon buttons under the name: new recipe, "עריכת פרטים" (pencil), share the page; recipes with state, editing, suggesting, share link, "עריכת פרטים"
  (a `<dialog>` with name and the favourites-public switch, saved by `users.saveSettings`; put later settings there),
  favourites, recipe space, account deletion); `/u/` alone is the signed-in user's own page. There is no `/my/`.
  Cards: `src/styles/cards.css`.
- Header (`src/components/SiteHeader.astro`), top left: "המתכונים שלי" (own page), "ניהול" (admins), "התנתקות"
  (`signOut` in `src/lib/api.ts`), or "התחברות" (`/signin/?back=`, `src/islands/FavoriteSignIn.tsx`). It reads
  hints the islands keep in localStorage (`toffee.profileId`, `toffee.admin`); the backend still decides.
- Tags: user recipes may only use the fixed list in `convex/tags.ts` (`TAG_GROUPS`, `TAGS`; `recipes.save` refuses
  others). Editor: `src/islands/TagInput.tsx` (chips, picks from the list by group; no new tags).
  Ingredient lines are read by `src/lib/amountText.ts`: a number, or a unit word without one ("כף שמן",
  "חצי כוס"), makes a scalable amount with forms for 1, ½ and ¼.
- Main page: "הצעה לעמוד הראשי" sets `waiting`; the owner (`users.admin`, set with `npx convex run users:setAdmin`)
  approves on `/admin/` (`src/islands/Admin.tsx`, `convex/admin.ts`). An admin's own recipes skip that: every save
  (new or edit, unless hidden) publishes at once (`publishNow` in `convex/recipes.ts`), and their button says "העלאה". Approving copies the recipe to `published`
  and runs the deploy workflow (`convex/rebuild.ts`, needs `GITHUB_TOKEN` on the deployment). Edits to a public
  recipe set `changed` and wait for approval; the main page keeps `published`. The build reads approved recipes
  with `getPublished()` (`src/lib/api.ts`) for the main page, `/recipes/<slug>/` and `og/<slug>.jpg`.
- Photos: `dropImage` keeps a photo while the live or the published version uses it. `save` takes only
  JPEG/PNG/WebP, and refuses a photo another recipe uses.
- `users.recipeCount` is kept by `save` and `deleteRecipe`; `npx convex run users:recount` recounts everyone.
- Reports (`convex/reports.ts`, anyone may send; reporter not stored), limits (`convex/limits.ts`, rate limiter
  component), account deletion (`users.deleteAccount`), blocking (`admin.block`: signs out, hides recipes and page,
  takes them off the main page; `currentUser` treats a blocked user as signed out). `/privacy/` is linked in the footer.
- Against many accounts: site-wide daily limits in `convex/limits.ts` (`siteNewUser` 20 in `users.createUser`,
  `siteNewRecipe` 100, `siteUpload` 200; admins aren't held), shown on /admin/ when used up (`admin.siteLimits`);
  the sign-in page shows the backend's `ConvexError` text (`errorMessage` in `src/islands/SignIn.tsx`). Photos at most
  `MAX_PHOTO_BYTES` (`convex/photo.ts`, 1.5 MB, checked in `photos.upload` before storing; the editor shrinks to fit). `admin.deleteUserRecipes` deletes all of a
  user's recipes, photos and favourites and blocks them (button in /admin/ → משתמשים).
- The UI calls the owner "מנהלי האתר" (neutral). Backend tests: `npm test` (`convex/recipes.test.ts`, convex-test
  with real sessions via `@convex-dev/auth/test`). Owner's checklist and going-live steps: `TESTING.md`.
- Recipe space: 10 recipes for a new user (`users.recipeQuota`, default `RECIPE_QUOTA_START` in `convex/users.ts`;
  admins 1000).
  When it's full, `users.requestSpace` sets `spaceRequestedAt`; the owner answers on /admin/ → משתמשים
  (`admin.answerSpaceRequest`; each approval adds 50). `admin.storage` totals the stored files.
- `convex/crons.ts`: nightly `cleanup.unusedUploads` deletes stored files over a day old that no recipe
  (live or published version) uses.
- Favourites (`convex/favorites.ts`, table `favorites`: user + recipe id, the owner's YAML id or a user
  recipe's slug): heart `#fav` next to the quantity picker on every recipe page (`src/lib/favorite.ts`).
  Signed out, it asks to sign in and links to `/signin/?fav=&back=` (`src/islands/FavoriteSignIn.tsx`),
  which starts Google sign-in, adds the favourite and goes back. the user's page lists them, and shows them to anyone
  with the link only if `users.favoritesPublic` (off by default; `favorites.of`, read-only; empty for a blocked user unless an admin looks); the owner's recipes
  come from the page (`OwnRecipe`, built from YAML; their cards say "מתכון של טופי"), user recipes from the backend
  (with their author's name). Any visible recipe can be a favourite, including other users' and one's own.
- Every recipe card (main page, user pages, favourites) has a heart with how many users favourite it, private
  favourites too, on the photo's top left; none at 0. Table `favoriteCounts` (kept by `favorites.set`, `deleteRecipe`,
  `deleteAccount`; `npx convex run favorites:recount` rebuilds it), read with `favorites.counts`; markup in
  `src/lib/favCount.ts` (main page script) and `FavCount` in `UserPage.tsx`.
- Favourite users ("בשלנים שאהבתי", `convex/cooks.ts`, table `favoriteUsers`, count `users.hearts`): a heart on
  another user's page (`CookHeart` in `UserPage.tsx`; the count is public, who gave it is not), the list on one's own
  page (`MyCooks`), and on theirs for others if `favoritesPublic` (`cooks.of`). Their recipes that aren't hidden join
  `recipes.personal` (`cook: true`, with `ingredients` for the search), so the main page's search, by words or tags,
  covers the main page, the reader's own and favourite recipes and their favourite users' recipes at once; without a
  search only the main page's show. `deleteUserContent` drops hearts both ways; `npx convex run cooks:recount`.
- Push notifications (`convex/push.ts`, sent by `convex/pushSend.ts` with `web-push` in Node; table `pushSubscriptions`,
  one row per device, for the user signed in when it agreed). The owner's devices (`users.admin`, index `by_admin`) hear
  of new recipes and changes waiting for approval, reports and space requests; authors hear approvals, rejections (with
  the reason) and space answers; nobody of their own action (`notify(..., except)`). The service worker shows them
  (`push`, `notificationclick` in `src/offline/sw.js`; `path` is under the site's base). Browser side: `usePush` in
  `backend.tsx`, `src/islands/Push.tsx`: `PushSwitch` in "עריכת פרטים" and on /admin/, `PushAsk` on the user's page
  while a recipe waits for approval (answered once per device, `toffee.pushAsked`). Permission is asked only on a click.
  An iPhone in Safari gets the "add to home screen" hint instead. Signing out unsubscribes the device. Needs
  `VAPID_PUBLIC_KEY`/`VAPID_PRIVATE_KEY` on the deployment (`npx web-push generate-vapid-keys`); without them it only
  logs. Works only in production builds (the worker isn't registered in `npm run dev`); the browser pane blocks
  notifications, so test delivery in Chrome with a fresh profile.
- `CONVEX_URL` comes from `.env.local` locally (see `astro.config.mjs`); the GitHub build needs it set.
- The deploy workflow reads `CONVEX_URL` from the repository variable `vars.CONVEX_URL`.
- Deployments, their env variables and production setup: `PRIVATE.md` (local, gitignored; the repository
  is public, so keep such details out of committed files).

<!-- convex-ai-start -->

This project uses [Convex](https://convex.dev) as its backend.

When working on Convex code, **always read
`convex/_generated/ai/guidelines.md` first** for important guidelines on
how to correctly use Convex APIs and patterns. The file contains rules that
override what you may have learned about Convex from training data.

Convex agent skills for common tasks can be installed by running
`npx convex ai-files install`.

<!-- convex-ai-end -->
