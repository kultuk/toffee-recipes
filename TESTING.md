# What to check (needs you signed in)

Things I could not test myself, because they need your Google login or your accounts.
The backend logic behind them is covered by automated tests (`npm test`, 32 tests): what's left is
how it looks and feels, and the parts that touch Google and GitHub.

Do them in the browser where you are signed in, with both servers running:

```bash
npm run dev
```

```bash
npm run dev:convex
```

Tick each box, and note anything odd next to it.

## Editor and your recipes

- [ ] `http://localhost:4321/edit/`: write a recipe with 2–3 steps, ingredients like "2 כוסות קמח" and "קורט מלח", and a photo. Save.
- [ ] The recipe page opens; ×2 doubles "2 כוסות קמח" but not "קורט מלח" or a time in a step.
- [ ] Cooking mode, full-screen cards and a timer work on it.
- [ ] On your phone, "מצב בישול" opens the cards in real full screen at once; the ✕ is on each card and moves with it, and leaves the bar under the table. On a computer the card is phone-sized in the middle, over the faded page, without real full screen.
- [ ] On the recipe page you see "עריכה" next to your name; edit the recipe, change the photo, save.
- [ ] "המתכונים שלי" (top left of every page) opens your page: the recipe is there with "בקישור בלבד". Tapping your name on a recipe opens the same page.
- [ ] "עריכת פרטים" on your page opens a small form: change your name and save; it shows on the recipe page and on your page. "ביטול" or Esc closes it without saving.
- [ ] "שיתוף הקישור לעמוד שלי": the link opens your page, "המתכונים של <your name>" under the logo. In a private window it shows only your recipes, without editing or states.
- [ ] Top left of every page: "המתכונים שלי", "ניהול" (only you) and "התנתקות". Sign out there, then "התחברות" signs you in with Google and brings you back to the same page.
- [ ] Tags in the editor: typing suggests tags already on the site; Enter or a tap adds one; a new word offers "הוספת תגית חדשה"; ✕ removes a tag.
- [ ] Ingredients with a unit and no number ("כף שמן", "כפית מלח", "פרוסת לחם", "חצי כוס סוכר") change with ×2 and ×½ ("2 כפות שמן", "חצי כף שמן"). A recipe you wrote before keeps the old behaviour until you edit and save it.

## Main page approval

- [ ] On your page, "הצעה לעמוד הראשי" on a recipe: it changes to "ממתין לאישור לעמוד הראשי", and the button to "ביטול ההצעה".
- [ ] "ניהול" (only you see it) opens `/admin/`; the recipe is under "ממתינים לאישור".
- [ ] Approve it. It moves to "בעמוד הראשי"; on your page it says "בעמוד הראשי".
- [ ] Tell me, so I rebuild locally and check the main page shows it, with "מתכון של <name>", its own page and its link preview.
- [ ] Edit the approved recipe: your page says the changes wait for approval; /admin/ lists it as "שינויים".
- [ ] Reject something with a reason: the author sees "לא אושר לעמוד הראשי: <reason>".
- [ ] Reject the changes to a recipe already on the main page: the author sees "השינויים האחרונים לא אושרו, ובעמוד הראשי נשארה הגרסה הקודמת" (with the reason, if you gave one). Editing it again removes that line.
- [ ] "הסתרה" on a recipe: its link shows "המתכון לא נמצא" to others (try in a private window), but you still see it, with a pink "המתכון מוסתר" line under the name. Opening it from /admin/ works too.

## Reports

- [ ] /admin/ shows a report "דיווח" on "ג'בטות (בדיקה)": I sent it while testing the report link. Try "סגירת הדיווח".
- [ ] On any user recipe, "דיווח על המתכון" at the bottom asks for a reason and then says "תודה, הדיווח נשלח".

## Users and blocking

- [ ] /admin/ → "משתמשים": you, the test user "בודק/ת", with emails, recipe counts and join dates. Names link to their pages.
- [ ] Block "בודק/ת": its recipe link and page show "לא נמצא" in a private window, but you still see both. Unblock: the recipe is back.
- [ ] (Optional, needs a second Google account) A blocked account can't sign in.

## Favourites

