import { getTodayInManila } from "./reservationStats";

/** Date-range presets for the Admin dashboard and Reports, as Asia/Manila calendar days. */
export type RangePreset = "today" | "last7" | "last30" | "month" | "last90";
export type DateRange = { date_from: string; date_to: string };

export const rangePresetLabels: Record<RangePreset, string> = { today: "Today", last7: "Last 7 days", last30: "Last 30 days", month: "This month", last90: "Last 90 days" };

const shiftDay = (date: string, days: number) => { const value = new Date(`${date}T00:00:00Z`); value.setUTCDate(value.getUTCDate() + days); return value.toISOString().slice(0, 10); };
const presetStart: Record<RangePreset, (today: string) => string> = {
    today: (today) => today,
    last7: (today) => shiftDay(today, -6),
    last30: (today) => shiftDay(today, -29),
    month: (today) => `${today.slice(0, 8)}01`,
    last90: (today) => shiftDay(today, -89),
};

export const presetRange = (preset: RangePreset, today = getTodayInManila()): DateRange => ({ date_from: presetStart[preset](today), date_to: today });
