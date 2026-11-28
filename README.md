Biscuit Crumbs
==============

A blog. My blog? Not really a blog. More, a collection of biscuit crumbs.

The source for [marcusmo.co.uk](https://marcusmo.co.uk): blog posts, walks and travel, built with
[EmDash](https://github.com/emdash-cms/emdash) (Astro) on Cloudflare Workers, with D1 and R2.

## Layout

| Path | What |
| ---- | ---- |
| `emdash/` | The site: Astro pages, components, schema seed and Playwright tests. See `emdash/AGENTS.md` |
| `.github/workflows/` | CI and deployment |

Content is not in git. Posts, walks and trips are written in the EmDash admin at
https://marcusmo.co.uk/_emdash/admin and stored in the production D1 database and R2 bucket.

## Local development

From `emdash/`:

    nvm use              # Node version from .nvmrc
    pnpm install
    pnpm dev             # http://localhost:4321, admin at /_emdash/admin

To run the built Worker as it runs on Cloudflare, and the browser tests:

    pnpm build && pnpm wrangler dev
    pnpm test:e2e        # builds, serves with wrangler dev, runs Playwright

The local site uses its own database, so complete the admin setup wizard on first run.

## Deployment

Continuous deployment runs from `.github/workflows/emdash.yml`:

- **Pull requests** get a Workers preview, backed by the staging database.
- **Merges to `main`** run the tests, then deploy staging (Worker `biscuit-crumbs-staging`), then
  production (Worker `biscuit-crumbs`, serving marcusmo.co.uk).

## Logbook data

The logbook page (`/travel/logbook/`) is built from my location history, which lives in its own
private D1 database (`biscuit-crumbs-logbook`, binding `LOGBOOK`). The site never reads it: the page
shows statistics and map layers built from it and committed to git. Raw exports stay out of git
(they're kept in Google Drive).

After exporting the phone's Timeline (Android: Settings → Location → Location services → Timeline →
Export Timeline data), run from `emdash/`:

    pnpm logbook update ~/Downloads/Timeline.json --database production

then commit the regenerated `emdash/src/data/logbook-statistics.json` and
`emdash/public/travel/logbook/` (SVG maps and place layers). They deploy with the site. `update` runs three steps, which
also run on their own (`pnpm logbook import|enrich|build`):

1. **Import** the export (or the old Google Takeout folder, `Location History (Timeline)`, up to
   January 2025). An import replaces the visits and journeys from that kind of export within the time
   the export covers, so overlapping or repeated exports never double count.
2. **Enrich** each new place, once: its kinds, city and country from Google Places (API (New), Place
   Details), and its name where the export has none; then its UK county, London borough and US state
   from the boundary files in `emdash/logbook/boundaries/`. The API key goes in `emdash/logbook/.env`
   (ignored by git) as `GOOGLE_MAPS_API_KEY=…`. Usage stays inside Google's free monthly allowance; if
   Google refuses more lookups (a quota), run it again later to carry on.
3. **Build** the pages' data. Counts include every place; the maps show only named places, never
   homes, workplaces Google recognised, plain addresses, places visited more than 50 times, or
   anything within 30 m of those.

Without `--database` it uses the local database that `wrangler dev` uses. `pnpm test:logbook` tests it.
