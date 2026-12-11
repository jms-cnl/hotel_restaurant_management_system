import { formatClockRange, formatClockTime } from "../bookingTime";
import type { ReactNode } from "react";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

/** Parses the date part of an ISO date or timestamp ("2030-03-14" or "2030-03-14T…") as a calendar date. */
const parseBookingDate = (value?: string | null) => {
    const match = value?.match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (!match) return null;
    const date = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])));
    if (Number.isNaN(date.getTime())) return null;
    return { iso: match[0], day: date.getUTCDate(), month: MONTHS[date.getUTCMonth()], weekday: WEEKDAYS[date.getUTCDay()], year: date.getUTCFullYear() };
};

/** "Thu, 14 Mar 2030", or "—" when the date is missing. */
export const formatBookingDate = (value?: string | null) => {
    const date = parseBookingDate(value);
    return date ? `${date.weekday}, ${date.day} ${date.month} ${date.year}` : "—";
};

/** Large day number with the short month and weekday under it. */
export function BookingDateBlock({ date }: { date?: string | null }) {
    const parsed = parseBookingDate(date);
    if (!parsed) return <div className="booking-date is-empty" aria-hidden="true">—</div>;
    return <time className="booking-date" dateTime={parsed.iso}>
        <span className="booking-date-day">{parsed.day}</span>
        <span className="booking-date-month">{parsed.month}</span>
        <span className="booking-date-weekday">{parsed.weekday}</span>
    </time>;
}

/** Sentence-case label/value pairs for a booking row. */
/** H120: a stay date with its H119 time on its own small line, so a card never clips "2:00 PM"; the date alone on legacy rows. */
export function StayDateTime({ date, time }: { date?: string | null; time?: string | null }) {
    const clock = formatClockTime(time);
    return <>{formatBookingDate(date)}{clock && <small className="booking-detail-time">{clock}</small>}</>;
}

/** H124: a dining date like a stay date, with "5:00 PM – 7:00 PM" on its own small line below. */
export function DiningDateTime({ date, startTime, endTime }: { date?: string | null; startTime?: string | null; endTime?: string | null }) {
    const range = formatClockRange(startTime, endTime);
    return <>{formatBookingDate(date)}{range && <small className="booking-detail-time">{range}</small>}</>;
}

export function BookingDetails({ items }: { items: Array<[label: string, value: ReactNode]> }) {
    return <dl className="booking-details">{items.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>;
}
