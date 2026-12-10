import type { Request } from "express";
import { getRequestSupabase } from "../config/supabase.js";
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

export const createReservationNotification = async ({ userId, reservationId, type, combinedBookingId }: ReservationNotificationEvent) => {
    const content = notificationContent[type](combinedBookingId);
    await new InAppNotificationCreator().deliver({ userId, reservationId, ...content, type });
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
