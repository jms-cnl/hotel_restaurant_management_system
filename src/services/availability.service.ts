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
