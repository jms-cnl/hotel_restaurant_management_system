import type { Request } from "express";
import { getRequestSupabase, supabase } from "../config/supabase.js";
import { notificationEmailTemplate } from "./email-templates.js";
import { appLink, lookupUserEmail, queueEmail, startEmailStep } from "./email-notification.service.js";
import { InAppNotificationCreator } from "./notification-channel.js";

export type ReservationNotificationType =
    | "RESERVATION_CREATED"
    | "RESERVATION_CONFIRMED"
    | "RESERVATION_REJECTED"
    | "RESERVATION_CANCELLED"
    | "RESERVATION_COMPLETED";

type ReservationNotificationEvent = {
    userId: string;
    reservationId: number;
    type: ReservationNotificationType;
    combinedBookingId?: number;
};

export class NotificationError extends Error {
    constructor(message: string, public readonly statusCode = 400) {
        super(message);
        this.name = "NotificationError";
    }
}

type NotificationContent = { title: string; message: string };
const notificationContent: Record<ReservationNotificationType, (combinedBookingId?: number) => NotificationContent> = {
    RESERVATION_CREATED: (combinedBookingId) => combinedBookingId === undefined
        ? { title: "Reservation created", message: "Your reservation has been created and is pending confirmation." }
        : { title: "Combined booking created", message: `Your combined booking #${combinedBookingId} (room + table) has been created and is pending confirmation.` },
    RESERVATION_CONFIRMED: (combinedBookingId) => combinedBookingId === undefined
        ? { title: "Reservation confirmed", message: "Your reservation has been confirmed." }
        : { title: "Combined booking confirmed", message: `Your combined booking #${combinedBookingId} has been confirmed.` },
    RESERVATION_REJECTED: (combinedBookingId) => combinedBookingId === undefined
        ? { title: "Reservation rejected", message: "Your reservation has been rejected." }
        : { title: "Combined booking rejected", message: `Your combined booking #${combinedBookingId} has been rejected.` },
    RESERVATION_CANCELLED: (combinedBookingId) => combinedBookingId === undefined
        ? { title: "Reservation cancelled", message: "Your reservation has been cancelled." }
        : { title: "Combined booking cancelled", message: `Your combined booking #${combinedBookingId} has been cancelled.` },
    RESERVATION_COMPLETED: (combinedBookingId) => combinedBookingId === undefined
        ? { title: "Reservation completed", message: "Your reservation has been completed." }
        : { title: "Combined booking completed", message: `Your combined booking #${combinedBookingId} has been completed.` }
};

/** The booking a notification is about, as stored: dates are Asia/Manila calendar dates and times are local "HH:MM[:SS]". */
export type NotificationBookingPart = {
    reservation_type?: string | null;
    check_in_date?: string | null;
    check_out_date?: string | null;
    check_in_time?: string | null;
    check_out_time?: string | null;
    reservation_date?: string | null;
    start_time?: string | null;
    end_time?: string | null;
    room?: { room_number?: string | number | null } | null;
    restaurant_table?: { table_number?: string | number | null; restaurant?: { name?: string | null } | null } | null;
};

const BOOKING_PART_SELECT = "reservation_type, check_in_date, check_out_date, check_in_time, check_out_time, reservation_date, start_time, end_time, room(room_number), restaurant_table(table_number, restaurant(name))";
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

const dateParts = (value?: string | null) => {
    const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(value ?? "");
    if (!match) return null;
    const month = MONTHS[Number(match[2]) - 1];
    return month ? { year: match[1], month, day: String(Number(match[3])) } : null;
};

/** "18 Dec 2026" */
export const formatNotificationDate = (value?: string | null) => {
    const date = dateParts(value);
    return date ? `${date.day} ${date.month} ${date.year}` : null;
};

