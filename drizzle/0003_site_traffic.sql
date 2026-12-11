CREATE TABLE IF NOT EXISTS site_traffic (
 site_id TEXT NOT NULL,
 origin TEXT NOT NULL,
 day TEXT NOT NULL,
 visits INTEGER NOT NULL DEFAULT 0,
 views INTEGER NOT NULL DEFAULT 0,
 PRIMARY KEY(site_id, origin, day)
);
CREATE INDEX IF NOT EXISTS site_traffic_day ON site_traffic(day);
