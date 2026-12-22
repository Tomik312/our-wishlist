BEGIN;
SET LOCAL lock_timeout='2s';
ALTER TABLE public.wishlist_items VALIDATE CONSTRAINT wishlist_items_planned_for_supported;
COMMIT;
