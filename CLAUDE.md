# המתכונים של טופי

Static recipe site (Astro), Hebrew and right-to-left. No backend. Only the owner publishes recipes.

## Commands
- `npm install`
- `npm run dev`
- `npm run build` (output in `dist/`)

## Layout
- `src/data/recipes/*.yaml`: one recipe per file (`title`, `added` date, `order`, `steps[]` with `do` and optional `add`). The main page lists newest `added` first (`order` breaks ties) and shows the date on each card.
- `src/components/RecipeTable.astro`: tabular layout. One instruction per column; each step cell spans
  every ingredient added so far, with one light-bordered empty cell
  per remaining row below. With a mouse the table drags sideways and shows a scrollbar that is always visible; when it is wider than the screen, arrow buttons above it (`#back`, `#fwd` in the recipe page) scroll it, which also covers Firefox, where the scrollbar can stay hidden.
- `astro.config.mjs`: `site` and `base` come from `GITHUB_REPOSITORY`. Prefix internal links with `import.meta.env.BASE_URL`.
- `.github/workflows/deploy.yml`: deploys to GitHub Pages on push to `main`.

## Amounts
An ingredient or step is a plain string (never scales) or `{qty, many, one?, half?, quarter?, at?}`
(`at` maps a page factor to fixed text, e.g. `0.5: 6 כפות חלב`);
see `src/lib/scale.ts`. The page dropdown offers 0.5, 1, 2, 3, 4, 5.

## Vegan version
A scalable amount may carry `vegan: {...}` (same fields). If any does, the recipe page shows a toggle.

## Share
Recipe pages have icon buttons for print and share. Share sends a PNG drawn by `src/lib/share.ts` (title, table with the current amounts, and the page address),
falling back to a download.

## Search and tags
Each recipe YAML has `tags`. The main page filters by one tag (`?tag=`) and by typed words
matched against title, tags and ingredients.

## Cooking mode
Script in `src/pages/recipes/[id].astro`: highlights one step and its ingredients, shows it in a
bottom bar (the instruction, then its new ingredients as a bulleted list), scrolls the table toward the top of the screen (as far as the page allows), and requests a screen wake lock.
The bar's full-screen button opens `#cards`: one card per step (new ingredients on top as a checklist, ticks kept until the page reloads; the instruction in bold in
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
The recipe table's frame is on `.frame`, outside the horizontal scroller, so it stays put when the table scrolls.

## Logo
`src/images/logo.png` (transparent, margins trimmed) and the site name come from `src/components/SiteHeader.astro`,
used on every page; on recipe pages both are one link to the main page. Recipe page order: header, centered title
and tags, photo, controls (quantity on the left), table. Headings are black (`--ink`).
`public/favicon.png` (64px) and `public/apple-touch-icon.png` (180px, cream background) are made from it.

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
