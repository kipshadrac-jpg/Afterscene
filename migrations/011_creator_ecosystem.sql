ALTER TABLE users
 ADD COLUMN creator_verified boolean NOT NULL DEFAULT false,
 ADD COLUMN creator_specialty text NOT NULL DEFAULT '';
ALTER TABLE communities ADD COLUMN creator_owner_id integer REFERENCES users ON DELETE SET NULL;
ALTER TABLE posts ADD COLUMN featured boolean NOT NULL DEFAULT false;
CREATE TABLE creator_verification_requests (
 id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 user_id integer NOT NULL REFERENCES users ON DELETE CASCADE,
 reason text NOT NULL,
 status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected')),
 created_at timestamptz NOT NULL DEFAULT now(),
 reviewed_at timestamptz,
 reviewed_by integer REFERENCES users ON DELETE SET NULL
);
CREATE UNIQUE INDEX creator_verification_one_pending ON creator_verification_requests(user_id) WHERE status='pending';
CREATE INDEX creator_verification_queue ON creator_verification_requests(status,created_at);
CREATE INDEX communities_creator_owner ON communities(creator_owner_id) WHERE creator_owner_id IS NOT NULL;
CREATE INDEX posts_featured_user ON posts(user_id,featured,created_at DESC) WHERE featured;
