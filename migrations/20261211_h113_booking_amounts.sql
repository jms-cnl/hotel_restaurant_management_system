-- H113 booking amounts: Senior Citizen / PWD discount and 50% down payment, stored on each reservation row.
-- Apply manually in the Supabase SQL Editor (run AFTER 20261211_h113_room_calendar.sql).
-- Idempotent: ADD COLUMN IF NOT EXISTS, constraints dropped and re-added, CREATE OR REPLACE; safe to run again.
-- Existing rows keep NULL amounts (legacy). The mock payment guard trigger (reservation_mock_payment_guard) is not changed.
-- The backend computes every amount; this file only stores them (and create_combined_booking now passes them through).
BEGIN;

ALTER TABLE public.reservation
    ADD COLUMN IF NOT EXISTS senior_pwd_discount boolean NOT NULL DEFAULT false,
    ADD COLUMN IF NOT EXISTS subtotal_amount numeric(12,2),
    ADD COLUMN IF NOT EXISTS discount_amount numeric(12,2) NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS total_amount numeric(12,2),
    ADD COLUMN IF NOT EXISTS amount_paid numeric(12,2),
    ADD COLUMN IF NOT EXISTS balance_due numeric(12,2);

ALTER TABLE public.reservation DROP CONSTRAINT IF EXISTS reservation_amounts_non_negative;
ALTER TABLE public.reservation ADD CONSTRAINT reservation_amounts_non_negative CHECK (
    (subtotal_amount IS NULL OR subtotal_amount >= 0)
    AND discount_amount >= 0
    AND (total_amount IS NULL OR total_amount >= 0)
    AND (amount_paid IS NULL OR amount_paid >= 0)
    AND (balance_due IS NULL OR balance_due >= 0)
);

ALTER TABLE public.reservation DROP CONSTRAINT IF EXISTS reservation_senior_pwd_hotel_only;
ALTER TABLE public.reservation ADD CONSTRAINT reservation_senior_pwd_hotel_only CHECK (
    NOT senior_pwd_discount OR reservation_type = 'HOTEL'
);

