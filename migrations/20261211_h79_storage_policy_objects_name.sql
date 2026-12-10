-- H79: qualify storage.objects.name in the reservation-media INSERT and UPDATE policies.
--
-- What: recreates "Admins can upload reservation media files" (INSERT) and
-- "Admins can update reservation media files" (UPDATE) on storage.objects, copied from
-- 20261105_admin_only_inventory_rls.sql with every object-path reference written as objects.name.
--
-- Why: the 20261105 policies used an unqualified `name` inside the EXISTS subqueries on
-- public.hotel and public.restaurant. Both tables have their own `name` column, so Postgres
-- resolved `name` to hotel.name / restaurant.name instead of objects.name. The path check never
-- matched, and hotel and restaurant uploads failed with 403
-- "new row violates row-level security policy".
--
-- Already applied in Supabase Dec 11, 2026; idempotent (DROP POLICY IF EXISTS + CREATE POLICY).
-- The DELETE policy does not reference name and is unchanged.

BEGIN;

DROP POLICY IF EXISTS "Admins can upload reservation media files" ON storage.objects;
CREATE POLICY "Admins can upload reservation media files"
    ON storage.objects FOR INSERT TO authenticated
    WITH CHECK (
        bucket_id = 'reservation-media'
        AND objects.name ~ '^(hotels|restaurants|rooms|tables)/[0-9]+/[0-9a-f-]+\.(jpg|png|webp)$'
        AND (
            (split_part(objects.name, '/', 1) = 'hotels' AND EXISTS (SELECT 1 FROM public.hotel h WHERE h.hotel_id = CASE WHEN split_part(objects.name, '/', 2) ~ '^[0-9]+$' THEN split_part(objects.name, '/', 2)::bigint END))
            OR (split_part(objects.name, '/', 1) = 'restaurants' AND EXISTS (SELECT 1 FROM public.restaurant r WHERE r.restaurant_id = CASE WHEN split_part(objects.name, '/', 2) ~ '^[0-9]+$' THEN split_part(objects.name, '/', 2)::bigint END))
            OR (split_part(objects.name, '/', 1) = 'rooms' AND EXISTS (SELECT 1 FROM public.room rm WHERE rm.room_id = CASE WHEN split_part(objects.name, '/', 2) ~ '^[0-9]+$' THEN split_part(objects.name, '/', 2)::bigint END))
            OR (split_part(objects.name, '/', 1) = 'tables' AND EXISTS (SELECT 1 FROM public.restaurant_table t WHERE t.table_id = CASE WHEN split_part(objects.name, '/', 2) ~ '^[0-9]+$' THEN split_part(objects.name, '/', 2)::bigint END))
        )
        AND public.is_admin()
    );

DROP POLICY IF EXISTS "Admins can update reservation media files" ON storage.objects;
CREATE POLICY "Admins can update reservation media files"
    ON storage.objects FOR UPDATE TO authenticated
    USING (
        bucket_id = 'reservation-media'
        AND objects.name ~ '^(hotels|restaurants|rooms|tables)/[0-9]+/[0-9a-f-]+\.(jpg|png|webp)$'
        AND public.is_admin()
    )
    WITH CHECK (
        bucket_id = 'reservation-media'
        AND objects.name ~ '^(hotels|restaurants|rooms|tables)/[0-9]+/[0-9a-f-]+\.(jpg|png|webp)$'
        AND (
            (split_part(objects.name, '/', 1) = 'hotels' AND EXISTS (SELECT 1 FROM public.hotel h WHERE h.hotel_id = CASE WHEN split_part(objects.name, '/', 2) ~ '^[0-9]+$' THEN split_part(objects.name, '/', 2)::bigint END))
            OR (split_part(objects.name, '/', 1) = 'restaurants' AND EXISTS (SELECT 1 FROM public.restaurant r WHERE r.restaurant_id = CASE WHEN split_part(objects.name, '/', 2) ~ '^[0-9]+$' THEN split_part(objects.name, '/', 2)::bigint END))
            OR (split_part(objects.name, '/', 1) = 'rooms' AND EXISTS (SELECT 1 FROM public.room rm WHERE rm.room_id = CASE WHEN split_part(objects.name, '/', 2) ~ '^[0-9]+$' THEN split_part(objects.name, '/', 2)::bigint END))
            OR (split_part(objects.name, '/', 1) = 'tables' AND EXISTS (SELECT 1 FROM public.restaurant_table t WHERE t.table_id = CASE WHEN split_part(objects.name, '/', 2) ~ '^[0-9]+$' THEN split_part(objects.name, '/', 2)::bigint END))
        )
        AND public.is_admin()
    );

COMMIT;

-- Post-apply verification (run manually): both rows should show objects.name in qual / with_check.
-- SELECT policyname, cmd, roles, qual, with_check
--   FROM pg_policies
--  WHERE schemaname = 'storage'
--    AND tablename = 'objects'
--    AND policyname IN ('Admins can upload reservation media files', 'Admins can update reservation media files');
