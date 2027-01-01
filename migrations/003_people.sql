ALTER TABLE users
  ADD COLUMN avatar text,
  ADD COLUMN avatar_hidden boolean NOT NULL DEFAULT false,
  ADD COLUMN notify_posts boolean NOT NULL DEFAULT true,
  ADD COLUMN notify_replies boolean NOT NULL DEFAULT true;
ALTER TABLE follows ADD COLUMN notified_at timestamptz;

CREATE TABLE settings (key text PRIMARY KEY, value jsonb NOT NULL);

CREATE TABLE devices (
  endpoint text PRIMARY KEY,
  user_id integer NOT NULL REFERENCES users ON DELETE CASCADE,
  keys jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX devices_user ON devices (user_id);

-- Lets profile pictures be reported and hidden like everything else.
CREATE VIEW pictures AS SELECT id, id AS user_id, ''::text AS body, avatar_hidden AS hidden FROM users WHERE avatar IS NOT NULL;
CREATE RULE pictures_never_delete AS ON DELETE TO pictures DO INSTEAD NOTHING;
ALTER TABLE reports DROP CONSTRAINT reports_type_check;
ALTER TABLE reports ADD CONSTRAINT reports_type_check CHECK (type IN ('post','comment','review','message','picture'));
