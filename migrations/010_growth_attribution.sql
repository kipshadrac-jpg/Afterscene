CREATE TABLE referral_codes (
 user_id integer PRIMARY KEY REFERENCES users ON DELETE CASCADE,
 code text NOT NULL UNIQUE CHECK (code ~ '^[A-Z0-9-]{6,32}$'),
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE referral_visits (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 referrer_id integer REFERENCES users ON DELETE SET NULL,
 code text,
 source text NOT NULL DEFAULT '',
 medium text NOT NULL DEFAULT '',
 campaign text NOT NULL DEFAULT '',
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX referral_visits_date ON referral_visits(created_at DESC);
CREATE INDEX referral_visits_campaign ON referral_visits(campaign,created_at DESC);
CREATE TABLE referral_attributions (
 referred_user_id integer PRIMARY KEY REFERENCES users ON DELETE CASCADE,
 referrer_id integer REFERENCES users ON DELETE SET NULL,
 code text NOT NULL DEFAULT '',
 source text NOT NULL DEFAULT '',
 medium text NOT NULL DEFAULT '',
 campaign text NOT NULL DEFAULT '',
 created_at timestamptz NOT NULL DEFAULT now(),
 CHECK (referrer_id IS NULL OR referrer_id<>referred_user_id)
);
CREATE INDEX referral_attributions_referrer ON referral_attributions(referrer_id,created_at DESC);
CREATE INDEX referral_attributions_campaign ON referral_attributions(campaign,created_at DESC);
