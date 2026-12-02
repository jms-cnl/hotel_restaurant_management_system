-- H61 U7 demo data corrections. Apply manually in Supabase SQL Editor after review.
-- Begin one atomic transaction so all guarded changes are committed together.
BEGIN;

-- Correct Room 101 only if its identity and old price still match the reviewed live row.
UPDATE public.room
SET price_per_night = 2500.00
WHERE room_id = 9
  AND hotel_id = 8
  AND room_number = '101'
  AND room_type = 'Standard'
  AND capacity = 2
  AND price_per_night = 1000.00;

-- Set the reviewed contact number only while the hotel row still has the placeholder value.
UPDATE public.hotel
SET contact_number = '(046) 123 4567'
WHERE hotel_id = 8
  AND name = 'Maison Valment'
  AND address = 'Silang, Cavite'
  AND contact_number = 'To be updated';

-- Correct The Grand Dutchess location only while its old address remains unchanged.
UPDATE public.restaurant
SET address = 'Silang, Cavite'
WHERE restaurant_id = 3
  AND name = 'The Grand Dutchess'
  AND hotel_id = 8
  AND address = 'Riego De Dios, Tanza, Cavite';

-- Delete the unreferenced Grand Dutchess test table only if its reviewed row is unchanged
-- and no reservation, media, or table amenity has appeared since the live check.
DELETE FROM public.restaurant_table AS target
WHERE target.table_id = 7
  AND target.restaurant_id = 3
  AND target.table_number = '69'
  AND target.capacity = 21
  AND target.status = 'Available'
  AND target.grace_period_minutes = 30
  AND NOT EXISTS (
      SELECT 1
      FROM public.reservation AS reservation_row
      WHERE reservation_row.table_id = target.table_id
  )
  AND NOT EXISTS (
      SELECT 1
      FROM public.media AS media_row
      WHERE media_row.table_id = target.table_id
  )
  AND NOT EXISTS (
      SELECT 1
      FROM public.table_amenity AS amenity_row
      WHERE amenity_row.table_id = target.table_id
  );

-- Keep Pirate Cove table_id 6 so reservation 32 and combined booking 7 retain their reference;
-- reuse table number 3 only if still unoccupied at this restaurant.
UPDATE public.restaurant_table AS target
SET table_number = '3',
    capacity = 8
WHERE target.table_id = 6
  AND target.restaurant_id = 6
  AND target.table_number = '67'
  AND target.capacity = 69
  AND target.status = 'Available'
  AND NOT EXISTS (
      SELECT 1
      FROM public.restaurant_table AS other_table
      WHERE other_table.restaurant_id = target.restaurant_id
        AND other_table.table_number = '3'
        AND other_table.table_id <> target.table_id
  );

-- Post-apply verification: Room 101 and the other Standard room prices.
SELECT hotel_id, room_id, room_number, room_type, price_per_night
FROM public.room
WHERE hotel_id = 8
  AND room_number IN ('101', '102', '103')
ORDER BY room_number;

-- Post-apply verification: hotel contact and Grand Dutchess address.
SELECT hotel_id, name, address, contact_number
FROM public.hotel
WHERE hotel_id = 8;

-- Post-apply verification: The Grand Dutchess location and hotel association.
SELECT restaurant_id, name, address, hotel_id
FROM public.restaurant
WHERE restaurant_id = 3;

-- Post-apply verification: Pirate Cove table number and capacity remain on table_id 6.
SELECT table_id, restaurant_id, table_number, capacity, status
FROM public.restaurant_table
WHERE table_id = 6
  AND restaurant_id = 6;

-- Post-apply verification: the deleted Grand Dutchess table should return no rows.
SELECT table_id, restaurant_id, table_number, capacity, status
FROM public.restaurant_table
WHERE restaurant_id = 3
  AND table_number = '69';

-- Post-apply verification: reservation 32 and combined booking 7 remain linked to table_id 6.
SELECT reservation_row.reservation_id, reservation_row.table_id,
       reservation_row.status AS reservation_status,
       reservation_row.combined_booking_id,
       booking.status AS combined_status
FROM public.reservation AS reservation_row
JOIN public.combined_booking AS booking
  ON booking.combined_booking_id = reservation_row.combined_booking_id
WHERE reservation_row.reservation_id = 32
  AND reservation_row.table_id = 6
  AND reservation_row.combined_booking_id = 7;

-- Commit the reviewed data changes after the verification result sets are returned.
COMMIT;

-- ROLLBACK (manual only; execute as a separate transaction if reverting this migration):
-- BEGIN;
-- UPDATE public.restaurant_table
-- SET table_number = '67', capacity = 69
-- WHERE table_id = 6 AND restaurant_id = 6
--   AND table_number = '3' AND capacity = 8
--   AND NOT EXISTS (
--       SELECT 1 FROM public.restaurant_table AS other_table
--       WHERE other_table.restaurant_id = 6
--         AND other_table.table_number = '67'
--         AND other_table.table_id <> 6
--   );
-- INSERT INTO public.restaurant_table
--     (table_id, restaurant_id, table_number, capacity, status, grace_period_minutes)
-- VALUES (7, 3, '69', 21, 'Available', 30);
-- UPDATE public.restaurant
-- SET address = 'Riego De Dios, Tanza, Cavite'
-- WHERE restaurant_id = 3 AND name = 'The Grand Dutchess'
--   AND hotel_id = 8 AND address = 'Silang, Cavite';
-- UPDATE public.hotel
-- SET contact_number = 'To be updated'
-- WHERE hotel_id = 8 AND name = 'Maison Valment'
--   AND address = 'Silang, Cavite' AND contact_number = '(046) 123 4567';
-- UPDATE public.room
-- SET price_per_night = 1000.00
-- WHERE room_id = 9 AND hotel_id = 8 AND room_number = '101'
--   AND room_type = 'Standard' AND capacity = 2
--   AND price_per_night = 2500.00;
-- COMMIT;
