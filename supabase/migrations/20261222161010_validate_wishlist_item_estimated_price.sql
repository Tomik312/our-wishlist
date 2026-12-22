-- Separate phase: preserve nullable old rows; no backfill or permission changes.
BEGIN;
SET LOCAL lock_timeout = '2s';
ALTER TABLE public.wishlist_items VALIDATE CONSTRAINT wishlist_items_estimated_price_range;
COMMIT;
