-- A 6-digit code in the sign-in email, typed into the app: signs in the home-screen app, which never receives the link
-- (email links open in Safari). Stored hashed with the row's token hash as salt; wrong tries are counted per row.
ALTER TABLE login_tokens ADD COLUMN code_hash TEXT;
ALTER TABLE login_tokens ADD COLUMN code_tries INTEGER NOT NULL DEFAULT 0;