/** "18–19 Dec 2026", "30 Nov – 2 Dec 2026" or "30 Dec 2026 – 2 Jan 2027". */
export const formatNotificationDateRange = (start?: string | null, end?: string | null) => {
    const from = dateParts(start);
    const to = dateParts(end);
    if (!from) return null;
    if (!to || (from.year === to.year && from.month === to.month && from.day === to.day)) return formatNotificationDate(start);
    if (from.year !== to.year) return `${formatNotificationDate(start)} – ${formatNotificationDate(end)}`;
    if (from.month !== to.month) return `${from.day} ${from.month} – ${to.day} ${to.month} ${to.year}`;
    return `${from.day}–${to.day} ${to.month} ${to.year}`;
};

const clock = (value?: string | null) => {
    const match = /^(\d{1,2}):(\d{2})/.exec(value ?? "");
    if (!match) return null;
    const hour = Number(match[1]);
    return { text: `${hour % 12 === 0 ? 12 : hour % 12}:${match[2]}`, period: hour < 12 ? "AM" : "PM" };
};

/** "6:00–8:00 PM" or "11:30 AM–1:00 PM". */
export const formatNotificationTimeRange = (start?: string | null, end?: string | null) => {
    const from = clock(start);
    const to = clock(end);
    if (!from) return null;
    if (!to) return `${from.text} ${from.period}`;
    return from.period === to.period ? `${from.text}–${to.text} ${to.period}` : `${from.text} ${from.period}–${to.text} ${to.period}`;
};

const clockText = (value?: string | null) => {
    const time = clock(value);
    return time ? `${time.text} ${time.period}` : null;
};

/** H119: "14 Dec 2026, 2:00 PM – 16 Dec 2026, 12:00 PM"; without stored times (legacy rows) the date range alone. */
export const formatNotificationStay = (part: Pick<NotificationBookingPart, "check_in_date" | "check_out_date" | "check_in_time" | "check_out_time">) => {
    const timeIn = clockText(part.check_in_time);
    const timeOut = clockText(part.check_out_time);
    const checkIn = formatNotificationDate(part.check_in_date);
    const checkOut = formatNotificationDate(part.check_out_date);
    if (!timeIn || !timeOut || !checkIn || !checkOut) return formatNotificationDateRange(part.check_in_date, part.check_out_date);
    return `${checkIn}, ${timeIn} – ${checkOut}, ${timeOut}`;
};

const isHotel = (part: NotificationBookingPart) => String(part.reservation_type ?? "").toUpperCase() === "HOTEL";
const roomName = (part: NotificationBookingPart) => part.room?.room_number != null ? `Room ${part.room.room_number}` : null;
const tableName = (part: NotificationBookingPart) => {
    if (part.restaurant_table?.table_number == null) return null;
    const restaurant = part.restaurant_table.restaurant?.name;
    return `Table ${part.restaurant_table.table_number}${restaurant ? ` at ${restaurant}` : ""}`;
};

/** "Room 102 · 18 Dec 2026, 2:00 PM – 19 Dec 2026, 12:00 PM" (or "18–19 Dec 2026" without times) or "Table 3 at Sakura Table · 18 Dec 2026, 6:00–8:00 PM"; null when a piece is missing. */
export const describeReservation = (part: NotificationBookingPart) => {
    if (isHotel(part)) {
        const name = roomName(part);
        const dates = formatNotificationStay(part);
        return name && dates ? `${name} · ${dates}` : null;
    }
    const name = tableName(part);
    const date = formatNotificationDate(part.reservation_date);
    const time = formatNotificationTimeRange(part.start_time, part.end_time);
    return name && date ? `${name} · ${date}${time ? `, ${time}` : ""}` : null;
};

/** "Combined booking #12 (Room 102 + Table 3 at Sakura Table, 18–19 Dec 2026)"; null when a piece is missing. */
export const describeCombinedBooking = (combinedBookingId: number, parts: NotificationBookingPart[]) => {
    const hotel = parts.find(isHotel);
    const dining = parts.find((part) => !isHotel(part));
    const room = hotel && roomName(hotel);
    const table = dining && tableName(dining);
    const dates = hotel && formatNotificationStay(hotel);
    return room && table && dates ? `Combined booking #${combinedBookingId} (${room} + ${table}, ${dates})` : null;
};

