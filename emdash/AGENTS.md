This is an EmDash site -- a CMS built on Astro with a full admin UI.

## Commands

```bash
pnpm dev                 # Start the Astro dev server
pnpm test:e2e            # Build, serve with wrangler dev, run Playwright tests
pnpx emdash types        # Regenerate TypeScript types from a running site
```

The admin UI is at `http://localhost:4321/_emdash/admin`.

## Key Files

| File                     | Purpose                                                                            |
| ------------------------ | ---------------------------------------------------------------------------------- |
| `astro.config.mjs`       | Astro config with `emdash()` integration, database, and storage                    |
| `src/live.config.ts`     | EmDash loader registration (boilerplate -- don't modify)                           |
| `seed/seed.json`         | Schema definition + demo content (collections, fields, taxonomies, menus, widgets) |
| `emdash-env.d.ts`        | Generated types for collections (auto-regenerated on dev server start)             |
| `src/layouts/SiteLayout.astro` | Page shell: head, EmDash SEO/plugin hooks, banner, `<main>`                  |
| `src/pages/`             | Astro pages -- all server-rendered                                                 |

## Skills

Agent skills are in `.agents/skills/`. Load them when working on specific tasks:

- **building-emdash-site** -- Querying content, rendering Portable Text, schema design, seed files, site features (menus, widgets, search, SEO, comments, bylines). Start here.
- **creating-plugins** -- Building EmDash plugins with hooks, storage, admin UI, API routes, and Portable Text block types.
- **emdash-cli** -- CLI commands for content management, seeding, type generation, and visual editing flow.
- **drafting-trip-waypoints** -- This site's own: drafting a walk's or trip's waypoints from the photos picked for it (its `photo_shortlist`), through the site's MCP server.

## Documentation

The EmDash docs are available as an MCP server at `https://docs.emdashcms.com/mcp`. When you need to verify an API, hook, config option, field type, or pattern, call `search_docs` against the live documentation rather than relying on training-data recall. The docs reflect current behaviour; assumptions may not.

This template ships with `.mcp.json`, `.cursor/mcp.json`, and `.vscode/mcp.json` so Claude Code, Cursor, and VS Code auto-discover the docs server. Other tools (OpenCode, Windsurf, etc.) need a manual one-time setup -- see [docs.emdashcms.com/docs-mcp](https://docs.emdashcms.com/docs-mcp).

## Rules

- All content pages must be server-rendered (`output: "server"`). No `getStaticPaths()` for CMS content.
- Image fields are objects (`{ src, alt }`), not strings. Use `<Image image={...} />` from `"emdash/ui"`.
- `entry.id` is the slug (for URLs). `entry.data.id` is the database ULID (for API calls like `getEntryTerms`).
- When Astro's cache is enabled, pass content-query hints to `Astro.cache.set(cacheHint)`. Use the `WithCacheHint` variants for site settings, menus, taxonomies, and widget areas rendered by cached routes.
- Taxonomy names in queries must match the seed's `"name"` field exactly (e.g., `"category"` not `"categories"`).

## This Site

Biscuit Crumbs (marcusmo.co.uk): a personal blog, walks and travel site, migrated from a custom Python
static generator (removed; see git history before #192; the last Python, the old logbook pipeline, went
in the PR after #218). The migration plan
and progress log live outside git in `.context/emdash-migration-plan.md` at the repo root.

### Pages

| Page | Path | Notes |
| ---- | ---- | ----- |
| Home | `/` | Site name, section links, and a procedural valley along the bottom (`Landscape.astro`, `scripts/landscape/`): two hills, a stream, a forest and a trail where a hiker walks and startles birds. Drawn in the browser from a random seed (generating it on the Worker would eat the Free plan's 10 ms CPU budget); a tap draws a new one |
| 404  | any unknown path | Uses `SiteLayout` |
| Blog | `/blog/` | Published posts, newest first |
| Blog post | `/blog/[slug]/` | `PostBody.astro`: Portable Text with `CodeBlock` (plain `<pre><code>` from the server; `scripts/code-highlighter.ts` colours it in the browser with highlight.js, Solarized Light, loaded only on pages with code) and `MathFormula` (`math` objects with a `latex` string, inline or block; KaTeX to MathML in `src/lib/math.ts`) |
| Walks / Travel | `/walks/`, `/travel/` | Newest first (`EntryList.astro`); travel starts with a Logbook link |
| Walk / trip | `/walks/[slug]/`, `/travel/[slug]/` | `components/trip/TripPage.astro`: sticky map (`RouteMap` + `scripts/route-map.ts`, Leaflet bundled, CARTO Voyager or faded OpenStreetMap tiles), headline video, route summary, then the story and `Waypoint`s. The map pins every waypoint with coordinates and enlarges the one the reader hovers over or taps. It's framed by the route once loaded, else the trip's centre, else fitted to the pins (with none of these, there's no map) |
| Logbook | `/travel/logbook/` and `journeys/`, `places/`, `years/`, `regions/`, `metro/` | Six chapters (`src/pages/travel/logbook/`) sharing `components/logbook/LogbookLayout.astro`: chapter nav, next-chapter link, cross-document view transitions, and the shared styles. Static data, not CMS content: `src/lib/logbook.ts` reads `src/data/logbook-statistics.json` (the great rail journeys are hand-written in `src/data/great-rail-journeys.ts`); ink SVG maps (`public/travel/logbook/*.svg`, inlined by `SvgMap.astro` when scrolled near) and Leaflet layers for the zoomable maps (`LogbookMap.astro`: place clusters as orange count bubbles that zoom in when selected, the furthest places as orange pins), all built by `pnpm logbook build`. `scripts/logbook.ts` reveals sections, counts numbers up, plays the world map year by year (with a slider), draws flights and stacks rail stop names; the server renders the final state, and motion is off for `prefers-reduced-motion`. The last chapter, Metro maps, is only the transport maps of London, Hong Kong and its Light Rail (see below) |

URLs must match the old site (`/<section>/<slug>/`, as set in each collection's `urlPattern`). The template's blog pages, styles and Inter/JetBrains fonts were removed.

### Schema

See `seed/seed.json`: `posts` (blog), `walks` and `travel` (identical trip fields plus a `waypoints`
blocks field of `waypoint` blocks and a `photo_shortlist` JSON field the pages never show), `pages`; taxonomies `category` and `tag`. The seed only applies to an
empty database: after setup, change the live schema through the admin, CLI or API and keep the seed in step.

### Logbook location history

Location history (2013 on) lives in a separate D1 database, binding `LOGBOOK` (`biscuit-crumbs-logbook`,
staging `biscuit-crumbs-logbook-staging`). It's private: never serve it directly; the page shows
statistics built from it. Schema: `logbook/migrations/` (`places`, `visits`, `journeys` with each one's
route as a JSON `path`, `imports`; UTC times, a `source` per row). The Takeout often left a journey's
mode out before 2017; its first guess in `activities` is used then. Points with no location (0°, 0°)
are dropped. `pnpm logbook import <export> [--database local|staging|production]`
(`logbook/cli.ts`) reads the phone's `Timeline.json` or a Google Takeout folder through the readers in
`src/logbook/` (shared so the admin can use them later) and runs SQL through wrangler. An import
replaces its source's rows that overlap the export's time span; places are merged, keeping names
already known. `pnpm logbook enrich` (`logbook/enrich.ts`) looks up places not yet looked up
(`details_status` null) on Google Places API (New) (`src/logbook/google-places.ts`; key in
`GOOGLE_MAPS_API_KEY`, which `pnpm logbook` reads from the git-ignored `logbook/.env`), asking for the
name (a "Pro" field) only when it's missing. It then assigns `uk_county`, `london_borough`,
`us_state`, `hk_district` and `japan_prefecture` to every place by point-in-polygon (`src/logbook/regions.ts`, boundaries in
`logbook/boundaries/`, described in `logbook/boundaries.ts`), using the nearest area within 10 km for
places just off a coast in that country. `pnpm logbook build` (`logbook/build.ts`, `logbook/page-data/`)
writes the pages' statistics, SVG maps and place layers (`--site` to write elsewhere); the Japan map
draws the Ryukyu islands in a framed inset and leaves the Ogasawara islands out of the drawing only
(`japanInsets` in `page-data/svg-maps.ts`). Counts use every
place visited; countries come from Google, or from Natural Earth boundaries for places Google no longer
knows (Hong Kong counts as its own country). Journeys too fast or long for their mode count as unknown,
and long ones at a plane's speed (and at least 45 minutes) as flights (`likelyMode` in
`page-data/history.ts`); flight ends are named after the biggest Natural Earth city nearby in the same
country. Train legs within 6 hours of each other join into one journey (`trainJourneys` in
`page-data/statistics.ts`), with what's between them and any legs after the last train that reach a
station, skipping impossibly fast glitches. Rail (`page-data/rail.ts`): how many train journeys and how far. The "great rail journeys" are
written by hand in `src/data/great-rail-journeys.ts` (dates, stops and distances, filled in from the
location history), since Google splits a multi-day journey into legs with gaps; the page shows each as
a line of evenly spaced stops (`components/logbook/RailJourney.astro`), with no map, and
`stackStopNames` in `scripts/logbook.ts` keeps their names in one row below it when they fit, otherwise
alternating below and above, further out where they'd overlap. Legs whose ends are much further apart than Google's measured distance are glitches. Walking
(`page-data/walking.ts`): a calendar per year (`walking-<year>.svg`, a square a day shaded by distance,
months with no record dashed). The places map is published only as clusters per zoom, built with Supercluster (`page-data/place-clusters.ts`,
`logbook_places.json`, max zoom 11): each at the average position of its places, and rounded to about a
kilometre when it holds fewer than 3, so no exact place is ever published. Only "public" places are mapped or named
(`page-data/public-places.ts`): with a name, no `semantic_type`, not only address types (`premise`,
`street_address`…), visited at most 50 times, and over 30 m from any private place. `pnpm logbook update
[<export>...]` runs import, enrich and build in turn.
Tests: `pnpm test:logbook` (node:test, `logbook/tests/`), which import small fixture exports into
throwaway local databases and check what's stored; `enrich` runs against a fake Google Places
(`startFakePlaces` in `logbook/tests/support.ts`, pointed at with `GOOGLE_PLACES_ORIGIN`).

### Metro maps (logbook)

`/travel/logbook/metro/` shows transport maps of London, Hong Kong and Hong Kong's Light Rail, one under another: every line pale,
what I've ridden over it in full colour, stations I've visited at full strength. Each station and line is exactly
where the operator's own map draws it (traced from TfL's and the MTR's published PDFs, the Light Rail from the MTR's
own Light Rail route map, never placed or straightened
by an algorithm), drawn in our own style. Pointing at or tapping a station shows its name; a ridden segment, its
line and every station it stops at. Each opens zoomed in a little on the middle of its city. Pinch, double tap, the
buttons or Ctrl/⌘ and the wheel zoom; at the starting zoom or wider, swipes and the wheel scroll the page past the
map, and zoomed in further, dragging moves it (the mouse drags at any zoom) (`scripts/metro-map.ts`,
`components/logbook/MetroMaps.astro`; each SVG loads when scrolled near). Everything is in `logbook/metro/` and
nothing is built on the Worker:

- `travelled/<city>.json`, kept by hand: `segments` (`{ "line": "Northern", "from": "Morden", "to": "Kennington" }`,
  plus `"via": "<station>"` where a line could go more than one way) and `stations` visited. Names are matched
  without case or punctuation. Segments may overlap or meet (a new ride can simply be added): the build joins each line's into the fewest stretches, split where branches part. Seeded from the Takeout's transit rides up
  to Jan 2025. `pnpm metro build` checks it (listing every problem at once, with suggestions) and draws
  `public/travel/logbook/metro-<city>.svg` and `src/data/metro-maps.json` (sizes). Run it after any change. A
  segment on a line the map doesn't draw yet (Hong Kong's trams and Peak Tram, which have no official map to
  trace) is left off, and the build says so. Light Rail segments name their route (`"line": "614"`).
- `cities.ts`: each city's lines (operator names and colours, the OpenStreetMap route relations to read), where
  the map starts (`start`), and its `trace` recipe: the ink each line is printed in on the operator's map, the
  stroke widths that are lines, how it marks stations, and names it prints otherwise. Only cities with a recipe
  are drawn (Tokyo, whose official map couldn't be had, isn't for now; its network and travelled list are kept).
  London covers the Tube, DLR, Overground, Elizabeth line, trams and Thameslink; Hong Kong the MTR lines on its
  system map; Hong Kong Light Rail (a city of its own, `hong-kong-light-rail`) each route as its own line, as its
  route map draws them. Hong Kong's trams and Peak Tram stay in its network, undrawn, until there's a map to trace.
- `networks/<city>.json`, written by `pnpm metro import <city>` (Overpass API, with mirrors; `--osm <file>`
  for a saved answer): stations (English names) and edges between neighbouring stations with their lines.
  Same-named stops within 600 m are one station (`renames` mends names, e.g. London St Pancras into King's Cross
  St Pancras). Express lines run straight between the stations they stop at.
- `layouts/<city>.json`, written by `pnpm metro trace <city> --pdf <operator's map>` (`trace.ts`, reading the PDF
  with MuPDF in `reference.ts`), in the PDF's own points: each line as the runs the map draws in its ink, each
  station as its ticks (a foot on the line and a tip), rings (with `links` for the bars joining them, or a pill's
  two ends) or route badges (the Light Rail's numbered badge where a route ends). Which marker is which station:
  each is matched to the name printed beside it (an interchange's rings joined by bars count as near their one
  name; a tick points to its name). The MTR's PDFs have their names as outlines, not text: `--ocr` reads them off
  pictures of the map (the whole map, and its lettering alone) with macOS's Vision framework (`ocr.swift`, macOS
  only), keeping the longest run of words that names a station. Otherwise the layout so far is the hint (or
  `--hints <JSON of id: [x, y]>`); Hong Kong's system map was traced that way and checked against `--ocr`. Markers are shared out per line
  (Hungarian method), a station left over between two matched neighbours takes the one marker between them, a
  stretch with an unmatched station is matched in order along the line, and a station a line calls at twice
  (the Circle line's Paddingtons) takes a second marker joined to its first. It prints what to check: stations
  with no marker, markers with no station, and a line running past another station's marker between neighbours
  (fine for an express: the DLR past West India Quay). Stations beyond the map's edge (Thameslink to Bedford)
  are left off quietly. A new edition of the operator's map: save its PDF (not in git; it's theirs), `trace`,
  then `pnpm metro overlay <city> --pdf <file> --out <png>` lays our map over theirs to check by eye.
- A new line, station or extension: add its route to `cities.ts` (and its ink to the recipe), `import`, `trace`,
  `overlay`, `build`.

Tests: `pnpm test:metro` (node:test, `logbook/metro/tests/`: a small London network and layout, a small Tube-style
PDF drawn by `tests/reference-pdf.ts` to trace, and a saved Hong Kong Overpass answer); the page in
`e2e/logbook.spec.ts`.

### Uploading a folder of photos

`pnpm upload-media <local folder> --folder walk-<slug>` (`media-upload/cli.ts`) uploads a folder's photos
and videos into one media-library folder (created if missing) on https://marcusmo.co.uk (`--url` for
another site). It signs in with the EmDash CLI's saved login (`npx emdash login --url <site>`, refreshed
as needed) or `EMDASH_TOKEN`. Files whose bytes the library already has (EmDash's SHA-1 `contentHash`, in any
folder) are skipped, so a run that stopped part-way is simply run again. Each file is one `POST /media`
with its upright dimensions and a 64 px PNG thumbnail made locally with sharp, as the admin sends; without
the thumbnail the Worker decodes the whole JPEG in JavaScript for its placeholder. Three uploads at a time
(`--concurrency`); network errors, timeouts, 429 (honouring `Retry-After`, which pauses every upload) and
5xx are retried with backoff up to `--attempts` (6) times; other refusals fail that file only. `--dry-run`
lists what would be uploaded. Tests (`pnpm test:media-upload`) run the CLI against a fake media API
(`media-upload/tests/support.ts`).

### Trip editor plugin (admin)

`src/plugins/trip-editor/` is the site's own native EmDash plugin, registered in `astro.config.mjs`
(`descriptor.ts` builds the descriptor; its entrypoints are file paths, not a package). It adds a
**Waypoints** panel to the walk and travel editor's sidebar ("Show settings" on phones). **Edit waypoints**
opens a full-screen editor: the route map (from the form's `map_data`, unsaved uploads included) above
the waypoint list. Tap the map to place the selected waypoint, drag pins, pick several photos at once with
EmDash's media picker. Closing it puts the waypoints back into the form with `editorDraft.patch()`; the
entry is saved as usual. EmDash refuses custom widgets on blocks fields, hence a panel; `editorDraft`
needs EmDash ≥ 1.6. The stored `waypoints` value keeps the stock `waypoint` block shape, so the stock
blocks editor still works alongside it.

A **Photos** panel is for picking a post's photos before writing it. **Pick photos** opens the entry's
media folder (`walk-<slug>`, `travel-<slug>`; `admin/media-folder.ts`) full screen, grouped by day in the
order taken (from the phone's file name, `IMG_20261124_163441.jpg`, else the upload time in the browser's time zone; `admin/photo-candidates.ts`). Tap a photo to
pick it; the corner button shows the original (not resized: it shows blur a resized copy can soften, and
uses none of the monthly resizing allowance) to check it's sharp, with arrow keys, swipes and P to pick.
Only the 240 px thumbnails are resized, the same ones the waypoint editor uses. Filters: all, picked, not picked, picked but not in a waypoint. Picked means in
the `photo_shortlist` field (photos stored the way an image field stores them) **or** in a waypoint, worked
out each time (`admin/photo-shortlist.ts`), so the two fields never need keeping in step: adding a photo to
a waypoint picks it, and unpicking a photo a waypoint uses asks, then takes it out of the waypoint too.
The waypoint editor's **Select photos** opens on the picked photos, then the whole folder, with EmDash's
media picker (which can upload) for anything else. The field's own place in the form shows a count (the
`trip-editor:photo-shortlist` field widget) instead of raw JSON. Panels learn of each other's changes by
checking the draft's revision every half second (`admin/editor-draft.ts`); EmDash has no change events.
Both full-screen editors read their fields when opened and put back only the fields that changed
(`useFieldsEditor` in `admin/editor-draft.ts`): writing an unchanged value would still mark the entry changed.

A **Route** panel adds the route. **Upload a GPX file** (from Strava's or Garmin Connect's export, AllTrails, …)
is read in the browser (`admin/gpx.ts`): the track becomes the route file and fills `distance` and, from
the points' times, moving-time `duration` where they're empty. It also takes the route from Strava, but
only shows the Strava controls when the Strava secrets are set (a Strava app now needs a paid subscription). **Connect Strava** signs the site in to the owner's account
(OAuth; tokens in the plugin's KV, refreshed as needed). **Choose from Strava** finds the activity by words from its
title (plus a year or month name), by pasted link (including the app's `strava.app.link` share links,
followed on the server) or by date; walks and hikes only unless runs and rides are included. Title and
date searches use a copy of the activity list in the plugin's storage (`strava/activity-index.ts`), synced one
Strava page per request (10 ms CPU) each time the chooser opens. Choosing one uploads its GPS track as GeoJSON into the entry's media folder (`walk-<slug>`), sets
`map_data`, and fills `distance`, `duration` and the route link where they're empty. Server code is in
`src/plugins/trip-editor/strava/` and the plugin's routes (`plugin.ts`, under
`/_emdash/api/plugins/trip-editor/strava/`). It needs the Worker secrets `STRAVA_CLIENT_ID` and
`STRAVA_CLIENT_SECRET` (`wrangler secret put … --env production`); without them the panel offers GPX upload only. The Strava app's callback domain is marcusmo.co.uk, so staging and previews can't connect.

### Styling

- `src/styles/site.css`: cascade layers (`reset`, `base`, `layout`), design tokens on `:root`
  (`--color-*`, `--font-site`, `--content-width`), and the `.site` content column.
- Component styles are scoped in their `.astro` files. Use logical properties and native nesting.
- Oxygen is self-hosted via Astro's font API (`--font-oxygen`); never load fonts from a third party.
- Maps share `src/scripts/map-base.ts` (Leaflet bundled from npm). Tiles are CARTO's Voyager basemap when the
  build has `PUBLIC_CARTO_BASEMAPS_KEY` (the `CARTO_BASEMAPS_KEY` Actions variable in CI, `.env` locally; free for
  non-commercial use from https://carto.com/basemaps/apikey), otherwise OpenStreetMap's, faded. The reset in
  `site.css` skips anything inside `.leaflet-container`, which sizes its own tiles, markers and canvases.
- Keep the look of the original site: minimal, centred, Oxygen, orange `--color-accent` links in posts.

### Environments and deployment

| Environment | Worker | Used for |
| ----------- | ------ | -------- |
| production | `biscuit-crumbs` (`env.production` in `wrangler.jsonc`), serving https://marcusmo.co.uk | The live site. **All content is written here** |
| staging | `biscuit-crumbs-staging` (top level of `wrangler.jsonc`) | Backs PR previews (`pr-<n>-biscuit-crumbs-staging…workers.dev`); its content is a test copy |

Continuous deployment (`.github/workflows/emdash.yml`): a merge to `main` runs the tests, then migrates
and deploys staging, then production (`CLOUDFLARE_ENV=production` at build time). Each environment has its
own D1, R2 and KV; never point one at the other's. Schema changes made in an admin (fields, block types)
are database state: apply them to production and staging, and keep `seed/seed.json` in step.

### Performance: Workers Free (10 ms CPU per request)

The site runs on the Workers **Free** plan, which allows 10 ms of CPU per request (error 1102 beyond it).
Keep server rendering cheap: no syntax highlighting or other heavy work per request (server-side Shiki
took ~500 ms for one post). Rendered pages are cached at the edge (`cache` + `routeRules` in
`astro.config.mjs`); every new public route needs a rule tagged with its collection so EmDash purges it
on publish. Check CPU with `wrangler tail biscuit-crumbs-staging --format json` (`cpuTime`, `outcome`).

Photos are uploaded full size and resized on request by Cloudflare Images (the adapter's `IMAGES` binding,
served from `/_image`). Astro only resizes media-library URLs on hosts listed in `image.remotePatterns`
(`astro.config.mjs`). The free plan allows 5,000 distinct resized versions a month, so
`src/lib/photo-sizes.ts` caps each photo at three widths (640, 960, 1280), never above the original.

### Testing

Outside-in Playwright tests in `e2e/` drive the built Worker (`e2e/serve.sh`) on desktop and mobile.
Fixture content lives in `e2e/fixtures/*.json` (seed entries plus a `publishedAt`): the test build uses
a test-only seed, and `e2e/global-setup.ts` completes setup with content and sets publish dates.
Fixture files (route GeoJSON, photos) use the fake host `https://fixtures.test/`; `e2e/support/network.ts`
serves them, map tiles and video players from `e2e/fixtures/files/` so tests run offline.
Admin tests (`e2e/waypoint-editor.spec.ts`, `e2e/photo-shortlist.spec.ts`) sign in with the session global setup saves after creating the
admin account through the setup screens with Chrome's virtual passkey authenticator. Tests that change
content use their own draft walks: created through the content API, or the per-project
`waypoint-editing-<project>` fixtures where a route file is needed (the API only accepts media-library files).
`uploadToWalkFolder` (`e2e/support/admin.ts`) fills a test walk's media folder with photos under phone-style names.
Strava is replaced in tests by `e2e/support/fake-strava.mjs` (a second Playwright web server); `serve.sh`
points the site at it with `STRAVA_ORIGIN` and test credentials.
Write the test first (it must fail for the right reason), then implement. Describe behaviour a visitor
sees, not implementation. CI runs them before deploying staging.
