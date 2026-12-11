import type { Request } from "express";
import { getRequestSupabase } from "../config/supabase.js";
import { getOccupancyReport, getReservationRows, manilaDateKey, parseReportFilters, REPORT_STATUSES, ReportError, reservationRevenue } from "./report.service.js";
import { TABLE_DEPOSIT } from "./booking-pricing.js";

const DAY_MS = 86400000;
const DEFAULT_RANGE_DAYS = 30;
const MAX_RANGE_DAYS = 366;
const ROLES = ["Admin", "Staff", "Customer"] as const;
export { TABLE_DEPOSIT };

/** Analytics-only amount: the stored total_amount (H113) when set; legacy rows: hotel price x nights (reservationRevenue), restaurant = table deposit. */
const bookingAmount = (row: Record<string, any>) => {
    if (row.total_amount !== null && row.total_amount !== undefined && Number.isFinite(Number(row.total_amount))) return Number(row.total_amount);
    return row.reservation_type === "RESTAURANT" ? TABLE_DEPOSIT : reservationRevenue(row);
};

export type AnalyticsRange = { dateFrom: string; dateTo: string; days: number };

const addDays = (day: string, offset: number) => new Date(Date.parse(`${day}T00:00:00Z`) + offset * DAY_MS).toISOString().slice(0, 10);
/** UTC instant at which a Manila calendar day starts (Asia/Manila is UTC+8 with no DST). */
const manilaStart = (day: string) => new Date(`${day}T00:00:00+08:00`).toISOString();
const manilaDay = (timestamp: string | null | undefined) => timestamp ? manilaDateKey(new Date(timestamp)) : undefined;

export const parseAnalyticsRange = (query: Record<string, unknown>, now = new Date()): AnalyticsRange => {
    const parsed = parseReportFilters({ date_from: query.date_from, date_to: query.date_to });
    const dateTo = parsed.dateTo ?? manilaDateKey(now);
    const dateFrom = parsed.dateFrom ?? addDays(dateTo, 1 - DEFAULT_RANGE_DAYS);
    if (dateFrom > dateTo) throw new ReportError("date_from must not be after date_to");
    const days = (Date.parse(`${dateTo}T00:00:00Z`) - Date.parse(`${dateFrom}T00:00:00Z`)) / DAY_MS + 1;
    if (days > MAX_RANGE_DAYS) throw new ReportError(`Date range must not exceed ${MAX_RANGE_DAYS} days`);
    return { dateFrom, dateTo, days };
};

const countBy = <K extends string>(keys: readonly K[], values: unknown[]) =>
    Object.fromEntries(keys.map((key) => [key, values.filter((value) => value === key).length])) as Record<K, number>;

const roleName = (role: unknown) => {
    const relation = Array.isArray(role) ? role[0] : role;
    return relation && typeof relation === "object" ? (relation as { role_name?: string }).role_name : undefined;
};

