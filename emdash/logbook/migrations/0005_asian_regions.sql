-- More areas from the boundary files, worked out again on every run of
-- `pnpm logbook enrich`, like the UK counties, London boroughs and US states
ALTER TABLE places ADD COLUMN hk_district TEXT; -- one of Hong Kong's 18 districts
ALTER TABLE places ADD COLUMN japan_prefecture TEXT;
