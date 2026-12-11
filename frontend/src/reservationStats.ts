import type { CombinedBooking, Reservation } from "./types";

type CompletionReservation = Pick<Reservation, "reservation_type" | "check_out_date" | "reservation_date" | "end_time" | "status">;
type CompletionBooking = { reservation?: CompletionReservation[]; status?: string };

const manilaCompletionDateTime = (now: Date) => {
    const parts = new Intl.DateTimeFormat("en-US", {
        timeZone: "Asia/Manila", year: "numeric", month: "2-digit", day: "2-digit",
        hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23",
    }).formatToParts(now);
    const part = (type: string) => parts.find((entry) => entry.type === type)?.value ?? "00";
    return { date: `${part("year")}-${part("month")}-${part("day")}`, time: `${part("hour")}:${part("minute")}:${part("second")}` };
};

export const canCompleteReservation = (item: CompletionReservation | CompletionBooking, now = new Date()): boolean => {
    if (!("reservation_type" in item)) {
        const hotel = item.reservation?.find((child) => child.reservation_type === "HOTEL");
        const dining = item.reservation?.find((child) => child.reservation_type === "RESTAURANT");
        return Boolean(hotel && dining && canCompleteReservation(hotel, now) && canCompleteReservation(dining, now));
    }
    const current = manilaCompletionDateTime(now);
    if (item.reservation_type === "HOTEL") return Boolean(item.check_out_date && current.date >= item.check_out_date.slice(0, 10));
    if (item.reservation_type === "RESTAURANT" && item.reservation_date && item.end_time) {
        const endTime = item.end_time.length === 5 ? `${item.end_time}:00` : item.end_time;
        return current.date > item.reservation_date.slice(0, 10) ||
            (current.date === item.reservation_date.slice(0, 10) && current.time >= endTime);
    }
    return false;
};

export const statusOptionsForCompletion = (item: CompletionReservation | CompletionBooking, now = new Date()) =>
    ["Pending", "Confirmed", "Rejected", "Cancelled", ...(canCompleteReservation(item, now) || item.status === "Completed" ? ["Completed"] : [])];

const isActiveStatus = (status: string) => ["pending", "confirmed"].includes(status.trim().toLowerCase());

const reservationStartDate = (reservation: Reservation) => reservation.reservation_type === "HOTEL"
    ? reservation.check_in_date
    : reservation.reservation_date;

const dateIsUpcoming = (date: string | null | undefined, today: string) => Boolean(date && date.slice(0, 10) >= today);

export const getTodayInManila = (now = new Date()) => new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Manila",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
}).format(now);

export const getBookingDateTimeBounds = (now = new Date()) => {
    const parts = new Intl.DateTimeFormat("en-US", {
        timeZone: "Asia/Manila", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
    }).formatToParts(now);
    const part = (type: string) => parts.find((entry) => entry.type === type)?.value ?? "00";
    return { today: getTodayInManila(now), currentTime: `${part("hour")}:${part("minute")}` };
};

const addDays = (date: string, days: number) => {
    const value = new Date(`${date}T00:00:00Z`);
    value.setUTCDate(value.getUTCDate() + days);
    return value.toISOString().slice(0, 10);
};

export const getCheckOutMin = (checkIn: string, today: string) => {
    const earliest = checkIn ? addDays(checkIn, 1) : addDays(today, 1);
    return earliest < today ? today : earliest;
};

export const getNightCountLabel = (nights: number) => `${nights} ${nights === 1 ? "night" : "nights"}`;

export const getDiningDateBounds = (checkIn: string, checkOut: string, today: string) => ({
    min: checkIn > today ? checkIn : today,
    max: checkOut || undefined,
});

export const getStartTimeMin = (date: string, today: string, currentTime: string) => date === today ? currentTime : undefined;
export const getEndTimeMin = (startTime: string) => startTime || undefined;

export const validateHotelBookingDates = (checkIn: string, checkOut: string, now = new Date()) => {
    const { today } = getBookingDateTimeBounds(now);
    if (!checkIn || !checkOut) return "Choose check-in and check-out dates.";
    if (checkIn < today) return "Check-in date cannot be in the past.";
    if (checkOut < today) return "Check-out date cannot be in the past.";
    if (checkOut <= checkIn) return "Check-out must be at least one day after check-in.";
    return "";
};

/** H119: both room times are required; on a check-in today the time in must still be ahead (Manila time). */
export const validateHotelCheckTimes = (checkIn: string, timeIn: string, timeOut: string, now = new Date()) => {
    const { today, currentTime } = getBookingDateTimeBounds(now);
    if (!timeIn || !timeOut) return "Choose a time in and a time out.";
    if (checkIn === today && timeIn.slice(0, 5) <= currentTime) return "Time in must be in the future.";
    return "";
};

export const validateDiningBooking = (date: string, startTime: string, endTime: string, now = new Date()) => {
    const { today, currentTime } = getBookingDateTimeBounds(now);
    if (!date) return "Choose a reservation date.";
    if (!startTime || !endTime) return "Choose a start and end time.";
    if (date < today) return "Reservation date cannot be in the past.";
    if (date === today && startTime <= currentTime) return "Start time must be in the future.";
    if (endTime <= startTime) return "End time must be after start time.";
    return "";
};

export const validateCombinedBookingDates = (checkIn: string, checkOut: string, diningDate: string, startTime: string, endTime: string, now = new Date()) => {
    const stayError = validateHotelBookingDates(checkIn, checkOut, now);
    if (stayError) return stayError;
    if (!diningDate || diningDate < checkIn || diningDate > checkOut) return "Dining date must be within the hotel stay.";
    return validateDiningBooking(diningDate, startTime, endTime, now);
};

export type CustomerBookingStats = {
    hotelBookings: number;
    diningBookings: number;
    combinedBookings: number;
    totalBookings: number;
};

export const countCustomerBookingStats = (
    reservations: readonly Reservation[],
    combinedBookings: readonly CombinedBooking[],
): CustomerBookingStats => {
    return {
        hotelBookings: reservations.filter((reservation) => reservation.reservation_type === "HOTEL").length,
        diningBookings: reservations.filter((reservation) => reservation.reservation_type === "RESTAURANT").length,
        // Combined children appear in the category lists and therefore count in their
        // matching hotel/dining stat. The total still counts each combined parent once.
        combinedBookings: combinedBookings.length,
        totalBookings: reservations.filter((reservation) => reservation.combined_booking_id == null).length + combinedBookings.length,
    };
};

export const countUpcomingBookings = (
    reservations: readonly Reservation[],
    combinedBookings: readonly CombinedBooking[],
    today: string,
) => {
    const standaloneCount = reservations.filter((reservation) =>
        reservation.combined_booking_id == null &&
        isActiveStatus(reservation.status) &&
        dateIsUpcoming(reservationStartDate(reservation), today),
    ).length;

    const combinedCount = combinedBookings.filter((booking) =>
        isActiveStatus(booking.status) &&
        Boolean(booking.reservation?.some((reservation) => dateIsUpcoming(reservationStartDate(reservation), today))),
    ).length;

    return standaloneCount + combinedCount;
};
