// Booking dates for fixtures, relative to today's Asia/Manila calendar date
// (the same Intl formatter src/services/reservation.service.ts uses to reject past bookings).
const manilaFormatter = new Intl.DateTimeFormat("en-US", { timeZone: "Asia/Manila", year: "numeric", month: "2-digit", day: "2-digit" });

export const manilaToday = (now = new Date()) => {
    const parts = manilaFormatter.formatToParts(now);
    const part = (type) => parts.find((entry) => entry.type === type)?.value;
    return `${part("year")}-${part("month")}-${part("day")}`;
};

/** Manila calendar date `offsetDays` from today as "YYYY-MM-DD" (negative = past). */
export const manilaDate = (offsetDays = 0, now = new Date()) => {
    const date = new Date(`${manilaToday(now)}T00:00:00Z`);
    date.setUTCDate(date.getUTCDate() + offsetDays);
    return date.toISOString().slice(0, 10);
};
