-- Location history in one shape, whatever it came from: the old Google Takeout
-- (Semantic Location History, 2013 to January 2025), the phone's Timeline
-- export (from mid 2026), and entries added by hand.
--
-- Times are UTC ISO 8601 strings. `utc_offset_minutes` is the local offset
-- where it's known (phone exports give it; Takeout doesn't).
--
-- `source` is one of: google_takeout, google_timeline, manual. Importing an
-- export replaces that source's visits and journeys within the export's time
-- span (anything overlapping it), so overlapping exports never double count.

CREATE TABLE imports (
	id TEXT PRIMARY KEY, -- when the import ran
	source TEXT NOT NULL,
	file_name TEXT NOT NULL,
	first_time TEXT,
	last_time TEXT,
	visits INTEGER NOT NULL,
	journeys INTEGER NOT NULL,
	places INTEGER NOT NULL
);

-- Somewhere visited: a Google place, or one added by hand ("manual:…")
CREATE TABLE places (
	id TEXT PRIMARY KEY, -- the Google place ID, or "manual:<uuid>"
	name TEXT, -- absent for homes, addresses and phone-only places until looked up
	address TEXT,
	latitude REAL NOT NULL,
	longitude REAL NOT NULL,
	-- What Google took the place to be for its owner: home, work,
	-- searched_address. Absent for ordinary places.
	semantic_type TEXT
);

CREATE TABLE visits (
	id TEXT PRIMARY KEY, -- "<source>:<start time>:<place id>"
	source TEXT NOT NULL,
	import_id TEXT REFERENCES imports (id),
	place_id TEXT NOT NULL REFERENCES places (id),
	start_time TEXT NOT NULL,
	end_time TEXT NOT NULL,
	utc_offset_minutes INTEGER,
	-- 1 for a visit inside another one (a shop inside a station)
	nested INTEGER NOT NULL DEFAULT 0
);

CREATE INDEX visits_by_start_time ON visits (source, start_time);
CREATE INDEX visits_by_place ON visits (place_id);

-- Travel between visits
CREATE TABLE journeys (
	id TEXT PRIMARY KEY, -- "<source>:<start time>"
	source TEXT NOT NULL,
	import_id TEXT REFERENCES imports (id),
	-- walking, running, cycling, car, taxi, bus, tram, train, subway, ferry,
	-- boat, flight, motorcycle, gondola, or unknown
	mode TEXT NOT NULL,
	start_time TEXT NOT NULL,
	end_time TEXT NOT NULL,
	utc_offset_minutes INTEGER,
	distance_metres REAL, -- absent when Google didn't measure it
	start_latitude REAL,
	start_longitude REAL,
	end_latitude REAL,
	end_longitude REAL
);

CREATE INDEX journeys_by_start_time ON journeys (source, start_time);
