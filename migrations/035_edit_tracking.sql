-- Migration 035: who last edited a matter's or client's details, and when.
-- Used to warn someone saving changes over an edit another person made after
-- they opened the record ("Sarah changed the target completion date at 14:02").

ALTER TABLE matters ADD COLUMN last_edited_by UUID REFERENCES users(id) ON DELETE SET NULL;
ALTER TABLE matters ADD COLUMN last_edited_at TIMESTAMPTZ;
ALTER TABLE clients ADD COLUMN last_edited_by UUID REFERENCES users(id) ON DELETE SET NULL;
ALTER TABLE clients ADD COLUMN last_edited_at TIMESTAMPTZ;
