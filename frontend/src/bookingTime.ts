/** H119 standard room times, prefilled in every hotel booking form (the backend stores the same when a booking omits them). */
export const STANDARD_CHECK_IN_TIME = "14:00";
export const STANDARD_CHECK_OUT_TIME = "12:00";

/** "14:00[:00]" as "2:00 PM"; null when there is no valid time. */
export const formatClockTime = (time: string | null | undefined) => {
    const match = /^([01]\d|2[0-3]):([0-5]\d)(?::[0-5]\d(?:\.\d+)?)?$/.exec(time ?? "");
    if (!match) return null;
    const hour = Number(match[1]);
    return `${hour % 12 === 0 ? 12 : hour % 12}:${match[2]} ${hour < 12 ? "AM" : "PM"}`;
};

/** H124: "17:00" to "19:00" as "5:00 PM – 7:00 PM"; the start alone without an end; null without a valid start. */
export const formatClockRange = (start: string | null | undefined, end: string | null | undefined) => {
    const from = formatClockTime(start);
    const to = formatClockTime(end);
    return from ? (to ? `${from} – ${to}` : from) : null;
};

/** A shown stay date with its time in / time out: "Mon, 14 Dec 2026, 2:00 PM"; the date alone when the time is null (legacy rows). */
export const withCheckTime = (dateText: string, time: string | null | undefined) => {
    const clock = formatClockTime(time);
    return clock && dateText && dateText !== "—" ? `${dateText}, ${clock}` : dateText;
};

export const formatReservationTime = (time: string | null | undefined) =>
    time && /^(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d+)?)?$/.test(time)
        ? time.slice(0, 5)
        : "—";

export const formatAdminCombinedBookingDateTime = (
    diningDate: string | null | undefined,
    startTime: string | null | undefined,
    endTime: string | null | undefined,
): string | null => {
    if (!diningDate) return null;
    const formattedEndTime = endTime ? formatReservationTime(endTime) : "";
    const timeRange = formattedEndTime && formattedEndTime !== "—" ? `–${formattedEndTime}` : "";
    return `${diningDate.slice(0, 10)} ${formatReservationTime(startTime)}${timeRange}`;
};
