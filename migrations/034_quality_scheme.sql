-- Migration 034: records the Conveyancing Quality Scheme (CQS) asks a firm to keep
--
-- other_side_checks   that the other side's solicitors are a genuine, regulated firm
-- file_reviews        supervisory file reviews, with a checklist and any actions
-- training_records    staff training (CQS mandatory training and anything else)
-- complaints          the complaints register
-- firm_policies       the firm's policies and its risk register, each with an
--                     owner and a review date; firm_policy_reviews logs reviews

CREATE TABLE other_side_checks (
  id                    UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  firm_id               UUID NOT NULL REFERENCES firms(id) ON DELETE CASCADE,
  matter_id             UUID NOT NULL REFERENCES matters(id) ON DELETE CASCADE,
  firm_name             TEXT NOT NULL,
  sra_number            TEXT NOT NULL DEFAULT '',
  office_address        TEXT NOT NULL DEFAULT '',
  method                TEXT NOT NULL,
  result                TEXT NOT NULL CHECK (result IN ('verified', 'concerns')),
  contact_confirmed     BOOLEAN NOT NULL DEFAULT false, -- phoned on a number taken from the register, not from their letters
  notes                 TEXT NOT NULL DEFAULT '',
  checked_on            DATE NOT NULL,
  checked_by            UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at            TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_other_side_checks_matter ON other_side_checks(matter_id, created_at DESC);

CREATE TABLE file_reviews (
  id                    UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  firm_id               UUID NOT NULL REFERENCES firms(id) ON DELETE CASCADE,
  matter_id             UUID NOT NULL REFERENCES matters(id) ON DELETE CASCADE,
  reviewer_id           UUID REFERENCES users(id) ON DELETE SET NULL,
  reviewed_on           DATE NOT NULL,
  checklist             JSONB NOT NULL DEFAULT '{}'::jsonb, -- { item_key: "yes" | "no" | "na" }
  outcome               TEXT NOT NULL CHECK (outcome IN ('satisfactory', 'actions_required')),
  actions               TEXT NOT NULL DEFAULT '',
  notes                 TEXT NOT NULL DEFAULT '',
  actions_done_at       TIMESTAMPTZ,
  actions_done_by       UUID REFERENCES users(id) ON DELETE SET NULL,
  actions_done_note     TEXT NOT NULL DEFAULT '',
  created_at            TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_file_reviews_matter ON file_reviews(matter_id, reviewed_on DESC);

CREATE TABLE training_records (
  id                    UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  firm_id               UUID NOT NULL REFERENCES firms(id) ON DELETE CASCADE,
  user_id               UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  course                TEXT NOT NULL,
  provider              TEXT NOT NULL DEFAULT '',
  completed_on          DATE NOT NULL,
  hours                 NUMERIC(5,2),
  cqs_mandatory         BOOLEAN NOT NULL DEFAULT false,
  notes                 TEXT NOT NULL DEFAULT '',
  created_by            UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at            TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_training_user ON training_records(user_id, completed_on DESC);

-- Who has to do the CQS mandatory training: everyone in the conveyancing department to start with.
ALTER TABLE users ADD COLUMN cqs_training_required BOOLEAN NOT NULL DEFAULT false;
UPDATE users SET cqs_training_required = true
WHERE role <> 'admin' AND (all_departments OR id IN (SELECT user_id FROM user_departments WHERE department = 'conveyancing'));

CREATE TABLE complaints (
  id                    UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  firm_id               UUID NOT NULL REFERENCES firms(id) ON DELETE CASCADE,
  matter_id             UUID REFERENCES matters(id) ON DELETE SET NULL,
  complainant           TEXT NOT NULL,
  received_on           DATE NOT NULL,
  received_how          TEXT NOT NULL DEFAULT '',
  summary               TEXT NOT NULL,
  category              TEXT NOT NULL DEFAULT 'service',
  handler_id            UUID REFERENCES users(id) ON DELETE SET NULL,
  status                TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'resolved', 'ombudsman', 'closed')),
  acknowledged_on       DATE,
  final_response_on     DATE,
  outcome               TEXT NOT NULL DEFAULT '',
  redress               TEXT NOT NULL DEFAULT '',
  root_cause            TEXT NOT NULL DEFAULT '',
  logged_by             UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at            TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at            TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_complaints_firm ON complaints(firm_id, received_on DESC);

CREATE TABLE firm_policies (
  id                    UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  firm_id               UUID NOT NULL REFERENCES firms(id) ON DELETE CASCADE,
  kind                  TEXT NOT NULL CHECK (kind IN ('policy', 'risk')),
  title                 TEXT NOT NULL,
  description           TEXT NOT NULL DEFAULT '',
  likelihood            TEXT CHECK (likelihood IN ('low', 'medium', 'high')),
  impact                TEXT CHECK (impact IN ('low', 'medium', 'high')),
  controls              TEXT NOT NULL DEFAULT '',
  link                  TEXT NOT NULL DEFAULT '', -- where the policy document lives
  owner_id              UUID REFERENCES users(id) ON DELETE SET NULL,
  review_every_months   INTEGER NOT NULL DEFAULT 12 CHECK (review_every_months BETWEEN 1 AND 36),
  last_reviewed_on      DATE,
  next_review_due       DATE NOT NULL,
  archived              BOOLEAN NOT NULL DEFAULT false,
  created_at            TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at            TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_firm_policies_firm ON firm_policies(firm_id, kind, archived);

CREATE TABLE firm_policy_reviews (
  id                    UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  policy_id             UUID NOT NULL REFERENCES firm_policies(id) ON DELETE CASCADE,
  changed               BOOLEAN NOT NULL DEFAULT false,
  note                  TEXT NOT NULL DEFAULT '',
  reviewed_by           UUID REFERENCES users(id) ON DELETE SET NULL,
  reviewed_on           DATE NOT NULL
);

ALTER TABLE firms ADD COLUMN file_review_months INTEGER NOT NULL DEFAULT 6 CHECK (file_review_months BETWEEN 1 AND 24);
ALTER TABLE firms ADD COLUMN cqs_training_months INTEGER NOT NULL DEFAULT 12 CHECK (cqs_training_months BETWEEN 1 AND 36);
ALTER TABLE firms ADD COLUMN require_other_side_check BOOLEAN NOT NULL DEFAULT true;
