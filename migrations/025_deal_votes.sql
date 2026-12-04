-- 025: one vote per person per deal (+1 or -1, can be changed).
CREATE TABLE deal_votes (
  deal_id INTEGER NOT NULL REFERENCES deals(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  value   INTEGER NOT NULL CHECK (value IN (-1, 1)),
  PRIMARY KEY (deal_id, user_id)
);
