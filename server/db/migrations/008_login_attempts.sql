-- 008 sign-in limit (BR-17, I-06): failed sign-ins per email, shared by every instance.

-- Up Migration
CREATE TABLE login_attempts (
  email        VARCHAR(120) PRIMARY KEY,
  failed_count INTEGER      NOT NULL CHECK (failed_count >= 0),
  window_start TIMESTAMPTZ  NOT NULL,
  locked_until TIMESTAMPTZ
);

-- Down Migration
DROP TABLE login_attempts;
