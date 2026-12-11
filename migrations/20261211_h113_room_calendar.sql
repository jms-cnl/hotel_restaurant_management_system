-- H113 room availability calendar: booked nights for one room.
-- Apply manually in the Supabase SQL Editor (run this file BEFORE 20261211_h113_booking_amounts.sql).
-- Idempotent: CREATE OR REPLACE, safe to run again. Returns dates only, never guest data.
BEGIN;

CREATE OR REPLACE FUNCTION public.get_room_booked_dates(
    p_room_id bigint,
    p_from date,
    p_to date
)
RETURNS TABLE(booked_date date)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $function$
BEGIN
    IF auth.uid() IS NULL THEN
        RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501';
    END IF;

    IF p_room_id IS NULL OR p_from IS NULL OR p_to IS NULL
       OR p_to <= p_from
       OR p_to - p_from > 93 THEN
        RAISE EXCEPTION 'Invalid calendar date range' USING ERRCODE = '22023';
    END IF;

    -- Each night d with p_from <= d < p_to covered by a blocking HOTEL reservation (check_in_date <= d < check_out_date).
    RETURN QUERY
    SELECT DISTINCT night::date AS booked_date
    FROM public.reservation AS reservation_row
    CROSS JOIN LATERAL generate_series(
        GREATEST(reservation_row.check_in_date, p_from),
        LEAST(reservation_row.check_out_date, p_to) - 1,
        interval '1 day'
    ) AS night
    WHERE reservation_row.reservation_type = 'HOTEL'
      AND reservation_row.room_id = p_room_id
      AND reservation_row.status IN ('Pending', 'Confirmed')
      AND reservation_row.check_in_date < p_to
      AND reservation_row.check_out_date > p_from
    ORDER BY booked_date;
END;
$function$;

REVOKE ALL ON FUNCTION public.get_room_booked_dates(bigint, date, date) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.get_room_booked_dates(bigint, date, date) FROM anon;
GRANT EXECUTE ON FUNCTION public.get_room_booked_dates(bigint, date, date) TO authenticated;

-- Post-apply verification: the exact function signature should resolve.
SELECT to_regprocedure('public.get_room_booked_dates(bigint, date, date)') AS function_signature;

-- Post-apply verification: authenticated can execute; anon and PUBLIC cannot.
SELECT
    has_function_privilege('authenticated', 'public.get_room_booked_dates(bigint, date, date)', 'EXECUTE') AS authenticated_can_execute,
    has_function_privilege('anon', 'public.get_room_booked_dates(bigint, date, date)', 'EXECUTE') AS anon_can_execute,
    EXISTS (
        SELECT 1
        FROM pg_proc AS function_row
        CROSS JOIN LATERAL aclexplode(COALESCE(function_row.proacl, acldefault('f', function_row.proowner))) AS privilege_row
        WHERE function_row.oid = to_regprocedure('public.get_room_booked_dates(bigint, date, date)')
          AND privilege_row.grantee = 0
          AND privilege_row.privilege_type = 'EXECUTE'
    ) AS public_can_execute;

COMMIT;

-- ROLLBACK (manual only; execute as a separate transaction if reverting this migration):
-- BEGIN;
-- DROP FUNCTION public.get_room_booked_dates(bigint, date, date);
-- COMMIT;
