-- A separate transaction: do not hold the expand lock while validating.
BEGIN;
SET LOCAL lock_timeout = '2s';
ALTER TABLE public.wishlist_items VALIDATE CONSTRAINT wishlist_items_category_id_check;
COMMIT;
