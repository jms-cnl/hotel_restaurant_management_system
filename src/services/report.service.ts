import { getRequestSupabase, supabase } from "../config/supabase.js";
import type { Request } from "express";
import { getAssignedRestaurantIds } from "../middleware/restaurant-access.middleware.js";

export const REPORT_STATUSES = ["Pending", "Confirmed", "Rejected", "Cancelled", "Completed"] as const;
export type ReportFilters = {
    dateFrom?: string | undefined;
    dateTo?: string | undefined;
    status?: string | undefined;
    type?: "HOTEL" | "RESTAURANT" | undefined;
    hotelId?: number | undefined;
    restaurantId?: number | undefined;
    roomId?: number | undefined;
    tableId?: number | undefined;
};

export class ReportError extends Error {
    constructor(message: string, public readonly statusCode = 400) {
        super(message);
        this.name = "ReportError";
    }
}

const parseDate = (value: string | undefined, name: string) => {
    if (!value) return undefined;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) throw new ReportError(`${name} must use YYYY-MM-DD format`);
    const date = new Date(`${value}T00:00:00Z`);
    if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== value) throw new ReportError(`${name} is invalid`);
    return value;
};

const parseId = (value: string | undefined, name: string) => {
    if (!value) return undefined;
    const id = Number(value);
    if (!Number.isInteger(id) || id <= 0) throw new ReportError(`${name} must be a positive integer`);
    return id;
};

export const parseReportFilters = (query: Record<string, unknown>): ReportFilters => {
    const dateFrom = parseDate(query.date_from?.toString(), "date_from");
    const dateTo = parseDate(query.date_to?.toString(), "date_to");
    if (dateFrom && dateTo && dateFrom > dateTo) throw new ReportError("date_from must not be after date_to");
    const status = query.status?.toString();
    if (status && !REPORT_STATUSES.includes(status as typeof REPORT_STATUSES[number])) throw new ReportError("status is invalid");
    const rawType = query.type?.toString().toUpperCase();
    if (rawType && rawType !== "HOTEL" && rawType !== "RESTAURANT") throw new ReportError("type must be HOTEL or RESTAURANT");
    return {
        dateFrom,
        dateTo,
        status,
        type: rawType as ReportFilters["type"],
        hotelId: parseId(query.hotel_id?.toString(), "hotel_id"),
        restaurantId: parseId(query.restaurant_id?.toString(), "restaurant_id"),
        roomId: parseId(query.room_id?.toString(), "room_id"),
        tableId: parseId(query.table_id?.toString(), "table_id")
    };
};

const getRelatedIds = async (filters: ReportFilters, client: typeof supabase) => {
    let roomIds: number[] | undefined;
    let tableIds: number[] | undefined;
    if (filters.hotelId !== undefined) {
        const { data, error } = await client.from("room").select("room_id").eq("hotel_id", filters.hotelId);
        if (error) throw error;
        roomIds = (data ?? []).map((room) => room.room_id);
    }
    if (filters.restaurantId !== undefined) {
        const { data, error } = await client.from("restaurant_table").select("table_id").eq("restaurant_id", filters.restaurantId);
        if (error) throw error;
        tableIds = (data ?? []).map((table) => table.table_id);
    }
    return { roomIds, tableIds };
};

const overlapsDateFilter = (reservation: Record<string, any>, filters: ReportFilters) => {
    if (reservation.reservation_type === "HOTEL") {
        if (filters.dateFrom && reservation.check_out_date && reservation.check_out_date <= filters.dateFrom) return false;
        if (filters.dateTo && reservation.check_in_date && reservation.check_in_date > filters.dateTo) return false;
        return true;
    }
    const reservationDate = reservation.reservation_date as string | null;
    return (!filters.dateFrom || Boolean(reservationDate && reservationDate >= filters.dateFrom)) &&
        (!filters.dateTo || Boolean(reservationDate && reservationDate <= filters.dateTo));
};

const projectFields = (row: any, fields: string[]) => row && Object.fromEntries(fields.filter((field) => row[field] !== undefined).map((field) => [field, row[field]]));
const projectRelation = (value: any, project: (row: any) => any) => Array.isArray(value) ? value.map(project) : value ? project(value) : value;

/** H113 stored amounts (NULL on legacy rows). */
const BOOKING_AMOUNT_COLUMNS = ["senior_pwd_discount", "subtotal_amount", "discount_amount", "total_amount", "amount_paid", "balance_due"];

