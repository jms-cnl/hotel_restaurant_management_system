import { useEffect, useId, useRef, useState } from "react";
import { apiGet } from "../api";
import { getTodayInManila } from "../reservationStats";

/**
 * H113 room availability calendar: green = available, red = booked, grey = past or outside the booking window,
 * selected stay drawn with a gold fill and outline. Colour is never the only signal: every day has an aria-label
 * ("Saturday, March 14, 2030, available") and the legend names each state.
 */

/** How far ahead the calendar lets guests look and pick: 12 months from today (the date inputs have no upper bound). */
export const CALENDAR_WINDOW_MONTHS = 12;

export type CalendarDayState = "available" | "booked" | "unavailable";
export type CalendarDay = { date: string; day: number; state: CalendarDayState; selection: "" | "check-in" | "check-out" | "in-range" };

const DAY_MS = 86_400_000;
const pad = (value: number) => String(value).padStart(2, "0");
export const addDays = (date: string, days: number) => new Date(Date.parse(`${date}T00:00:00Z`) + days * DAY_MS).toISOString().slice(0, 10);
/** "2030-03" plus `months`. */
export const addMonths = (month: string, months: number) => {
    const [year, index] = month.split("-").map(Number);
    const total = year * 12 + (index - 1) + months;
    return `${Math.floor(total / 12)}-${pad(total % 12 + 1)}`;
};
export const monthOf = (date: string) => date.slice(0, 7);
const daysInMonth = (month: string) => new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0)).getUTCDate();

/** Last bookable night: the day before the same date 12 months on. */
export const calendarWindowEnd = (today: string) => {
    const [year, month, day] = today.split("-").map(Number);
    return new Date(Date.UTC(year, month - 1 + CALENDAR_WINDOW_MONTHS, day - 1)).toISOString().slice(0, 10);
};

/** The visible month plus the first week of the next one (so a stay across the month end can be checked). */
export const calendarFetchRange = (month: string) => ({ from: `${month}-01`, to: addDays(`${addMonths(month, 1)}-01`, 7) });

const labelFormat = new Intl.DateTimeFormat("en-US", { timeZone: "UTC", weekday: "long", month: "long", day: "numeric", year: "numeric" });
const monthFormat = new Intl.DateTimeFormat("en-US", { timeZone: "UTC", month: "long", year: "numeric" });
export const monthLabel = (month: string) => monthFormat.format(new Date(`${month}-01T00:00:00Z`));
const selectionWords = { "": "", "check-in": "selected check-in", "check-out": "selected check-out", "in-range": "selected" } as const;
/** "Saturday, March 14, 2030, available" (or booked, unavailable, selected check-in, selected check-out, selected). */
export const calendarDayLabel = (day: Pick<CalendarDay, "date" | "state" | "selection">) =>
    `${labelFormat.format(new Date(`${day.date}T00:00:00Z`))}, ${day.selection ? selectionWords[day.selection] : day.state}`;

/** True when no night in [checkIn, checkOut) is booked; the check-out day itself may be booked. */
export const rangeIsFree = (checkIn: string, checkOut: string, booked: ReadonlySet<string>) => {
    for (let night = checkIn; night < checkOut; night = addDays(night, 1)) if (booked.has(night)) return false;
    return true;
};

/** Weeks (Sunday first) of the month; days outside the month are null. */
export const calendarWeeks = (month: string, today: string, booked: ReadonlySet<string>, checkIn: string, checkOut: string): Array<Array<CalendarDay | null>> => {
    const first = new Date(`${month}-01T00:00:00Z`).getUTCDay();
    const end = calendarWindowEnd(today);
    const cells: Array<CalendarDay | null> = Array.from({ length: first }, () => null);
    for (let day = 1; day <= daysInMonth(month); day += 1) {
        const date = `${month}-${pad(day)}`;
        const state: CalendarDayState = date < today || date > end ? "unavailable" : booked.has(date) ? "booked" : "available";
        const selection = date === checkIn ? "check-in" : date === checkOut ? "check-out" : checkIn && checkOut && date > checkIn && date < checkOut ? "in-range" : "";
        cells.push({ date, day, state, selection });
    }
    while (cells.length % 7) cells.push(null);
    return Array.from({ length: cells.length / 7 }, (_, week) => cells.slice(week * 7, week * 7 + 7));
};

