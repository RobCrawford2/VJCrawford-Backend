-- Migration 031: ordering searches online through a search provider
-- (InfoTrack, or the built-in demo provider used for testing).
--
-- search_orders: one order placed with a provider for a matter. `items` holds
-- each search in the order ({ searchId, type, productCode, providerItemRef,
-- status, cost, vat, documentId }); `provider_state` is the provider's own
-- bookkeeping (e.g. the demo provider's "results ready" flag).
-- searches gain the order they came from and the provider's reference.
-- integration_events keeps every call to and from a provider, for checking
-- what happened when something goes wrong.
-- firms.search_provider: which provider the firm orders through (none by default).

CREATE TABLE search_orders (
  id                 UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  matter_id          UUID NOT NULL REFERENCES matters(id) ON DELETE CASCADE,
  provider           TEXT NOT NULL,
  provider_order_id  TEXT,
  status             TEXT NOT NULL DEFAULT 'submitted'
                     CHECK (status IN ('submitted', 'in_progress', 'partly_complete', 'complete', 'failed', 'cancelled')),
  items              JSONB NOT NULL DEFAULT '[]',
  request            JSONB NOT NULL DEFAULT '{}',
  provider_state     JSONB NOT NULL DEFAULT '{}',
  total_cost         NUMERIC(12, 2) NOT NULL DEFAULT 0,
  last_error         TEXT,
  ordered_by         UUID REFERENCES users(id) ON DELETE SET NULL,
  ordered_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at         TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_search_orders_matter ON search_orders(matter_id);
CREATE UNIQUE INDEX idx_search_orders_provider_ref ON search_orders(provider, provider_order_id) WHERE provider_order_id IS NOT NULL;

ALTER TABLE searches
  ADD COLUMN order_id UUID REFERENCES search_orders(id) ON DELETE SET NULL,
  ADD COLUMN provider_ref TEXT;

CREATE TABLE integration_events (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  provider    TEXT NOT NULL,
  direction   TEXT NOT NULL CHECK (direction IN ('out', 'in')),
  order_id    UUID REFERENCES search_orders(id) ON DELETE SET NULL,
  summary     TEXT NOT NULL,
  payload     JSONB,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_integration_events_order ON integration_events(order_id);

ALTER TABLE firms ADD COLUMN search_provider TEXT;
