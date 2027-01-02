-- Comments on posts and replies in discussions become conversations: answers, reactions, spoilers and edits.
-- root_id is the comment a conversation hangs from; parent_id is the one being answered.
-- A deleted comment that people answered stays as an empty, hidden row with no author, so the answers keep their place.
ALTER TABLE comments
  ALTER COLUMN user_id DROP NOT NULL,
  ADD COLUMN root_id integer REFERENCES comments ON DELETE SET NULL,
  ADD COLUMN parent_id integer REFERENCES comments ON DELETE SET NULL,
  ADD COLUMN spoiler boolean NOT NULL DEFAULT false,
  ADD COLUMN edited_at timestamptz;
CREATE INDEX comments_root ON comments (root_id, id);
CREATE INDEX comments_parent ON comments (parent_id);
ALTER TABLE discussion_replies
  ALTER COLUMN user_id DROP NOT NULL,
  ADD COLUMN root_id integer REFERENCES discussion_replies ON DELETE SET NULL,
  ADD COLUMN parent_id integer REFERENCES discussion_replies ON DELETE SET NULL,
  ADD COLUMN edited_at timestamptz;
CREATE INDEX discussion_replies_root ON discussion_replies (root_id, id);
CREATE INDEX discussion_replies_parent ON discussion_replies (parent_id);
CREATE TABLE comment_reactions (
  item_id integer NOT NULL REFERENCES comments ON DELETE CASCADE,
  user_id integer NOT NULL REFERENCES users ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('love','laugh','shock','tears','mind','popcorn')),
  PRIMARY KEY (item_id, user_id)
);
CREATE TABLE reply_reactions (
  item_id integer NOT NULL REFERENCES discussion_replies ON DELETE CASCADE,
  user_id integer NOT NULL REFERENCES users ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('love','laugh','shock','tears','mind','popcorn')),
  PRIMARY KEY (item_id, user_id)
);
