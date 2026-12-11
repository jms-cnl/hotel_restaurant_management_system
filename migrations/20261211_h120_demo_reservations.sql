-- H120 demo reservations: about 15 demo Customers and about 200 reservations (180 in the last 90 days, 20 in the next 28)
-- Apply manually in the Supabase SQL Editor, once, AFTER 20261211_h119_room_check_times.sql.
-- Every demo row is tagged: demo users use the @demo.maisonvalment.test domain and every demo reservation's
-- special_request starts with "[DEMO]". Idempotent: if any [DEMO] reservation exists the script inserts nothing.
-- Mix: about 45% HOTEL, 40% RESTAURANT, 15% combined (one combined_booking with a HOTEL and a RESTAURANT child).
-- Statuses use only the values the app uses: past rows Completed (most), Cancelled, Rejected; future rows Pending/Confirmed.
-- No overlaps: every room stay and table slot is placed only where no Pending/Confirmed/Completed reservation already
-- holds that room or table (real or demo), so reservation_room_no_overlap / reservation_table_no_overlap never fire;
-- a reservation with no free room or table is skipped.
-- Amounts follow H113: room subtotal = price_per_night x nights, Senior/PWD (about 10% of stays) takes 20% off,
-- paid rows pay a 50% down payment (balance the rest); a table is a fixed 500 deposit. Paid rows carry MOCK-XXXXXXXX.
-- Cancelled and Rejected rows are stored unpaid (nothing collected) so no refund state is needed.
BEGIN;

DO $$
DECLARE
  v_customer_role bigint;
  v_admin uuid;
  v_users uuid[] := ARRAY[]::uuid[];
  v_uid uuid;
  v_email text;
  v_first text[] := ARRAY['Andrea','Bea','Carlo','Dana','Elijah','Faith','Gabriel','Hannah','Ivan','Julia','Kevin','Lara','Miguel','Nina','Oscar'];
  v_last text[] := ARRAY['Reyes','Santos','Cruz','Bautista','Garcia','Mendoza','Torres','Flores','Ramos','Aquino','Navarro','Castillo','Villanueva','Domingo','Lim'];
  v_notes text[] := ARRAY['Late arrival','Quiet room please','Anniversary','Birthday dinner','Window seat','Extra pillows','Business trip','Family visit','Vegetarian meal','No special request'];
  v_rooms record;
  v_room_ids bigint[];
  v_room_prices numeric[];
  v_table_ids bigint[];
  v_today date := (now() AT TIME ZONE 'Asia/Manila')::date;
  v_now timestamptz := now();
  i int;
  j int;
  v_kind text;
  v_past boolean;
  v_start date;
  v_nights int;
  v_room bigint;
  v_price numeric;
  v_table bigint;
  v_dining date;
  v_start_time time;
  v_end_time time;
  v_in time;
  v_out time;
  v_status text;
  v_paid boolean;
  v_reference text;
  v_senior boolean;
  v_subtotal numeric;
  v_discount numeric;
  v_total numeric;
  v_down numeric;
  v_created timestamptz;
  v_decided timestamptz;
  v_combined bigint;
  v_res bigint;
  v_res2 bigint;
  v_note text;
