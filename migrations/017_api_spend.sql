-- 017: what the matcher spends on the Claude API, per calendar month (USD micro-dollars).
CREATE TABLE api_spend (
  month        TEXT PRIMARY KEY,      -- 'YYYY-MM'
  micro_usd    INTEGER NOT NULL DEFAULT 0,
  calls        INTEGER NOT NULL DEFAULT 0,
  input_tokens INTEGER NOT NULL DEFAULT 0,
  output_tokens INTEGER NOT NULL DEFAULT 0
);
