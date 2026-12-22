-- Local PGlite fixture only. Do not copy to production without rollout approval.
BEGIN;
SET LOCAL lock_timeout = '2s';
ALTER TABLE public.wishlist_items
  ADD COLUMN estimated_price_kopecks integer,
  ADD CONSTRAINT wishlist_items_estimated_price_range
  CHECK (estimated_price_kopecks IS NULL OR estimated_price_kopecks BETWEEN 0 AND 999999999) NOT VALID;
COMMIT;