BEGIN
  IF EXISTS (SELECT 1 FROM public.reservation WHERE special_request LIKE '[DEMO]%') THEN
    RAISE NOTICE 'H120 demo reservations already exist; nothing inserted.';
    RETURN;
  END IF;
  PERFORM setseed(0.120);

  SELECT role_id INTO v_customer_role FROM public.role WHERE role_name = 'Customer';
  IF v_customer_role IS NULL THEN RAISE EXCEPTION 'Customer role not found'; END IF;
  SELECT u.user_id INTO v_admin FROM public."user" u JOIN public.role r ON r.role_id = u.role_id WHERE r.role_name = 'Admin' ORDER BY u.created_at LIMIT 1;

  -- Demo Customers: reused when the email already exists. The auth row (no usable password) lets the profile trigger,
  -- if present, create public."user"; the INSERT ... ON CONFLICT below covers a project without that trigger.
  FOR i IN 1..15 LOOP
    v_email := format('guest%s@demo.maisonvalment.test', lpad(i::text, 2, '0'));
    SELECT user_id INTO v_uid FROM public."user" WHERE lower(email) = v_email;
    IF v_uid IS NULL THEN
      SELECT id INTO v_uid FROM auth.users WHERE lower(email) = v_email;
      IF v_uid IS NULL THEN
        v_uid := gen_random_uuid();
        INSERT INTO auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
          raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
        VALUES ('00000000-0000-0000-0000-000000000000', v_uid, 'authenticated', 'authenticated', v_email, '', v_now,
          '{"provider":"email","providers":["email"]}'::jsonb,
          jsonb_build_object('first_name', v_first[i], 'last_name', v_last[i]),
          v_now - interval '120 days', v_now);
      END IF;
      INSERT INTO public."user" (user_id, first_name, last_name, email, role_id)
      VALUES (v_uid, v_first[i], v_last[i], v_email, v_customer_role)
      ON CONFLICT (user_id) DO NOTHING;
    END IF;
    UPDATE public."user" SET role_id = v_customer_role WHERE user_id = v_uid AND role_id IS DISTINCT FROM v_customer_role;
    v_users := array_append(v_users, v_uid);
  END LOOP;
  IF v_admin IS NULL THEN v_admin := v_users[1]; END IF;

  SELECT array_agg(room_id ORDER BY room_id), array_agg(price_per_night ORDER BY room_id) INTO v_room_ids, v_room_prices
  FROM public.room WHERE status <> 'Maintenance' AND price_per_night IS NOT NULL;
  SELECT array_agg(table_id ORDER BY table_id) INTO v_table_ids FROM public.restaurant_table WHERE status <> 'Maintenance';
  IF v_room_ids IS NULL OR v_table_ids IS NULL THEN RAISE EXCEPTION 'Demo data needs at least one room and one table'; END IF;

  FOR i IN 1..200 LOOP
    -- Per block of 20: 9 HOTEL, 8 RESTAURANT, 3 combined.
    v_kind := CASE WHEN (i - 1) % 20 < 9 THEN 'HOTEL' WHEN (i - 1) % 20 < 17 THEN 'RESTAURANT' ELSE 'COMBINED' END;
    v_past := i <= 180;
    v_start := CASE WHEN v_past THEN v_today - 90 + ((i - 1) * 90 / 180) ELSE v_today + 1 + ((i - 181) * 27 / 20) END;
    v_nights := 1 + floor(random() * 4)::int;
    IF v_past AND v_start + v_nights > v_today THEN v_nights := greatest(1, v_today - v_start); END IF;
    v_uid := v_users[1 + floor(random() * 15)::int];
    v_status := CASE WHEN NOT v_past THEN (CASE WHEN random() < 0.55 THEN 'Confirmed' ELSE 'Pending' END)
                     WHEN random() < 0.80 THEN 'Completed' WHEN random() < 0.6 THEN 'Cancelled' ELSE 'Rejected' END;
    IF v_kind = 'COMBINED' AND v_status = 'Rejected' THEN v_status := 'Cancelled'; END IF;
    v_paid := v_status NOT IN ('Cancelled', 'Rejected') AND random() < 0.85;
    v_reference := CASE WHEN v_paid THEN 'MOCK-' || upper(substr(md5(random()::text || i::text), 1, 8)) END;
    v_created := least(v_now - interval '1 hour',
      (v_start::timestamp AT TIME ZONE 'Asia/Manila') - make_interval(days => 1 + floor(random() * 20)::int, hours => floor(random() * 12)::int));
    IF NOT v_past THEN v_created := v_now - make_interval(days => floor(random() * 14)::int, hours => 1 + floor(random() * 12)::int); END IF;
    v_decided := least(v_now, v_created + interval '1 day');
    v_note := '[DEMO] ' || v_notes[1 + floor(random() * 10)::int];
    v_room := NULL; v_table := NULL;

    -- A free room for [v_start, v_start + nights) and, for dining, a free table slot (1-2 hours, 11:00-21:00).
    IF v_kind IN ('HOTEL', 'COMBINED') THEN
      FOR j IN 0..array_length(v_room_ids, 1) - 1 LOOP
        v_room := v_room_ids[1 + (i + j) % array_length(v_room_ids, 1)];
        v_price := v_room_prices[1 + (i + j) % array_length(v_room_ids, 1)];
        EXIT WHEN NOT EXISTS (SELECT 1 FROM public.reservation r WHERE r.room_id = v_room AND r.reservation_type = 'HOTEL'
          AND r.status IN ('Pending', 'Confirmed', 'Completed') AND r.check_in_date < v_start + v_nights AND r.check_out_date > v_start);
        v_room := NULL;
      END LOOP;
      CONTINUE WHEN v_room IS NULL;
    END IF;
    IF v_kind IN ('RESTAURANT', 'COMBINED') THEN
      v_dining := CASE WHEN v_kind = 'COMBINED' THEN v_start + floor(random() * v_nights)::int ELSE v_start END;
      v_start_time := make_time(11 + floor(random() * 9)::int, CASE WHEN random() < 0.5 THEN 0 ELSE 30 END, 0);
      v_end_time := v_start_time + make_interval(hours => 1 + floor(random() * 2)::int);
      FOR j IN 0..array_length(v_table_ids, 1) - 1 LOOP
        v_table := v_table_ids[1 + (i + j) % array_length(v_table_ids, 1)];
        EXIT WHEN NOT EXISTS (SELECT 1 FROM public.reservation r WHERE r.table_id = v_table AND r.reservation_type = 'RESTAURANT'
          AND r.status IN ('Pending', 'Confirmed', 'Completed') AND r.reservation_date = v_dining
          AND r.start_time < v_end_time AND r.end_time > v_start_time);
        v_table := NULL;
      END LOOP;
      CONTINUE WHEN v_table IS NULL;
    END IF;

    v_combined := NULL;
    IF v_kind = 'COMBINED' THEN
      INSERT INTO public.combined_booking (user_id, status, payment_status, payment_reference, created_at)
      VALUES (v_uid, v_status, CASE WHEN v_paid THEN 'paid' ELSE 'unpaid' END, v_reference, v_created)
      RETURNING combined_booking_id INTO v_combined;
    END IF;

    v_res := NULL; v_res2 := NULL;
    IF v_kind IN ('HOTEL', 'COMBINED') THEN
      v_senior := random() < 0.10;
      v_subtotal := round(v_price * v_nights, 2);
      v_discount := CASE WHEN v_senior THEN round(v_subtotal * 0.20, 2) ELSE 0 END;
      v_total := v_subtotal - v_discount;
      v_down := round(v_total * 0.5, 2);
      v_in := CASE WHEN i % 7 = 0 THEN time '15:00' WHEN i % 11 = 0 THEN time '16:30' ELSE time '14:00' END;
      v_out := CASE WHEN i % 9 = 0 THEN time '11:00' WHEN i % 13 = 0 THEN time '10:00' ELSE time '12:00' END;
      INSERT INTO public.reservation (user_id, reservation_type, room_id, check_in_date, check_out_date, check_in_time, check_out_time,
        status, special_request, combined_booking_id, payment_status, payment_reference,
        senior_pwd_discount, subtotal_amount, discount_amount, total_amount, amount_paid, balance_due, created_at, updated_at)
      VALUES (v_uid, 'HOTEL', v_room, v_start, v_start + v_nights, v_in, v_out,
        v_status, v_note, v_combined, CASE WHEN v_paid THEN 'paid' ELSE 'unpaid' END, v_reference,
        v_senior, v_subtotal, v_discount, v_total, CASE WHEN v_paid THEN v_down ELSE 0 END, CASE WHEN v_paid THEN v_total - v_down ELSE v_total END,
        v_created, v_decided)
      RETURNING reservation_id INTO v_res;
    END IF;
    IF v_kind IN ('RESTAURANT', 'COMBINED') THEN
      INSERT INTO public.reservation (user_id, reservation_type, table_id, reservation_date, start_time, end_time,
        status, special_request, combined_booking_id, payment_status, payment_reference,
        senior_pwd_discount, subtotal_amount, discount_amount, total_amount, amount_paid, balance_due, created_at, updated_at)
      VALUES (v_uid, 'RESTAURANT', v_table, v_dining, v_start_time, v_end_time,
        v_status, v_note, v_combined, CASE WHEN v_paid THEN 'paid' ELSE 'unpaid' END, v_reference,
        false, 500, 0, 500, CASE WHEN v_paid THEN 500 ELSE 0 END, CASE WHEN v_paid THEN 0 ELSE 500 END,
        v_created, v_decided)
      RETURNING reservation_id INTO v_res2;
    END IF;

    -- History: created as Pending, then the decision (Confirmed / Rejected / Cancelled / Completed) a day later.
    INSERT INTO public.reservation_status_history (reservation_id, changed_by, status, remarks, changed_at)
    SELECT id, v_uid, 'Pending', '[DEMO] Reservation created', v_created FROM unnest(ARRAY[v_res, v_res2]) AS id WHERE id IS NOT NULL;
    IF v_status <> 'Pending' THEN
      INSERT INTO public.reservation_status_history (reservation_id, changed_by, status, remarks, changed_at)
      SELECT id, CASE WHEN v_status = 'Cancelled' THEN v_uid ELSE v_admin END, v_status, '[DEMO] Status ' || lower(v_status), v_decided
      FROM unnest(ARRAY[v_res, v_res2]) AS id WHERE id IS NOT NULL;
    END IF;
  END LOOP;