export type CalendarSelection = { checkIn: string; checkOut: string; message: string };

/**
 * First click sets check-in, the second sets check-out (after check-in, no booked night in between; the check-out day may be booked).
 * An invalid second click starts a new stay at that day when it can be a check-in, otherwise it explains why.
 */
export const selectCalendarDay = (date: string, current: { checkIn: string; checkOut: string }, booked: ReadonlySet<string>, today: string): CalendarSelection => {
    const end = calendarWindowEnd(today);
    const canCheckIn = date >= today && date <= end && !booked.has(date);
    const awaitingCheckOut = Boolean(current.checkIn && !current.checkOut);
    if (awaitingCheckOut && date > current.checkIn && date <= addDays(end, 1)) {
        if (rangeIsFree(current.checkIn, date, booked)) return { checkIn: current.checkIn, checkOut: date, message: "" };
        if (canCheckIn) return { checkIn: date, checkOut: "", message: "" };
        return { ...current, message: "That stay would include a booked night. Choose an earlier check-out date." };
    }
    if (canCheckIn) return { checkIn: date, checkOut: "", message: "" };
    return { ...current, message: booked.has(date) ? "That night is already booked. Choose another check-in date." : "That date can't be booked. Choose another date." };
};

type BookedLoader = (roomId: number, from: string, to: string) => Promise<string[]>;
const loadBookedDates: BookedLoader = (roomId, from, to) =>
    apiGet<{ bookedDates?: string[] }>(`/availability/calendar?room_id=${roomId}&from=${from}&to=${to}`).then((result) => Array.isArray(result?.bookedDates) ? result.bookedDates : []);

/** Booked dates per room and month ("7:2030-03"), shared by every calendar on the page. */
const cache = new Map<string, Promise<string[]>>();
/** Forget cached months (all, or one room's) so the next render refetches; call after a booking is made. */
export const invalidateRoomCalendar = (roomId?: number) => {
    for (const key of [...cache.keys()]) if (roomId === undefined || key.startsWith(`${roomId}:`)) cache.delete(key);
};
const cachedMonth = (roomId: number, month: string, load: BookedLoader) => {
    const key = `${roomId}:${month}`;
    let entry = cache.get(key);
    if (!entry) {
        const { from, to } = calendarFetchRange(month);
        entry = load(roomId, from, to);
        entry.catch(() => cache.delete(key));
        cache.set(key, entry);
    }
    return entry;
};