export const getAnalyticsReport = async (req: Request, range: AnalyticsRange, now = new Date()) => {
    const client = getRequestSupabase(req);
    const days = Array.from({ length: range.days }, (_, index) => addDays(range.dateFrom, index));
    const inRange = (day: string | undefined): day is string => Boolean(day && day >= range.dateFrom && day <= range.dateTo);
    const start = `"${manilaStart(range.dateFrom)}"`;
    const end = `"${manilaStart(addDays(range.dateTo, 1))}"`;

    const [reservationResult, supportResult, userResult, stays, occupancy] = await Promise.all([
        client.from("reservation")
            .select("reservation_type, status, combined_booking_id, payment_status, total_amount, created_at, check_in_date, check_out_date, reservation_date, room:room(price_per_night)")
            .or(`and(created_at.gte.${start},created_at.lt.${end}),created_at.is.null`),
        client.from("support_message")
            .select("status, created_at, updated_at")
            .or(`and(created_at.gte.${start},created_at.lt.${end}),and(status.eq.resolved,updated_at.gte.${start},updated_at.lt.${end})`),
        client.from("user").select("created_at, role(role_name)").gte("created_at", manilaStart(range.dateFrom)).lt("created_at", manilaStart(addDays(range.dateTo, 1))),
        getReservationRows({ type: "HOTEL", status: "Confirmed", dateFrom: range.dateFrom, dateTo: range.dateTo }, req),
        getOccupancyReport({}, req, now),
    ]);
    for (const result of [reservationResult, supportResult, userResult]) if (result.error) throw result.error;

    // Bucket by creation date in Manila; rows without created_at fall back to their booked date.
    const bookings = (reservationResult.data ?? [])
        .map((row: Record<string, any>) => ({ row, day: manilaDay(row.created_at) ?? row.check_in_date ?? row.reservation_date }))
        .filter((entry) => inRange(entry.day));
    const bookingRows = bookings.map((entry) => entry.row);
    const paid = bookings.filter((entry) => entry.row.payment_status === "paid");

    const messages = supportResult.data ?? [];
    const created = messages.filter((message) => inRange(manilaDay(message.created_at)));
    const resolvedInRange = created.filter((message) => message.status === "resolved");
    const resolutionHours = resolvedInRange.map((message) => (Date.parse(message.updated_at) - Date.parse(message.created_at)) / 3600000);

    const accounts = (userResult.data ?? []).filter((user) => inRange(manilaDay(user.created_at)));

    return {
        range: { date_from: range.dateFrom, date_to: range.dateTo },
        reservations: {
            total: bookingRows.length,
            byStatus: countBy(REPORT_STATUSES, bookingRows.map((row) => row.status)),
            byType: countBy(["HOTEL", "RESTAURANT"] as const, bookingRows.map((row) => row.reservation_type)),
            combined: new Set(bookingRows.map((row) => row.combined_booking_id).filter((id) => id !== null && id !== undefined)).size,
            perDay: days.map((date) => ({
                date,
                hotel: bookings.filter((entry) => entry.day === date && entry.row.reservation_type === "HOTEL").length,
                restaurant: bookings.filter((entry) => entry.day === date && entry.row.reservation_type === "RESTAURANT").length,
            })),
        },
        revenue: {
            paid: paid.reduce((total, entry) => total + bookingAmount(entry.row), 0),
            refunded: bookingRows.filter((row) => row.payment_status === "refunded").reduce((total, row) => total + bookingAmount(row), 0),
            perDay: days.map((date) => ({ date, paid: paid.filter((entry) => entry.day === date).reduce((total, entry) => total + bookingAmount(entry.row), 0) })),
        },
        occupancy: {
            totalRooms: occupancy.totalRooms,
            occupiedRooms: occupancy.occupiedRooms,
            availableRooms: occupancy.availableRooms,
            occupancyRate: occupancy.occupancyRate,
            // Same rule as current occupancy: Confirmed stays where check_in_date <= day < check_out_date.
            perDay: days.map((date) => ({
                date,
                occupied: new Set(stays.filter((stay) => stay.check_in_date <= date && stay.check_out_date > date).map((stay) => stay.room_id)).size,
            })),
        },
        support: {
            total: created.length,
            byStatus: countBy(["open", "resolved"] as const, created.map((message) => message.status)),
            perDay: days.map((date) => ({
                date,
                created: created.filter((message) => manilaDay(message.created_at) === date).length,
                resolved: messages.filter((message) => message.status === "resolved" && manilaDay(message.updated_at) === date).length,
            })),
            avgResolutionHours: resolutionHours.length === 0 ? null : Math.round(resolutionHours.reduce((a, b) => a + b, 0) / resolutionHours.length * 100) / 100,
        },
        accounts: {
            total: accounts.length,
            byRole: countBy(ROLES, accounts.map((user) => roleName(user.role))),
            perDay: days.map((date) => ({ date, created: accounts.filter((user) => manilaDay(user.created_at) === date).length })),
        },
    };
};
