-- What `pnpm logbook enrich` learns about each place.
--
-- From Google Places (looked up once per place; `details_status` records the
-- outcome so a place is never looked up twice):
ALTER TABLE places ADD COLUMN details_status TEXT; -- found, or not_found when Google no longer knows the ID
ALTER TABLE places ADD COLUMN details_fetched_at TEXT;
ALTER TABLE places ADD COLUMN google_types TEXT; -- JSON array, e.g. ["museum","point_of_interest"]
ALTER TABLE places ADD COLUMN city TEXT;
ALTER TABLE places ADD COLUMN region TEXT; -- the first-level division: England, California, Bavaria…
ALTER TABLE places ADD COLUMN country TEXT;
ALTER TABLE places ADD COLUMN country_code TEXT; -- ISO 3166-1 alpha-2

-- From the boundary files (worked out again on every run):
ALTER TABLE places ADD COLUMN uk_county TEXT; -- ONS county or unitary authority
ALTER TABLE places ADD COLUMN london_borough TEXT;
ALTER TABLE places ADD COLUMN us_state TEXT;
