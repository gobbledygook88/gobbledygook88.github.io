-- Steps walked each day, from the watch (Garmin Connect's daily totals).
-- On days Google's history has nothing for, they stand in for the places
-- visited: busier days on foot are days out and about.
CREATE TABLE daily_steps (
	date TEXT PRIMARY KEY, -- local date, YYYY-MM-DD
	steps INTEGER NOT NULL
);
