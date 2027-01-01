CREATE TABLE users (
  id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  username text NOT NULL,
  pass text NOT NULL,
  role text NOT NULL DEFAULT 'member' CHECK (role IN ('member','admin')),
  suspended boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX users_username ON users (lower(username));

CREATE TABLE sessions (
  token_hash text PRIMARY KEY,
  user_id integer NOT NULL REFERENCES users ON DELETE CASCADE,
  expires_at timestamptz NOT NULL
);

CREATE TABLE titles (
  id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  match_key text NOT NULL UNIQUE,
  kind text NOT NULL CHECK (kind IN ('movie','tv')),
  name text NOT NULL,
  overview text NOT NULL DEFAULT '',
  genres text[] NOT NULL DEFAULT '{}',
  poster text,
  backdrop text,
  first_date date,
  release_date date,
  release_note text,
  source text NOT NULL,
  source_url text,
  popularity real NOT NULL DEFAULT 0,
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX titles_name ON titles (lower(name));

CREATE TABLE title_lists (
  list text NOT NULL CHECK (list IN ('popular','new','soon')),
  title_id integer NOT NULL REFERENCES titles ON DELETE CASCADE,
  rank integer NOT NULL,
  PRIMARY KEY (list, title_id)
);

CREATE TABLE imports (
  id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  source text NOT NULL,
  added integer NOT NULL,
  problems text NOT NULL DEFAULT '',
  finished_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE follows (
  user_id integer NOT NULL REFERENCES users ON DELETE CASCADE,
  title_id integer NOT NULL REFERENCES titles ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  seen_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, title_id)
);
CREATE INDEX follows_title ON follows (title_id);

CREATE TABLE posts (
  id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  title_id integer NOT NULL REFERENCES titles ON DELETE CASCADE,
  user_id integer NOT NULL REFERENCES users ON DELETE CASCADE,
  body text NOT NULL DEFAULT '',
  spoiler boolean NOT NULL DEFAULT false,
  hidden boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX posts_title ON posts (title_id, id DESC);

CREATE TABLE media (
  id uuid PRIMARY KEY,
  user_id integer REFERENCES users ON DELETE SET NULL,
  post_id integer REFERENCES posts ON DELETE SET NULL,
  pos integer NOT NULL DEFAULT 0,
  kind text NOT NULL CHECK (kind IN ('image','video')),
  mime text NOT NULL,
  file text NOT NULL,
  size integer NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX media_post ON media (post_id);

CREATE TABLE likes (
  post_id integer NOT NULL REFERENCES posts ON DELETE CASCADE,
  user_id integer NOT NULL REFERENCES users ON DELETE CASCADE,
  PRIMARY KEY (post_id, user_id)
);

CREATE TABLE comments (
  id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  post_id integer NOT NULL REFERENCES posts ON DELETE CASCADE,
  user_id integer NOT NULL REFERENCES users ON DELETE CASCADE,
  body text NOT NULL,
  hidden boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX comments_post ON comments (post_id, id);

CREATE TABLE reviews (
  id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  title_id integer NOT NULL REFERENCES titles ON DELETE CASCADE,
  user_id integer NOT NULL REFERENCES users ON DELETE CASCADE,
  stars integer NOT NULL CHECK (stars BETWEEN 1 AND 5),
  body text NOT NULL DEFAULT '',
  spoiler boolean NOT NULL DEFAULT false,
  hidden boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (title_id, user_id)
);

CREATE TABLE messages (
  id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  title_id integer NOT NULL REFERENCES titles ON DELETE CASCADE,
  user_id integer NOT NULL REFERENCES users ON DELETE CASCADE,
  body text NOT NULL,
  spoiler boolean NOT NULL DEFAULT false,
  hidden boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX messages_title ON messages (title_id, id DESC);

CREATE TABLE blocks (
  user_id integer NOT NULL REFERENCES users ON DELETE CASCADE,
  blocked_id integer NOT NULL REFERENCES users ON DELETE CASCADE,
  PRIMARY KEY (user_id, blocked_id)
);

CREATE TABLE reports (
  id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  reporter_id integer NOT NULL REFERENCES users ON DELETE CASCADE,
  type text NOT NULL CHECK (type IN ('post','comment','review','message')),
  target_id integer NOT NULL,
  reason text NOT NULL DEFAULT '',
  resolved boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (reporter_id, type, target_id)
);
