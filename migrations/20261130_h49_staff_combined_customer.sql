drop function if exists public.create_combined_booking(jsonb);

create function public.create_combined_booking(p_reservations jsonb, p_user_id uuid)
returns jsonb
language plpgsql
security definer
 set search_path = pg_catalog, public, pg_temp
as $$
declare
  v_actor uuid := auth.uid();
  v_actor_role text;
  v_target_role text;
  v_cb public.combined_booking;
  v_res jsonb;
begin
  if v_actor is null then
    raise exception 'Not authenticated' using errcode = '42501';
  end if;

  select r.role_name into v_actor_role
  from public."user" u join public.role r on r.role_id = u.role_id
  where u.user_id = v_actor;
  select r.role_name into v_target_role
  from public."user" u join public.role r on r.role_id = u.role_id
  where u.user_id = p_user_id;

  if v_target_role is distinct from 'Customer' then
    raise exception 'user_id must identify an existing Customer user' using errcode = '22023';
  end if;
  if v_actor_role is null or v_actor_role not in ('Customer', 'Staff', 'Admin') then
    raise exception 'Insufficient permissions' using errcode = '42501';
  end if;
  if v_actor_role = 'Customer' and p_user_id is distinct from v_actor then
    raise exception 'Customers may only create bookings for themselves' using errcode = '42501';
  end if;

  if jsonb_typeof(p_reservations) is distinct from 'array'
     or jsonb_array_length(p_reservations) <> 2
     or (select count(*) from jsonb_array_elements(p_reservations) e
         where e->>'reservation_type' = 'HOTEL' and e->>'room_id' is not null) <> 1
     or (select count(*) from jsonb_array_elements(p_reservations) e
         where e->>'reservation_type' = 'RESTAURANT' and e->>'table_id' is not null) <> 1 then
    raise exception 'Combined booking requires exactly 1 room and 1 table' using errcode = '22023';
  end if;

  insert into public.combined_booking (user_id, status) values (p_user_id, 'Pending') returning * into v_cb;
  insert into public.reservation (user_id, reservation_type, room_id, table_id, check_in_date, check_out_date,
    reservation_date, start_time, end_time, status, special_request, combined_booking_id)
  select p_user_id, r.reservation_type,
    case when r.reservation_type = 'HOTEL' then r.room_id end,
    case when r.reservation_type = 'RESTAURANT' then r.table_id end,
    r.check_in_date, r.check_out_date, r.reservation_date, r.start_time, r.end_time,
    'Pending', r.special_request, v_cb.combined_booking_id
  from jsonb_to_recordset(p_reservations) as r(reservation_type varchar, room_id bigint, table_id bigint,
    check_in_date date, check_out_date date, reservation_date date, start_time time, end_time time, special_request text);

  insert into public.reservation_status_history (reservation_id, changed_by, status, remarks)
  select reservation_id, v_actor, 'Pending', 'Reservation created through combined booking'
  from public.reservation where combined_booking_id = v_cb.combined_booking_id;

  select jsonb_agg(to_jsonb(x) order by x.reservation_id) into v_res
  from public.reservation x where x.combined_booking_id = v_cb.combined_booking_id;
  return to_jsonb(v_cb) || jsonb_build_object('reservations', v_res);
end;
$$;

revoke all on function public.create_combined_booking(jsonb, uuid) from public, anon;
grant execute on function public.create_combined_booking(jsonb, uuid) to authenticated;
