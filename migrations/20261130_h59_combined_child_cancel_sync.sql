create or replace function public.change_reservation_status_with_history(
  p_reservation_id bigint,
  p_status text,
  p_remarks text,
  p_changed_by uuid
)
returns public.reservation
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_actor uuid := auth.uid();
  v_reservation public.reservation;
  v_combined_booking_id bigint;
  v_row_count bigint;
begin
  if v_actor is null or p_changed_by is distinct from v_actor then
    raise exception 'Not authenticated' using errcode = '42501';
  end if;

  select combined_booking_id
  into v_combined_booking_id
  from public.reservation
  where reservation_id = p_reservation_id;

  if not found then
    raise exception 'Reservation not found' using errcode = 'P0002';
  end if;

  if v_combined_booking_id is not null and p_status = 'Cancelled' then
    perform 1
    from public.combined_booking
    where combined_booking_id = v_combined_booking_id
    for update;
  end if;

  select *
  into v_reservation
  from public.reservation
  where reservation_id = p_reservation_id
  for update;

  if not found then
    raise exception 'Reservation not found' using errcode = 'P0002';
  end if;

  if not (
    (v_reservation.status = 'Pending' and p_status in ('Confirmed', 'Rejected', 'Cancelled'))
    or (v_reservation.status = 'Confirmed' and p_status in ('Completed', 'Cancelled'))
  ) then
    raise exception 'Invalid reservation status transition: % to %', v_reservation.status, p_status
      using errcode = '22023';
  end if;

  update public.reservation
  set status = p_status,
      updated_at = now()
  where reservation_id = p_reservation_id
  returning * into v_reservation;

  get diagnostics v_row_count = row_count;
  if v_row_count = 0 then
    raise exception 'FORBIDDEN: Reservation update not permitted' using errcode = 'P0001';
  end if;

  if v_reservation.combined_booking_id is not null
    and p_status = 'Cancelled'
    and not exists (
      select 1
      from public.reservation
      where combined_booking_id = v_reservation.combined_booking_id
        and status <> 'Cancelled'
    ) then
    update public.combined_booking
    set status = 'Cancelled'
    where combined_booking_id = v_reservation.combined_booking_id;
  end if;

  insert into public.reservation_status_history
    (reservation_id, changed_by, status, remarks)
  values
    (p_reservation_id, v_actor, p_status, p_remarks);

  return v_reservation;
end;
$$;

revoke all on function public.change_reservation_status_with_history(bigint, text, text, uuid)
  from public, anon;
grant execute on function public.change_reservation_status_with_history(bigint, text, text, uuid)
  to authenticated;
