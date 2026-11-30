begin;

do $$
declare
  v_hotel_id bigint;
begin
  select hotel_id
  into v_hotel_id
  from public.hotel;

  if not found then
    raise exception 'H55 demo inventory requires the singleton hotel to exist';
  end if;

  insert into public.room
    (hotel_id, room_number, room_type, capacity, price_per_night, status)
  select v_hotel_id, seed.room_number, seed.room_type, seed.capacity, seed.price_per_night, 'Available'
  from (values
    ('102', 'Standard', 2, 2500),
    ('103', 'Standard', 2, 2500),
    ('201', 'Deluxe', 3, 4000),
    ('202', 'Deluxe', 3, 4000),
    ('301', 'Suite', 4, 6500)
  ) as seed(room_number, room_type, capacity, price_per_night)
  where not exists (
    select 1
    from public.room existing
    where existing.hotel_id = v_hotel_id
      and existing.room_number = seed.room_number
  );

  insert into public.restaurant_table
    (restaurant_id, table_number, capacity, status)
  select r.restaurant_id, seed.table_number, seed.capacity, 'Available'
  from (values
    ('The Grand Dutchess', '1', 4),
    ('The Grand Dutchess', '2', 6),
    ('Pirate Cove Inc.', '1', 4),
    ('Pirate Cove Inc.', '2', 6)
  ) as seed(restaurant_name, table_number, capacity)
  join public.restaurant r on r.name = seed.restaurant_name
  where not exists (
    select 1
    from public.restaurant_table existing
    where existing.restaurant_id = r.restaurant_id
      and existing.table_number = seed.table_number
  );
end;
$$;

commit;
