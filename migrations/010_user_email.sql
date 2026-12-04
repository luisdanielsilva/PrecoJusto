-- 010: each user's email address (for the basket emails; also the future login in Part 2).
ALTER TABLE users ADD COLUMN email TEXT;
CREATE UNIQUE INDEX users_email ON users (email) WHERE email IS NOT NULL;
