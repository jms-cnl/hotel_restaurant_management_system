import type { Request } from "express";
import { getRequestSupabase } from "../config/supabase.js";
import { getAssignedRestaurantIds, RestaurantAccessError } from "../middleware/restaurant-access.middleware.js";
import { ReservationError, validateAvailabilityDateFilters } from "./reservation.service.js";

export const getUnavailableResources = async (query: Record<string, unknown>, req: Request) => {
    const filters = validateAvailabilityDateFilters(query);
    const client = getRequestSupabase(req);
    const { data, error } = await client.rpc("get_unavailable_resources", {
        p_check_in: filters.check_in,
        p_check_out: filters.check_out,
        p_reservation_date: filters.reservation_date,
        p_start_time: filters.start_time,
        p_end_time: filters.end_time
    });
    if (error) {
        if (error.code === "22023") throw new ReservationError("Invalid availability date or time range");
        if (error.code === "42501") throw new ReservationError("Not authorized to check availability", 403);
        throw error;
    }

    const rows = (data ?? []) as Array<{ resource_type?: string; resource_id?: number | string }>;
    const unavailableRoomIds = [...new Set(rows.filter((row) => row.resource_type === "room")
        .map((row) => Number(row.resource_id)).filter((id) => Number.isSafeInteger(id) && id > 0))];
    let unavailableTableIds = [...new Set(rows.filter((row) => row.resource_type === "table")
        .map((row) => Number(row.resource_id)).filter((id) => Number.isSafeInteger(id) && id > 0))];

    if (req.auth?.roleName.toLowerCase() === "staff" && unavailableTableIds.length) {
        const assignedRestaurantIds = await getAssignedRestaurantIds(req);
        if (!assignedRestaurantIds.length) unavailableTableIds = [];
        else {
            const { data: tables, error: tablesError } = await client.from("restaurant_table")
                .select("table_id")
                .in("restaurant_id", assignedRestaurantIds)
                .in("table_id", unavailableTableIds);
            if (tablesError) throw new RestaurantAccessError("Unable to verify restaurant access", 500);
            const assignedTableIds = new Set((tables ?? []).map((table) => Number(table.table_id)));
            unavailableTableIds = unavailableTableIds.filter((id) => assignedTableIds.has(id));
        }
    }

    return { unavailableRoomIds, unavailableTableIds };
};

/** H113 room calendar: at most 93 nights per request (the SQL function enforces the same limit). */
export const CALENDAR_MAX_DAYS = 93;
const DAY_MS = 86_400_000;
const isCalendarDate = (value: unknown): value is string => {
    if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
    const parsed = new Date(`${value}T00:00:00Z`);
    return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
};

export const validateRoomCalendarQuery = (query: Record<string, unknown>) => {
    const roomText = query.room_id;
    if (typeof roomText !== "string" || !/^\d+$/.test(roomText) || !Number.isSafeInteger(Number(roomText)) || Number(roomText) <= 0) {
        throw new ReservationError("room_id must be a positive whole number");
    }
    const { from, to } = query;
    if (!isCalendarDate(from) || !isCalendarDate(to)) throw new ReservationError("from and to must be dates in YYYY-MM-DD format");
    if (to <= from) throw new ReservationError("to must be after from");
    if ((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY_MS > CALENDAR_MAX_DAYS) {
        throw new ReservationError(`The calendar range must not exceed ${CALENDAR_MAX_DAYS} days`);
    }
    return { roomId: Number(roomText), from, to };
};

/** Booked nights (from <= night < to) for one room: dates only, never guest data. */
export const getRoomCalendar = async (query: Record<string, unknown>, req: Request) => {
    const { roomId, from, to } = validateRoomCalendarQuery(query);
    const { data, error } = await getRequestSupabase(req).rpc("get_room_booked_dates", { p_room_id: roomId, p_from: from, p_to: to });
    if (error) {
        if (error.code === "22023") throw new ReservationError("Invalid calendar date range");
        if (error.code === "42501") throw new ReservationError("Not authorized to check availability", 403);
        throw error;
    }
    const bookedDates = [...new Set(((data ?? []) as Array<{ booked_date?: unknown }>)
        .map((row) => typeof row.booked_date === "string" ? row.booked_date.slice(0, 10) : "")
        .filter((date) => isCalendarDate(date) && date >= from && date < to))].sort();
    return { roomId, from, to, bookedDates };
};
