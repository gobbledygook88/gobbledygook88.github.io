-- The route a journey took, as the export recorded it: a JSON array of
-- [latitude, longitude] from its start, through the points recorded on the
-- way (the Takeout's simplifiedRawPath or waypointPath, the phone's
-- timelinePath), to its end. Never published as it is.
ALTER TABLE journeys ADD COLUMN path TEXT;
