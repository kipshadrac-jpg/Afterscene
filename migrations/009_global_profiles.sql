ALTER TABLE users
 ADD COLUMN country_code text NOT NULL DEFAULT 'US' CHECK (country_code ~ '^[A-Z]{2}$'),
 ADD COLUMN language_code text NOT NULL DEFAULT 'en' CHECK (language_code ~ '^[a-z]{2}(-[A-Z]{2})?$'),
 ADD COLUMN bio text NOT NULL DEFAULT '',
 ADD COLUMN creator_mode boolean NOT NULL DEFAULT false;
CREATE INDEX users_creators ON users (creator_mode,lower(username)) WHERE creator_mode AND NOT suspended;