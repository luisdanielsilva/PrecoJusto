-- 004: one row per background job run (matcher, tracker, backup…), for the health page.
CREATE TABLE job_runs (
  id         INTEGER PRIMARY KEY,
  job        TEXT NOT NULL,
  started_at TEXT NOT NULL,
  ended_at   TEXT,
  result     TEXT CHECK (result IN ('ok', 'failed', 'skipped')),
  counts     TEXT,           -- JSON
  note       TEXT
);
CREATE INDEX job_runs_job_started ON job_runs (job, started_at);