export function AvailabilityCalendar({ roomId, checkIn, checkOut, onChange, today = getTodayInManila(), load = loadBookedDates, refreshKey = 0 }: {
    roomId: number | null | undefined;
    checkIn: string;
    checkOut: string;
    onChange: (dates: { checkIn: string; checkOut: string }) => void;
    today?: string;
    load?: BookedLoader;
    /** Change it (after a booking) to refetch this room's months. */
    refreshKey?: number;
}) {
    const titleId = useId();
    const firstMonth = monthOf(today);
    const lastMonth = monthOf(calendarWindowEnd(today));
    const clampMonth = (month: string) => month < firstMonth ? firstMonth : month > lastMonth ? lastMonth : month;
    const [month, setMonth] = useState(() => clampMonth(checkIn ? monthOf(checkIn) : firstMonth));
    const [booked, setBooked] = useState<Record<string, string[]>>({});
    const [status, setStatus] = useState<"idle" | "loading" | "error">("idle");
    const [message, setMessage] = useState("");

    // A check-in typed into the date input brings its month into view.
    useEffect(() => { if (/^\d{4}-\d{2}-\d{2}$/.test(checkIn)) setMonth(clampMonth(monthOf(checkIn))); }, [checkIn]);
    const seenRefreshKey = useRef(refreshKey);
    if (seenRefreshKey.current !== refreshKey) {
        seenRefreshKey.current = refreshKey;
        if (roomId) invalidateRoomCalendar(roomId);
    }
    useEffect(() => {
        if (!roomId) return;
        let active = true;
        setStatus("loading");
        cachedMonth(roomId, month, load).then((dates) => {
            if (!active) return;
            setBooked((current) => ({ ...current, [`${roomId}:${month}`]: dates }));
            setStatus("idle");
        }).catch(() => { if (active) setStatus("error"); });
        return () => { active = false; };
    }, [roomId, month, refreshKey]);
    useEffect(() => { setMessage(""); }, [roomId]);

    if (!roomId) return <p className="customer-form-note availability-calendar-empty" role="status">Select a room to see its availability calendar.</p>;

    const bookedSet = new Set(Object.entries(booked).filter(([key]) => key.startsWith(`${roomId}:`)).flatMap(([, dates]) => dates));
    const weeks = calendarWeeks(month, today, bookedSet, checkIn, checkOut);
    const awaitingCheckOut = Boolean(checkIn && !checkOut);
    const end = calendarWindowEnd(today);
    const pick = (date: string) => {
        const next = selectCalendarDay(date, { checkIn, checkOut }, bookedSet, today);
        setMessage(next.message);
        if (next.checkIn !== checkIn || next.checkOut !== checkOut) onChange({ checkIn: next.checkIn, checkOut: next.checkOut });
    };
    /** Past days and days outside the window never; booked days only as a check-out after the chosen check-in. */
    const disabled = (day: CalendarDay) => {
        if (day.date < today) return true;
        if (awaitingCheckOut && day.date > checkIn && day.date <= addDays(end, 1)) return false;
        return day.state !== "available";
    };

    return <section className="availability-calendar" aria-labelledby={titleId}>
        <div className="availability-calendar-header">
            <button type="button" className="availability-calendar-nav" aria-label="Previous month" disabled={month <= firstMonth} onClick={() => setMonth(clampMonth(addMonths(month, -1)))}>‹</button>
            <h4 id={titleId} aria-live="polite">{monthLabel(month)}</h4>
            <button type="button" className="availability-calendar-nav" aria-label="Next month" disabled={month >= lastMonth} onClick={() => setMonth(clampMonth(addMonths(month, 1)))}>›</button>
        </div>
        <p className="availability-calendar-hint">{awaitingCheckOut ? "Now choose your check-out day." : "Choose your check-in day, then your check-out day."}</p>
        {status === "error" && <p className="customer-form-note" role="status">Availability could not be checked for this room. You can still choose dates; availability is checked again when booking.</p>}
        {status === "loading" && <p className="availability-calendar-loading" role="status">Checking availability…</p>}
        <table className={`availability-calendar-grid${status === "loading" ? " is-loading" : ""}`} aria-labelledby={titleId}>
            <thead><tr>{["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map((name) => <th key={name} scope="col" abbr={name}>{name.slice(0, 2)}</th>)}</tr></thead>
            <tbody>{weeks.map((week, index) => <tr key={index}>{week.map((day, column) => <td key={column}>
                {day && <button type="button"
                    className={`availability-day is-${day.state}${day.selection ? ` is-selected is-${day.selection}` : ""}`}
                    aria-label={calendarDayLabel(day)} aria-pressed={Boolean(day.selection)}
                    disabled={disabled(day)} onClick={() => pick(day.date)}>{day.day}</button>}
            </td>)}</tr>)}</tbody>
        </table>
        {message && <p className="booking-error availability-calendar-message" role="alert">{message}</p>}
        <ul className="availability-calendar-legend" aria-label="Calendar legend">
            <li><span className="availability-swatch is-available" aria-hidden="true" />Available</li>
            <li><span className="availability-swatch is-booked" aria-hidden="true" />Booked</li>
            <li><span className="availability-swatch is-selected" aria-hidden="true" />Selected</li>
            <li><span className="availability-swatch is-unavailable" aria-hidden="true" />Unavailable</li>
        </ul>
    </section>;
}
