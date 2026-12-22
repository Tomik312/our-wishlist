-- Candidate only. Applied solely to an isolated in-memory test; NOT a release migration.
BEGIN;
SET LOCAL lock_timeout='2s';
ALTER TABLE public.wishlist_items
  ADD COLUMN planned_for date,
  ADD CONSTRAINT wishlist_items_planned_for_supported
    CHECK (planned_for IS NULL OR planned_for BETWEEN DATE '0001-01-01' AND DATE '9999-12-31') NOT VALID;
COMMIT;