- [ ] Signed out, on one of your recipes (e.g. ג'בטות): tap the heart next to "הכפלה". A box says you need to sign in; "התחברות עם Google" signs you in and brings you back to the recipe with the heart filled red.
- [ ] Same on a user recipe (a `/r/?id=` link).
- [ ] Signed in, the heart adds and removes at once (red, on a white button); reload the page and it stays as you left it.
- [ ] Your page: under your recipes, "מתכונים מועדפים" shows both as cards, each with its author ("מתכון של טופי" on your recipes); "הסרה מהמועדפים" removes one.
- [ ] Your favourites are private at first (the line under "מתכונים מועדפים" says only you see them). Turn on "להציג את המתכונים המועדפים שלי" in "עריכת פרטים" and save: in a private window your page link now shows them too, without "הסרה מהמועדפים". Turn it off again and they disappear there.
- [ ] Cards (main page, your page, favourites) show a small heart with a number on the photo: how many people saved the recipe, private favourites included. Add a favourite and the number goes up (on your page at once, on the main page after a reload); a recipe nobody saved has no heart.
- [ ] Cancel the Google sign-in midway: you get the sign-in page with a button and "חזרה למתכון", not a loop.

## Recipe space and storage

Each user has room for 50 recipes. When it's full, they can ask for more, and each request you approve adds 50.

- [ ] Your page shows the number of your recipes under "+ מתכון חדש" (without the limit). When it's full, it says so with the request button.
- [ ] To see a full account without writing 50 recipes, tell me and I'll set the test user "בודק/ת" to full. Then in /admin/ → "משתמשים" (the tab shows the number of requests), check: "בקשות למקום נוסף", "אישור (עוד 50)" and "דחייה". In the users table the recipes column shows "X / 50".
- [ ] At the bottom of /admin/ → "משתמשים": the number of stored photos and their size. The free plan has 1 GB.
- (Automatic, nothing to check) Every night a cleanup deletes uploaded photos that no recipe uses, for example when someone left the editor without saving. It touches only photos older than a day.

## Your account

- [ ] At the bottom of your page: "מה נשמר עליך באתר" opens the privacy page; read it and tell me what to change.
- [ ] Don't try "מחיקת החשבון" on your own account unless you mean it: it deletes your recipes and makes you a new user (and no longer the site manager) next time you sign in. It's tested automatically.

## Decisions for you

- [ ] Limits: 10 new recipes at once, then 20 a day per user; 5 suggestions at once, then 10 a day. OK? (Reports: past 5 an hour for one recipe, or 100 an hour site-wide, extra reports are dropped quietly; the reader still sees "תודה".)
- [ ] Stage 4 in `PLAN.md` (moving your own YAML recipes into the database) is not done. I suggest skipping it: your recipes keep working as they are, and the main page already mixes yours with approved user recipes. Do you want it anyway?

# Production (live since 2026-12-16)

- Convex production deployment `ideal-caiman-338`, Europe (Ireland), on the free plan (hard limits, never billed; keep the team on Free, not Starter). Dashboard: https://dashboard.convex.dev/d/ideal-caiman-338
- Env on production: `AUTH_GOOGLE_CLIENT_ID`, `AUTH_GOOGLE_CLIENT_SECRET` (same Google client as dev), `SITE_ORIGINS=https://kultuk.github.io`, `GITHUB_TOKEN`.
- Google client redirect URIs: the dev one and `https://ideal-caiman-338.eu-west-1.convex.site/oauth/google/callback`.
- GitHub repository variable `CONVEX_URL=https://ideal-caiman-338.eu-west-1.convex.cloud`.
- `GITHUB_TOKEN` is a fine-grained token (kultuk/toffee-recipes only, "Actions: Read and write") with an expiry. When it expires, approved recipes reach the main page only at the next publish: make a new one at https://github.com/settings/personal-access-tokens/new and run, from a terminal outside this app, `npx convex env set --prod GITHUB_TOKEN <token>`.
- Push Convex code to production with `npx convex deploy`; the site itself publishes on push to `main`.
- The owner's account is the manager (`npx convex run --prod users:setAdmin '{"profileId":"…"}'`).
- Your recipes and the test user on the development database stay there; production started empty.
- Not checked yet: the automatic rebuild after the first approval (a new run should appear at https://github.com/kultuk/toffee-recipes/actions).
