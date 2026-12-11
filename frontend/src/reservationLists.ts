import { canCompleteReservation } from "./reservationStats";
import type { CombinedBooking, Reservation } from "./types";

/** Active = Pending and Confirmed; History = Cancelled, Rejected and Completed. */
export type BookingPeriod = "active" | "history";
export const PAGE_SIZE = 10;

const ACTIVE_STATUSES = ["pending", "confirmed"];
export const isActiveStatus = (status?: string | null) => ACTIVE_STATUSES.includes((status ?? "").trim().toLowerCase());

/** The date (and time) a booking starts, for sorting: check-in, dining date and start time, or a combined booking's first part. */
export const bookingSortKey = (item: Reservation | CombinedBooking): string => {
    if ("reservation_type" in item) {
        const date = item.reservation_type === "HOTEL" ? item.check_in_date : item.reservation_date;
        return `${(date ?? "").slice(0, 10)}T${item.reservation_type === "HOTEL" ? "00:00" : (item.start_time ?? "00:00").slice(0, 5)}`;
    }
    const keys = (item.reservation ?? []).map((child) => bookingSortKey(child)).filter((key) => !key.startsWith("T")).sort();
    return keys[0] ?? "T";
};

/** Active bookings upcoming first (soonest date first); history latest first. Bookings without a date go last. */
export const bookingsForPeriod = <T extends Reservation | CombinedBooking>(items: readonly T[], period: BookingPeriod) => {
    const inPeriod = items.filter((item) => isActiveStatus(item.status) === (period === "active"));
    const dated = (item: T) => !bookingSortKey(item).startsWith("T");
    return inPeriod.sort((a, b) => {
        if (dated(a) !== dated(b)) return dated(a) ? -1 : 1;
        const order = bookingSortKey(a).localeCompare(bookingSortKey(b));
        return period === "active" ? order : -order;
    });
};

/** One page of rows (10 by default) with the page number kept within range. */
export const pageOf = <T>(items: readonly T[], page: number, size = PAGE_SIZE) => {
    const pageCount = Math.max(1, Math.ceil(items.length / size));
    const current = Math.min(Math.max(1, page), pageCount);
    return { rows: items.slice((current - 1) * size, current * size), page: current, pageCount };
};

/** Status moves the backend allows from here: Pending → Confirmed, Rejected or Cancelled; Confirmed → Completed (once over) or Cancelled. */
export const nextReservationStatuses = (item: Parameters<typeof canCompleteReservation>[0], now = new Date()): string[] => {
    if (item.status === "Pending") return ["Confirmed", "Rejected", "Cancelled"];
    if (item.status === "Confirmed") return [...(canCompleteReservation(item, now) ? ["Completed"] : []), "Cancelled"];
    return [];
};

/** Verb shown for each move in the "Change status" menu. */
export const statusActionLabel: Record<string, string> = { Confirmed: "Confirm", Rejected: "Reject", Cancelled: "Cancel", Completed: "Mark completed" };
