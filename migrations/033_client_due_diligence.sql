-- Migration 033: client due diligence (ID & AML checks) as a process
--
-- cdd_checks   each ID / AML check on a client: requested from an electronic ID
--              provider, or recorded by hand, then signed off by a fee earner
--              (who sets the risk level). The latest signed-off check is the
--              client's current one; clients.id_* columns keep a summary of it.
-- clients.id_review_due   when the client must be checked again.
-- firms         whether files are held at "ID & AML checks" until every client
--              is checked, how often to re-check, and the e-ID provider.

CREATE TABLE cdd_checks (
  id                 UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  firm_id            UUID NOT NULL REFERENCES firms(id) ON DELETE CASCADE,
  client_id          UUID NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
  matter_id          UUID REFERENCES matters(id) ON DELETE SET NULL, -- the file it was started from
  status             TEXT NOT NULL CHECK (status IN ('requested', 'collected', 'signed_off', 'cancelled')),
  -- what was checked
  method             TEXT,
  verified_on        DATE,
  identity_verified  BOOLEAN NOT NULL DEFAULT false,
  address_verified   BOOLEAN NOT NULL DEFAULT false,
  screening          TEXT NOT NULL DEFAULT 'not_done' CHECK (screening IN ('not_done', 'clear', 'match_reviewed')),
  pep                BOOLEAN NOT NULL DEFAULT false,
  source_of_funds    TEXT NOT NULL DEFAULT '',
  source_of_wealth   TEXT NOT NULL DEFAULT '',
  notes              TEXT NOT NULL DEFAULT '',
  document_id        UUID REFERENCES documents(id) ON DELETE SET NULL, -- provider report / ID copies
  -- electronic ID provider
  provider           TEXT,
  provider_ref       TEXT,
  provider_state     JSONB NOT NULL DEFAULT '{}'::jsonb,
  -- the fee earner's sign-off
  risk_level         TEXT CHECK (risk_level IN ('low', 'medium', 'high')),
  risk_notes         TEXT NOT NULL DEFAULT '',
  signed_off_by      UUID REFERENCES users(id) ON DELETE SET NULL,
  signed_off_at      TIMESTAMPTZ,
  review_due         DATE,
  created_by         UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at         TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_cdd_checks_client ON cdd_checks(client_id, created_at DESC);
CREATE UNIQUE INDEX idx_cdd_checks_provider_ref ON cdd_checks(provider, provider_ref) WHERE provider_ref IS NOT NULL;

ALTER TABLE clients ADD COLUMN id_review_due DATE;

ALTER TABLE firms ADD COLUMN require_cdd BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE firms ADD COLUMN cdd_recheck_months_high INTEGER NOT NULL DEFAULT 12 CHECK (cdd_recheck_months_high BETWEEN 1 AND 60);
ALTER TABLE firms ADD COLUMN cdd_recheck_months_standard INTEGER NOT NULL DEFAULT 36 CHECK (cdd_recheck_months_standard BETWEEN 1 AND 60);
ALTER TABLE firms ADD COLUMN id_provider TEXT;

-- Checks recorded before this change count as signed off by whoever recorded them.
INSERT INTO cdd_checks (firm_id, client_id, status, method, verified_on, identity_verified, risk_level,
                        signed_off_by, signed_off_at, review_due, created_by, notes)
SELECT c.firm_id, c.id, 'signed_off', c.id_method, c.id_verified_on, true, COALESCE(c.risk_level, 'low'),
       c.id_verified_by, c.id_verified_on::timestamptz,
       (c.id_verified_on + (CASE WHEN c.risk_level = 'high' THEN 12 ELSE 36 END) * INTERVAL '1 month')::date,
       c.id_verified_by, 'Recorded before the due diligence checklist was introduced'
FROM clients c WHERE c.id_verified_on IS NOT NULL;

UPDATE clients SET id_review_due = (id_verified_on + (CASE WHEN risk_level = 'high' THEN 12 ELSE 36 END) * INTERVAL '1 month')::date
WHERE id_verified_on IS NOT NULL;