-- Same contract as 20261201_n8b_combined_mock_payment.sql, plus the H113 amount columns on both child rows.
CREATE OR REPLACE FUNCTION public.create_combined_booking(p_reservations jsonb, p_user_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  v_actor uuid := auth.uid();
  v_actor_role text;
  v_target_role text;
  v_cb public.combined_booking;
  v_res jsonb;
  v_payment_status text;
  v_payment_reference text;
BEGIN
  IF v_actor IS NULL THEN
    RAISE EXCEPTION 'Not authenticated' USING ERRCODE = '42501';
  END IF;

  SELECT r.role_name INTO v_actor_role
  FROM public."user" u JOIN public.role r ON r.role_id = u.role_id
  WHERE u.user_id = v_actor;
  SELECT r.role_name INTO v_target_role
  FROM public."user" u JOIN public.role r ON r.role_id = u.role_id
  WHERE u.user_id = p_user_id;

  IF v_target_role IS DISTINCT FROM 'Customer' THEN
    RAISE EXCEPTION 'user_id must identify an existing Customer user' USING ERRCODE = '22023';
  END IF;
  IF v_actor_role IS NULL OR v_actor_role NOT IN ('Customer', 'Staff', 'Admin') THEN
    RAISE EXCEPTION 'Insufficient permissions' USING ERRCODE = '42501';
  END IF;
  IF v_actor_role = 'Customer' AND p_user_id IS DISTINCT FROM v_actor THEN
    RAISE EXCEPTION 'Customers may only create bookings for themselves' USING ERRCODE = '42501';
  END IF;

  IF jsonb_typeof(p_reservations) IS DISTINCT FROM 'array'
     OR jsonb_array_length(p_reservations) <> 2
     OR (SELECT count(*) FROM jsonb_array_elements(p_reservations) e
         WHERE e->>'reservation_type' = 'HOTEL' AND e->>'room_id' IS NOT NULL) <> 1
     OR (SELECT count(*) FROM jsonb_array_elements(p_reservations) e
         WHERE e->>'reservation_type' = 'RESTAURANT' AND e->>'table_id' IS NOT NULL) <> 1 THEN
    RAISE EXCEPTION 'Combined booking requires exactly 1 room and 1 table' USING ERRCODE = '22023';
  END IF;

  v_payment_status := COALESCE(p_reservations->0->>'payment_status', 'unpaid');
  v_payment_reference := p_reservations->0->>'payment_reference';
  IF EXISTS (
    SELECT 1
    FROM jsonb_array_elements(p_reservations) e
    WHERE COALESCE(e->>'payment_status', 'unpaid') IS DISTINCT FROM v_payment_status
       OR (e->>'payment_reference') IS DISTINCT FROM v_payment_reference
  ) THEN
    RAISE EXCEPTION 'Combined booking payment fields must match across both reservations' USING ERRCODE = '22023';
  END IF;
  IF v_payment_status = 'unpaid' THEN
    IF v_payment_reference IS NOT NULL THEN
      RAISE EXCEPTION 'Unpaid bookings cannot have a payment reference' USING ERRCODE = '22023';
    END IF;
  ELSIF v_payment_status = 'paid' THEN
    IF v_payment_reference IS NULL OR v_payment_reference !~ '^MOCK-[A-Z0-9]{8}$' THEN
      RAISE EXCEPTION 'Paid bookings require a valid mock payment reference' USING ERRCODE = '22023';
    END IF;
  ELSE
    RAISE EXCEPTION 'Payment status must be unpaid or paid' USING ERRCODE = '22023';
  END IF;

  INSERT INTO public.combined_booking (user_id, status, payment_status, payment_reference)
  VALUES (p_user_id, 'Pending', v_payment_status, v_payment_reference)
  RETURNING * INTO v_cb;

  INSERT INTO public.reservation (user_id, reservation_type, room_id, table_id, check_in_date, check_out_date,
    reservation_date, start_time, end_time, status, special_request, combined_booking_id, payment_status, payment_reference,
    senior_pwd_discount, subtotal_amount, discount_amount, total_amount, amount_paid, balance_due)
  SELECT p_user_id, r.reservation_type,
    CASE WHEN r.reservation_type = 'HOTEL' THEN r.room_id END,
    CASE WHEN r.reservation_type = 'RESTAURANT' THEN r.table_id END,
    r.check_in_date, r.check_out_date, r.reservation_date, r.start_time, r.end_time,
    'Pending', r.special_request, v_cb.combined_booking_id, v_payment_status, v_payment_reference,
    COALESCE(r.senior_pwd_discount, false), r.subtotal_amount, COALESCE(r.discount_amount, 0), r.total_amount, r.amount_paid, r.balance_due
  FROM jsonb_to_recordset(p_reservations) AS r(reservation_type varchar, room_id bigint, table_id bigint,
    check_in_date date, check_out_date date, reservation_date date, start_time time, end_time time, special_request text,
    senior_pwd_discount boolean, subtotal_amount numeric, discount_amount numeric, total_amount numeric, amount_paid numeric, balance_due numeric);

  INSERT INTO public.reservation_status_history (reservation_id, changed_by, status, remarks)
  SELECT reservation_id, v_actor, 'Pending', 'Reservation created through combined booking'
  FROM public.reservation WHERE combined_booking_id = v_cb.combined_booking_id;

  SELECT jsonb_agg(to_jsonb(x) ORDER BY x.reservation_id) INTO v_res
  FROM public.reservation x WHERE x.combined_booking_id = v_cb.combined_booking_id;
  RETURN to_jsonb(v_cb) || jsonb_build_object('reservations', v_res);
END;
$$;

REVOKE ALL ON FUNCTION public.create_combined_booking(jsonb, uuid) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.create_combined_booking(jsonb, uuid) TO authenticated;

-- Post-apply verification: the six columns exist and both constraints are in place.
SELECT column_name, data_type, is_nullable, column_default
FROM information_schema.columns
WHERE table_schema = 'public' AND table_name = 'reservation'
  AND column_name IN ('senior_pwd_discount', 'subtotal_amount', 'discount_amount', 'total_amount', 'amount_paid', 'balance_due')
ORDER BY column_name;
SELECT conname FROM pg_constraint
WHERE conrelid = 'public.reservation'::regclass
  AND conname IN ('reservation_amounts_non_negative', 'reservation_senior_pwd_hotel_only');

COMMIT;

-- ROLLBACK (manual only; execute as a separate transaction if reverting this migration):
-- BEGIN;
-- re-run migrations/20261201_n8b_combined_mock_payment.sql to restore the previous create_combined_booking, then:
-- ALTER TABLE public.reservation DROP CONSTRAINT IF EXISTS reservation_senior_pwd_hotel_only;
-- ALTER TABLE public.reservation DROP CONSTRAINT IF EXISTS reservation_amounts_non_negative;
-- ALTER TABLE public.reservation DROP COLUMN IF EXISTS balance_due, DROP COLUMN IF EXISTS amount_paid,
--     DROP COLUMN IF EXISTS total_amount, DROP COLUMN IF EXISTS discount_amount,
--     DROP COLUMN IF EXISTS subtotal_amount, DROP COLUMN IF EXISTS senior_pwd_discount;
-- COMMIT;
