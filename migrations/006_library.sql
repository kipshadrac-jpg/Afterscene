CREATE TABLE user_title_status (
  user_id integer NOT NULL REFERENCES users ON DELETE CASCADE,
  title_id integer NOT NULL REFERENCES titles ON DELETE CASCADE,
  status text NOT NULL CHECK (status IN ('want','watching','watched','dropped')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id,title_id)
);
CREATE INDEX user_title_status_list ON user_title_status (user_id,status,updated_at DESC);