const projectReportReservation = (reservation: Record<string, any>) => ({
    reservation_id: reservation.reservation_id,
    reservation_type: reservation.reservation_type,
    status: reservation.status,
    room_id: reservation.room_id,
    table_id: reservation.table_id,
    combined_booking_id: reservation.combined_booking_id,
    check_in_date: reservation.check_in_date,
    check_out_date: reservation.check_out_date,
    // H119 time in / time out beside the stay dates (null on legacy rows and table bookings).
    check_in_time: reservation.check_in_time ?? null,
    check_out_time: reservation.check_out_time ?? null,
    reservation_date: reservation.reservation_date,
    start_time: reservation.start_time,
    end_time: reservation.end_time,
    ...projectFields(reservation, BOOKING_AMOUNT_COLUMNS),
    room: projectRelation(reservation.room, (room) => projectFields(room, ["room_id", "room_number", "room_type", "price_per_night"])),
    restaurant_table: projectRelation(reservation.restaurant_table, (table) => ({
        ...projectFields(table, ["table_id", "table_number"]),
        restaurant: projectRelation(table.restaurant, (restaurant) => projectFields(restaurant, ["name"])),
    })),
});

export const getReservationRows = async (filters: ReportFilters = {}, req?: Request) => {
    const client = req ? getRequestSupabase(req) : supabase;
    const isStaff = req?.auth?.roleName.toLowerCase() === "staff";
    let assignedRestaurantIds: number[] | undefined;
    let assignedTableIds: number[] | undefined;
    if (isStaff) {
        assignedRestaurantIds = await getAssignedRestaurantIds(req!);
        if (filters.restaurantId !== undefined && !assignedRestaurantIds.includes(filters.restaurantId)) {
            throw new ReportError("Not assigned to this restaurant", 403);
        }
        if (assignedRestaurantIds.length === 0) {
            assignedTableIds = [];
        } else {
            const restaurantIds = filters.restaurantId === undefined ? assignedRestaurantIds : [filters.restaurantId];
            const { data, error } = await client.from("restaurant_table").select("table_id").in("restaurant_id", restaurantIds);
            if (error) throw error;
            assignedTableIds = (data ?? []).map((table) => Number(table.table_id));
        }
    }
    const relatedIds = await getRelatedIds(filters, client);
    if (isStaff && assignedTableIds && relatedIds.tableIds) {
        assignedTableIds = assignedTableIds.filter((tableId) => relatedIds.tableIds!.includes(tableId));
    }
    if (relatedIds.roomIds?.length === 0) return [];
    if (relatedIds.tableIds?.length === 0 && filters.type === "RESTAURANT") return [];
    if (isStaff && assignedTableIds?.length === 0 && filters.type === "RESTAURANT") return [];
    let query = client.from("reservation")
        .select("reservation_id, reservation_type, status, room_id, table_id, combined_booking_id, check_in_date, check_out_date, check_in_time, check_out_time, reservation_date, start_time, end_time, senior_pwd_discount, subtotal_amount, discount_amount, total_amount, amount_paid, balance_due, room:room(room_id, room_number, room_type, price_per_night), restaurant_table:restaurant_table(table_id, table_number, restaurant:restaurant(name))")
        .order("created_at", { ascending: false });
    if (filters.status) query = query.eq("status", filters.status);
    if (filters.type) query = query.eq("reservation_type", filters.type);
    if (filters.roomId !== undefined) query = query.eq("room_id", filters.roomId);
    else if (relatedIds.roomIds) query = query.in("room_id", relatedIds.roomIds);
    if (filters.tableId !== undefined) query = query.eq("table_id", filters.tableId);
    else if (relatedIds.tableIds && !isStaff) query = query.in("table_id", relatedIds.tableIds);
    if (isStaff) {
        if (!assignedTableIds?.length) {
            if (filters.type !== "HOTEL") query = query.eq("reservation_type", "HOTEL");
        } else if (filters.type === "RESTAURANT") {
            query = query.in("table_id", assignedTableIds);
        } else if (!filters.type) {
            query = query.or(`reservation_type.eq.HOTEL,and(reservation_type.eq.RESTAURANT,table_id.in.(${assignedTableIds.join(",")}))`);
        }
    }
    const { data, error } = await query;
    if (error) throw error;
    return (data ?? []).filter((reservation) => overlapsDateFilter(reservation, filters)).map(projectReportReservation);
};

const summarize = (rows: any[]) => ({
    totalReservations: rows.length,
    hotelReservations: rows.filter((row) => row.reservation_type === "HOTEL").length,
    restaurantReservations: rows.filter((row) => row.reservation_type === "RESTAURANT").length,
    combinedChildReservations: rows.filter((row) => row.combined_booking_id !== null).length,
    statusBreakdown: Object.fromEntries(REPORT_STATUSES.map((status) => [status, rows.filter((row) => row.status === status).length]))
});

