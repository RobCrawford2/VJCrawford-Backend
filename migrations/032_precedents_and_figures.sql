-- Migration 032: keeping standard documents and legal figures up to date
--
-- precedent_versions   the firm's own wording for a standard letter. Each save is
--                      a new version; the latest is used. No rows = the system's
--                      standard wording.
-- legal_figures        values the law sets (VAT rate, SDLT rates) and figures the
--                      firm tracks. Each change is a new row with the date it takes
--                      effect, so a rate announced in advance can be entered early.
-- compliance_items     who owns each precedent / figure and when it is next due a
--                      review against the law.
-- compliance_reviews   the review log: who checked what, when, and the outcome.

CREATE TABLE precedent_versions (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  firm_id       UUID NOT NULL REFERENCES firms(id) ON DELETE CASCADE,
  template_key  TEXT NOT NULL,
  version       INTEGER NOT NULL,
  salutation    TEXT NOT NULL,
  subject       TEXT NOT NULL,
  body          TEXT NOT NULL,
  is_standard   BOOLEAN NOT NULL DEFAULT false, -- a "go back to the standard wording" version
  change_note   TEXT NOT NULL DEFAULT '',
  created_by    UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (firm_id, template_key, version)
);

CREATE TABLE legal_figures (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  firm_id         UUID NOT NULL REFERENCES firms(id) ON DELETE CASCADE,
  figure_key      TEXT NOT NULL,
  label           TEXT NOT NULL,
  value           JSONB NOT NULL,
  effective_from  DATE NOT NULL,
  source          TEXT NOT NULL DEFAULT '',
  change_note     TEXT NOT NULL DEFAULT '',
  created_by      UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_legal_figures_firm_key ON legal_figures(firm_id, figure_key, effective_from DESC, created_at DESC);

CREATE TABLE compliance_items (
  firm_id              UUID NOT NULL REFERENCES firms(id) ON DELETE CASCADE,
  kind                 TEXT NOT NULL CHECK (kind IN ('precedent', 'figure')),
  item_key             TEXT NOT NULL,
  owner_id             UUID REFERENCES users(id) ON DELETE SET NULL,
  review_every_months  INTEGER NOT NULL DEFAULT 3 CHECK (review_every_months BETWEEN 1 AND 24),
  last_reviewed_at     DATE,
  next_review_due      DATE NOT NULL,
  PRIMARY KEY (firm_id, kind, item_key)
);

CREATE TABLE compliance_reviews (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  firm_id      UUID NOT NULL REFERENCES firms(id) ON DELETE CASCADE,
  kind         TEXT NOT NULL CHECK (kind IN ('precedent', 'figure')),
  item_key     TEXT NOT NULL,
  outcome      TEXT NOT NULL CHECK (outcome IN ('no_change', 'updated')),
  note         TEXT NOT NULL DEFAULT '',
  reviewed_by  UUID REFERENCES users(id) ON DELETE SET NULL,
  reviewed_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_compliance_reviews_firm ON compliance_reviews(firm_id, reviewed_at DESC);

-- The VAT rate each bill was worked out at (the rate can change; old bills keep theirs).
ALTER TABLE bills ADD COLUMN vat_rate NUMERIC(5,2) NOT NULL DEFAULT 20;