END;
$$;

-- Post-apply verification: demo rows by type and status, combined bookings, and revenue collected / still due.
SELECT reservation_type, status, count(*) AS reservations
FROM public.reservation WHERE special_request LIKE '[DEMO]%'
GROUP BY reservation_type, status ORDER BY reservation_type, status;
SELECT count(*) AS demo_combined_bookings
FROM public.combined_booking cb
WHERE EXISTS (SELECT 1 FROM public.reservation r WHERE r.combined_booking_id = cb.combined_booking_id AND r.special_request LIKE '[DEMO]%');
SELECT count(*) AS demo_users FROM public."user" WHERE email LIKE '%@demo.maisonvalment.test';
SELECT sum(total_amount) FILTER (WHERE status NOT IN ('Cancelled', 'Rejected')) AS booked_total,
       sum(amount_paid) AS amount_paid, sum(balance_due) FILTER (WHERE status NOT IN ('Cancelled', 'Rejected')) AS balance_due
FROM public.reservation WHERE special_request LIKE '[DEMO]%';

COMMIT;

-- CLEANUP (manual only; removes every demo row, children first; run as a separate transaction):
-- BEGIN;
-- DELETE FROM public.reservation_status_history WHERE reservation_id IN (SELECT reservation_id FROM public.reservation WHERE special_request LIKE '[DEMO]%');
-- DELETE FROM public.notification WHERE reservation_id IN (SELECT reservation_id FROM public.reservation WHERE special_request LIKE '[DEMO]%');
-- CREATE TEMP TABLE demo_combined ON COMMIT DROP AS SELECT DISTINCT combined_booking_id FROM public.reservation WHERE special_request LIKE '[DEMO]%' AND combined_booking_id IS NOT NULL;
-- DELETE FROM public.reservation WHERE special_request LIKE '[DEMO]%';
-- DELETE FROM public.combined_booking WHERE combined_booking_id IN (SELECT combined_booking_id FROM demo_combined);
-- DELETE FROM public.staff_restaurant_assignment WHERE user_id IN (SELECT user_id FROM public."user" WHERE email LIKE '%@demo.maisonvalment.test');
-- DELETE FROM public."user" WHERE email LIKE '%@demo.maisonvalment.test';
-- DELETE FROM auth.users WHERE email LIKE '%@demo.maisonvalment.test';
-- COMMIT;
