---
name: drafting-trip-waypoints
description: Draft a walk's or travel trip's waypoints from the photos the owner picked for it (its photo shortlist). Use when asked to create, fill in or rework the waypoints of a draft walk or trip on marcusmo.co.uk, or to write its story from its photos.
---

# Drafting waypoints from picked photos

The owner uploads a walk's or trip's photos to its media folder (`walk-<slug>` or `travel-<slug>`),
picks the ones worth using in the editor's **Photos** panel, then asks for waypoints. They edit
from there, so a draft that's quick to correct beats a polished one built on guesses.

## Read what was picked

Use the site's MCP server (`biscuit-crumbs`, `https://marcusmo.co.uk/_emdash/api/mcp`): `content_get`
on the `walks` or `travel` entry. Picked photos are:

- the entry's `photo_shortlist` field: photos set aside, stored the way an image field stores them
  (`id`, `filename`, `width`, `height`, `meta.storageKey`, …), in the order picked, **plus**
- every photo already in a waypoint (`waypoints[].images[].image`).

Nothing keeps these in step, by design: a photo in a waypoint counts as picked whether or not it's
on the shortlist. Leave `photo_shortlist` as it is unless asked; it's the owner's record of what they
set aside, and putting a shortlisted photo into a waypoint doesn't need it removed. If nothing is
picked, say so and ask whether to work from the whole folder (`media_list` on the folder) instead.

## Work out the waypoints

- **Order and grouping.** Phone file names carry the local capture time
  (`IMG_20261124_163441.jpg`, `PXL_…`). Sort by it, then group photos taken close together in time
  and place (roughly within 5 minutes and 150 m) into one waypoint. A new day or a long gap starts a
  new one.
- **Where.** EXIF GPS in the originals is often missing, zeroed or stale (Android's photo picker strips
  location; Galicia's GPS stuck for hours). Prefer a landmark you can identify from the photo or its
  neighbours, and say which coordinates are estimates. Keep points near the route (`map_data`) when
  there is one. Five decimal places is plenty.
- **Look at the photos** (download the originals with `media_get`'s URL) to name places and write
  notes. Judge sharpness at the size the site shows them: a ~560 px crop of a 1280 px resize. Full-size
  crops of phone photos look soft even when they're fine; small thumbnails hide motion blur. Flag
  blurry picks rather than dropping them silently.
- **No selfies or photos of people** unless the owner asks for them.

## Write them

Each waypoint keeps the stock `waypoint` block shape:
`{ _type: "waypoint", _version: 1, _key, title, latitude, longitude, icon, text, images: [{ _key, image, flex?, new_row? }] }`
with `icon` one of `pin`, `food`, `train` and `image` copied as stored (from the shortlist or `media_get`).

- **Layout.** Photos sit in rows of two by orientation (from the auto-oriented image, not the stored
  width/height, which can be pre-rotation). Set `new_row: true` on the first photo of each row after the
  first. A landscape next to a portrait gets `flex: "2"` so their heights roughly match. A lone portrait
  joins the row above instead of filling the width on its own.
- **Text.** Short, plain notes in the owner's voice. Where only they know something (who they were with,
  what they ate, why they went), leave a prompt in square brackets: `[Add: …]`.
- **Saving.** `content_update` with the whole `waypoints` array (and `content` for the story). The MCP tools
  take Markdown for Portable Text fields; the REST API needs Portable Text arrays. Leave the entry as a
  draft; never publish.

Then summarise: the waypoints made, which coordinates are estimates, any picked photos left out and why,
and the `[Add: …]` prompts waiting for the owner.
