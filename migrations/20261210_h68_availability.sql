-- H68 date-aware availability lookup. Apply manually in Supabase SQL Editor.
BEGIN;

CREATE OR REPLACE FUNCTION public.get_unavailable_resources(
    p_check_in date,
    p_check_out date,
    p_reservation_date date,
    p_start_time time,
    p_end_time time
)
RETURNS TABLE(resource_type text, resource_id bigint)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $function$
BEGIN
    IF auth.uid() IS NULL THEN
        RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501';
    END IF;

    IF (p_check_in IS NOT NULL AND p_check_out IS NOT NULL AND p_check_out <= p_check_in)
       OR (p_start_time IS NOT NULL AND p_end_time IS NOT NULL AND p_end_time <= p_start_time)
       OR (p_check_in IS NULL AND p_check_out IS NULL
           AND p_reservation_date IS NULL AND p_start_time IS NULL AND p_end_time IS NULL) THEN
        RAISE EXCEPTION 'Invalid availability date or time range' USING ERRCODE = '22023';
    END IF;

    IF p_check_in IS NOT NULL AND p_check_out IS NOT NULL THEN
        RETURN QUERY
        SELECT DISTINCT 'room'::text, reservation_row.room_id::bigint
        FROM public.reservation AS reservation_row
        WHERE reservation_row.reservation_type = 'HOTEL'
          AND reservation_row.room_id IS NOT NULL
          AND reservation_row.status IN ('Pending', 'Confirmed')
          AND daterange(reservation_row.check_in_date, reservation_row.check_out_date, '[)')
              && daterange(p_check_in, p_check_out, '[)');
    END IF;

    IF p_reservation_date IS NOT NULL AND p_start_time IS NOT NULL AND p_end_time IS NOT NULL THEN
        RETURN QUERY
        SELECT DISTINCT 'table'::text, reservation_row.table_id::bigint
        FROM public.reservation AS reservation_row
        WHERE reservation_row.reservation_type = 'RESTAURANT'
          AND reservation_row.table_id IS NOT NULL
          AND reservation_row.status IN ('Pending', 'Confirmed')
          AND reservation_row.reservation_date = p_reservation_date
          AND tsrange(
                  reservation_row.reservation_date + reservation_row.start_time,
                  reservation_row.reservation_date + reservation_row.end_time,
                  '[)'
              ) && tsrange(p_reservation_date + p_start_time, p_reservation_date + p_end_time, '[)');
    END IF;
END;
$function$;

REVOKE ALL ON FUNCTION public.get_unavailable_resources(date, date, date, time, time) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.get_unavailable_resources(date, date, date, time, time) FROM anon;
GRANT EXECUTE ON FUNCTION public.get_unavailable_resources(date, date, date, time, time) TO authenticated;

-- Post-apply verification: the exact function signature should resolve.
SELECT to_regprocedure('public.get_unavailable_resources(date, date, date, time without time zone, time without time zone)') AS function_signature;

-- Post-apply verification: authenticated can execute; anon and PUBLIC cannot.
SELECT
    has_function_privilege('authenticated', 'public.get_unavailable_resources(date, date, date, time, time)', 'EXECUTE') AS authenticated_can_execute,
    has_function_privilege('anon', 'public.get_unavailable_resources(date, date, date, time, time)', 'EXECUTE') AS anon_can_execute,
    EXISTS (
        SELECT 1
        FROM pg_proc AS function_row
        CROSS JOIN LATERAL aclexplode(COALESCE(function_row.proacl, acldefault('f', function_row.proowner))) AS privilege_row
        WHERE function_row.oid = to_regprocedure('public.get_unavailable_resources(date, date, date, time, time)')
          AND privilege_row.grantee = 0
          AND privilege_row.privilege_type = 'EXECUTE'
    ) AS public_can_execute;

COMMIT;

-- ROLLBACK (manual only; execute as a separate transaction if reverting this migration):
-- BEGIN;
-- DROP FUNCTION public.get_unavailable_resources(date, date, date, time, time);
-- COMMIT;
