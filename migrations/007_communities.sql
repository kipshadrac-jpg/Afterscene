CREATE TABLE communities (id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,slug text NOT NULL UNIQUE,name text NOT NULL,description text NOT NULL DEFAULT '',created_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE community_members (community_id integer NOT NULL REFERENCES communities ON DELETE CASCADE,user_id integer NOT NULL REFERENCES users ON DELETE CASCADE,created_at timestamptz NOT NULL DEFAULT now(),PRIMARY KEY (community_id,user_id));
CREATE INDEX community_members_user ON community_members(user_id,community_id);
CREATE TABLE discussions (id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,community_id integer NOT NULL REFERENCES communities ON DELETE CASCADE,user_id integer NOT NULL REFERENCES users ON DELETE CASCADE,title text NOT NULL,body text NOT NULL DEFAULT '',spoiler boolean NOT NULL DEFAULT false,hidden boolean NOT NULL DEFAULT false,created_at timestamptz NOT NULL DEFAULT now());
CREATE INDEX discussions_community ON discussions(community_id,id DESC);
CREATE TABLE discussion_replies (id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,discussion_id integer NOT NULL REFERENCES discussions ON DELETE CASCADE,user_id integer NOT NULL REFERENCES users ON DELETE CASCADE,body text NOT NULL,spoiler boolean NOT NULL DEFAULT false,hidden boolean NOT NULL DEFAULT false,created_at timestamptz NOT NULL DEFAULT now());
CREATE INDEX discussion_replies_thread ON discussion_replies(discussion_id,id);
ALTER TABLE reports DROP CONSTRAINT reports_type_check;
ALTER TABLE reports ADD CONSTRAINT reports_type_check CHECK (type IN ('post','comment','review','message','picture','discussion','reply'));
INSERT INTO communities (slug,name,description) VALUES
('movie-lovers','Movie Lovers','Talk about films old and new, from big-screen events to hidden gems.'),
('anime','Anime','Discuss anime series, films, characters, animation and the stories you love.'),
('tv-shows','TV Shows','Theories, finales, favourite episodes and everything worth watching on television.'),
('nollywood-african-cinema','Nollywood & African Cinema','Celebrate African storytelling, Nollywood, regional film industries and emerging voices.'),
('korean-entertainment','Korean Entertainment','Korean films, dramas, performers and new releases.'),
('filmmakers','Filmmakers & Creators','A space for people who make films, write stories, act, edit and create.');