const statusPhrase: Record<ReservationNotificationType, string> = {
    RESERVATION_CREATED: "is pending confirmation",
    RESERVATION_CONFIRMED: "has been confirmed",
    RESERVATION_REJECTED: "has been rejected",
    RESERVATION_CANCELLED: "has been cancelled",
    RESERVATION_COMPLETED: "has been completed",
};

/** Reads the booking with the request-scoped client: one query for the reservation, or for both parts of a combined booking. */
const loadBookingParts = async (reservationId: number, combinedBookingId?: number): Promise<NotificationBookingPart[]> => {
    if (combinedBookingId !== undefined) {
        const { data, error } = await supabase.from("reservation").select(BOOKING_PART_SELECT).eq("combined_booking_id", combinedBookingId);
        if (error) throw error;
        return (data ?? []) as NotificationBookingPart[];
    }
    const { data, error } = await supabase.from("reservation").select(BOOKING_PART_SELECT).eq("reservation_id", reservationId).maybeSingle();
    if (error) throw error;
    return data ? [data as NotificationBookingPart] : [];
};

/**
 * Title as before; the message names the booking ("Room 102 · 18–19 Dec 2026 has been confirmed.").
 * Pass `booking` when the caller already holds the parts with their room and table names; otherwise they are read once.
 * Any failure falls back to the previous wording and never fails the booking.
 */
export const buildReservationNotificationContent = async (event: ReservationNotificationEvent & { booking?: NotificationBookingPart[] }): Promise<NotificationContent> => {
    const fallback = notificationContent[event.type](event.combinedBookingId);
    try {
        const parts = event.booking ?? await loadBookingParts(event.reservationId, event.combinedBookingId);
        const subject = event.combinedBookingId !== undefined
            ? describeCombinedBooking(event.combinedBookingId, parts)
            : parts[0] ? describeReservation(parts[0]) : null;
        return subject ? { title: fallback.title, message: `${subject} ${statusPhrase[event.type]}.` } : fallback;
    } catch {
        return fallback;
    }
};

export const createReservationNotification = async (event: ReservationNotificationEvent & { booking?: NotificationBookingPart[] }) => {
    const { userId, reservationId, type } = event;
    const content = await buildReservationNotificationContent(event);
    await new InAppNotificationCreator().deliver({ userId, reservationId, ...content, type });
    // Email is a background copy of the in-app row: started here, never awaited, never able to fail the booking.
    startEmailStep(async () => {
        const to = await lookupUserEmail(userId);
        if (to) queueEmail({ to, ...notificationEmailTemplate({ ...content, link: appLink("/reservations") }) });
    });
};

export const getNotifications = async (req: Request) => {
    const client = getRequestSupabase(req);
    const { data: authData, error: authError } = await client.auth.getUser();

    if (authError) {
        throw authError;
    }

    const { data, error } = await client
        .from("notification")
        .select("*, reservation(*)")
        .eq("user_id", authData.user.id)
        .order("created_at", { ascending: false });

    if (error) {
        throw error;
    }

    return data;
};

export const markNotificationAsRead = async (req: Request, id: number) => {
    if (!Number.isInteger(id) || id <= 0) {
        throw new NotificationError("Invalid notification ID", 400);
    }
    const userId = req.auth?.user.id;
    if (!userId) {
        throw new NotificationError("Authentication required", 401);
    }
    const client = getRequestSupabase(req);
    const { data, error } = await client
        .from("notification")
        .update({ is_read: true })
        .eq("notification_id", id)
        .eq("user_id", userId)
        .select()
        .maybeSingle();

    if (error) {
        throw error;
    }
    if (!data) {
        throw new NotificationError("Notification not found", 404);
    }

    return data;
};
