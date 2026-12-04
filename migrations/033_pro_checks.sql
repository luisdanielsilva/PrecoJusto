-- 033: the location and time a pro scanner's label photo was taken, and whether the checks passed (#120).
ALTER TABLE purchases ADD COLUMN gps_lat REAL;
ALTER TABLE purchases ADD COLUMN gps_lon REAL;
ALTER TABLE purchases ADD COLUMN gps_at TEXT;
ALTER TABLE purchases ADD COLUMN photo_at TEXT;
ALTER TABLE purchases ADD COLUMN pro_check TEXT;     -- 'ok' or the reason it failed