export const getReservationReport = async (filters: ReportFilters = {}, req?: Request) => {
    const reservations = await getReservationRows(filters, req);
    return { summary: summarize(reservations), reservations };
};

export const getTableReport = async (filters: ReportFilters = {}, req?: Request) => {
    const reservations = await getReservationRows({ ...filters, type: "RESTAURANT", hotelId: undefined, roomId: undefined }, req);
    return { summary: { totalTableReservations: reservations.length, statusBreakdown: summarize(reservations).statusBreakdown }, reservations };
};

const billableStatuses = new Set(["Confirmed", "Completed"]);

const storedTotal = (reservation: Record<string, any>) =>
    reservation.total_amount !== null && reservation.total_amount !== undefined && Number.isFinite(Number(reservation.total_amount)) ? Number(reservation.total_amount) : null;

/** Mock revenue for one reservation: the stored total_amount (H113) when set; legacy rows: hotel price_per_night x nights, restaurant bookings carry no price. */
export const reservationRevenue = (reservation: Record<string, any>) => {
    const total = storedTotal(reservation);
    if (total !== null) return total;
    if (reservation.reservation_type !== "HOTEL") return 0;
    const room = Array.isArray(reservation.room) ? reservation.room[0] : reservation.room;
    const price = Number(room?.price_per_night ?? 0);
    const checkIn = reservation.check_in_date ? new Date(reservation.check_in_date) : null;
    const checkOut = reservation.check_out_date ? new Date(reservation.check_out_date) : null;
    const nights = checkIn && checkOut ? Math.max(1, Math.ceil((checkOut.getTime() - checkIn.getTime()) / 86400000)) : 0;
    return price * nights;
};

export const getRevenueReport = async (filters: ReportFilters = {}) => {
    const reservations = (await getReservationRows(filters)).filter((reservation) => billableStatuses.has(reservation.status));
    const hotelReservations = reservations.filter((reservation) => reservation.reservation_type === "HOTEL");
    const hotelRevenue = hotelReservations.reduce((total, reservation) => total + reservationRevenue(reservation), 0);
    const restaurantRevenue = reservations.filter((reservation) => reservation.reservation_type === "RESTAURANT")
        .reduce((total, reservation) => total + reservationRevenue(reservation), 0);
    return { totalRevenue: hotelRevenue + restaurantRevenue, hotelRevenue, restaurantRevenue, reservations };
};

export const manilaDateKey = (date: Date) => {
    const parts = new Intl.DateTimeFormat("en-US", { timeZone: "Asia/Manila", year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(date);
    const part = (type: string) => parts.find((entry) => entry.type === type)?.value ?? "";
    return `${part("year")}-${part("month")}-${part("day")}`;
};

export const getOccupancyReport = async (filters: ReportFilters = {}, req?: Request, now = new Date()) => {
    const client = req ? getRequestSupabase(req) : supabase;
    const { data: rooms, error: roomsError } = await client.from("room").select("room_id, room_number, room_type, hotel_id");
    if (roomsError) throw roomsError;
    const roomRows = (rooms ?? []).filter((room) => filters.hotelId === undefined || room.hotel_id === filters.hotelId)
        .filter((room) => filters.roomId === undefined || room.room_id === filters.roomId);
    const today = filters.dateFrom || filters.dateTo ? undefined : manilaDateKey(now);
    const occupancyFilters = today ? { ...filters, dateFrom: today, dateTo: today } : filters;
    const reservations = (await getReservationRows({ ...occupancyFilters, type: "HOTEL", restaurantId: undefined, tableId: undefined }, req))
        .filter((reservation) => reservation.status === "Confirmed");
    const occupiedRoomIds = new Set(reservations.map((reservation) => reservation.room_id).filter(Boolean));
    const roomUtilization = roomRows.map((room) => ({
        room: projectFields(room, ["room_id", "room_number", "room_type", "hotel_id"]),
        occupied: occupiedRoomIds.has(room.room_id),
        reservations: reservations.filter((reservation) => reservation.room_id === room.room_id)
    }));
    const totalRooms = roomRows.length;
    return { totalRooms, occupiedRooms: occupiedRoomIds.size, availableRooms: Math.max(0, totalRooms - occupiedRoomIds.size), occupancyRate: totalRooms === 0 ? 0 : occupiedRoomIds.size / totalRooms, roomUtilization, reservations };
};
