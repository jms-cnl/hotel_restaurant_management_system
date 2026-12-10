BEGIN;

DROP POLICY IF EXISTS "Public can view media" ON public.media;
CREATE POLICY "Public can view media"
    ON public.media FOR SELECT TO anon
    USING (true);

DROP POLICY IF EXISTS "Public can view reservation media files" ON storage.objects;
CREATE POLICY "Public can view reservation media files"
    ON storage.objects FOR SELECT TO anon
    USING (bucket_id = 'reservation-media');

COMMIT;

-- Post-apply verification: confirm both policies exist for anon SELECT.
SELECT schemaname, tablename, policyname, permissive, roles, cmd, qual
FROM pg_policies
WHERE (schemaname = 'public' AND tablename = 'media' AND policyname = 'Public can view media')
   OR (schemaname = 'storage' AND tablename = 'objects' AND policyname = 'Public can view reservation media files')
ORDER BY schemaname, tablename, policyname;

-- Manual rollback (run only if these C2a policies need to be removed):
-- DROP POLICY IF EXISTS "Public can view media" ON public.media;
-- DROP POLICY IF EXISTS "Public can view reservation media files" ON storage.objects;
