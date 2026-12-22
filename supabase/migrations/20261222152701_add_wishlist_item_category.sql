-- Private lab only: not an entry in supabase/migrations.
BEGIN;
SET LOCAL lock_timeout = '2s';
ALTER TABLE public.wishlist_items
  ADD COLUMN category_id text,
  ADD CONSTRAINT wishlist_items_category_id_check
    CHECK (category_id IS NULL OR category_id IN
      ('outdoors','food','culture','creative','travel','things')) NOT VALID;
COMMIT;
