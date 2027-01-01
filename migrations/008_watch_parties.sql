CREATE TABLE watch_parties (
 id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 title_id integer NOT NULL REFERENCES titles ON DELETE CASCADE,
 host_id integer NOT NULL REFERENCES users ON DELETE CASCADE,
 starts_at timestamptz NOT NULL,
 note text NOT NULL DEFAULT '',
 status text NOT NULL DEFAULT 'scheduled' CHECK (status IN ('scheduled','live','ended')),
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX watch_parties_schedule ON watch_parties(status,starts_at);
CREATE INDEX watch_parties_host ON watch_parties(host_id,created_at DESC);
CREATE TABLE party_members (
 party_id integer NOT NULL REFERENCES watch_parties ON DELETE CASCADE,
 user_id integer NOT NULL REFERENCES users ON DELETE CASCADE,
 joined_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY (party_id,user_id)
);
CREATE TABLE party_messages (
 id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 party_id integer NOT NULL REFERENCES watch_parties ON DELETE CASCADE,
 user_id integer NOT NULL REFERENCES users ON DELETE CASCADE,
 body text NOT NULL,
 spoiler boolean NOT NULL DEFAULT false,
 hidden boolean NOT NULL DEFAULT false,
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX party_messages_room ON party_messages(party_id,id);
ALTER TABLE reports DROP CONSTRAINT reports_type_check;
ALTER TABLE reports ADD CONSTRAINT reports_type_check CHECK (type IN ('post','comment','review','message','picture','discussion','reply','party_message'));
