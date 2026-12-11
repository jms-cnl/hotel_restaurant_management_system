import { useEffect, useState, type FormEvent } from "react";
import { presetRange, rangePresetLabels, type DateRange, type RangePreset } from "../dateRanges";
import { BreakdownBars, ChartPanel, DataTable, PerDayArea, PerDayBars, RateRing, shortDate } from "./Charts";

/** GET /api/reports/analytics (H96a). Every perDay array has one entry per day in the range. */
export type Analytics = {
    range: DateRange;
    reservations: { total: number; byStatus: Record<string, number>; byType: Record<string, number>; combined: number; perDay: Array<{ date: string; hotel: number; restaurant: number }> };
    revenue: { paid: number; refunded: number; perDay: Array<{ date: string; paid: number }> };
    occupancy: { totalRooms: number; occupiedRooms: number; availableRooms: number; occupancyRate: number; perDay: Array<{ date: string; occupied: number }> };
    support: { total: number; byStatus: Record<string, number>; perDay: Array<{ date: string; created: number; resolved: number }>; avgResolutionHours: number | null };
    accounts: { total: number; byRole: Record<string, number>; perDay: Array<{ date: string; created: number }> };
};

export type DashboardRange = DateRange & { preset: RangePreset | "custom" };
export const dashboardPresets: RangePreset[] = ["last7", "last30", "month", "last90"];

export const money = (value: number) => new Intl.NumberFormat("en-PH", { style: "currency", currency: "PHP", maximumFractionDigits: 0 }).format(value);

/** "in the last 30 days", "this month" or "from 1 Nov to 15 Nov", for tile notes. */
export const rangePhrase = (range: DashboardRange) => range.preset === "custom" ? `from ${shortDate(range.date_from)} to ${shortDate(range.date_to)}`
    : range.preset === "month" ? "this month" : `in the ${rangePresetLabels[range.preset].toLowerCase()}`;

/** Preset buttons plus custom From/To dates; Apply sends the custom range. */
export function DashboardRangeControl({ range, onChange }: { range: DashboardRange; onChange: (range: DashboardRange) => void }) {
    const [draft, setDraft] = useState<DateRange>(range);
    useEffect(() => { setDraft({ date_from: range.date_from, date_to: range.date_to }); }, [range.date_from, range.date_to]);
    const apply = (event: FormEvent) => { event.preventDefault(); onChange({ preset: "custom", ...draft }); };
    return <div className="admin-range-control" role="group" aria-label="Date range">
        <div className="admin-range-presets">{dashboardPresets.map((preset) => <button key={preset} type="button" aria-pressed={range.preset === preset} onClick={() => onChange({ preset, ...presetRange(preset) })}>{rangePresetLabels[preset]}</button>)}</div>
        <form className="admin-range-custom" onSubmit={apply}>
            <label>From<input type="date" value={draft.date_from} onChange={(event) => setDraft((current) => ({ ...current, date_from: event.target.value }))} /></label>
            <label>To<input type="date" value={draft.date_to} onChange={(event) => setDraft((current) => ({ ...current, date_to: event.target.value }))} /></label>
            <button type="submit" className="admin-crud-add">Apply</button>
        </form>
    </div>;
}

const dayRows = <T extends { date: string }>(days: T[], cells: (day: T) => Array<string | number>) => days.map((day) => ({ key: day.date, date: day.date, head: shortDate(day.date), cells: cells(day) }));
const entries = (counts: Record<string, number>) => Object.entries(counts).map(([label, count]) => ({ label, count }));
const sum = (values: number[]) => values.reduce((total, value) => total + value, 0);
const hours = (value: number | null) => value === null ? "—" : `${Math.round(value * 10) / 10} h`;

/** The six Admin dashboard charts for one analytics response. */
export function AdminAnalyticsCharts({ data }: { data: Analytics }) {
    const { reservations, revenue, occupancy, support, accounts } = data;
    const hotel = sum(reservations.perDay.map((day) => day.hotel)); const dining = sum(reservations.perDay.map((day) => day.restaurant));
    const statuses = entries(reservations.byStatus); const roles = entries(accounts.byRole);
    const types = [{ label: "Hotel", count: reservations.byType.HOTEL ?? 0 }, { label: "Dining", count: reservations.byType.RESTAURANT ?? 0 }, { label: "Combined", count: reservations.combined }];
    const created = sum(support.perDay.map((day) => day.created)); const resolved = sum(support.perDay.map((day) => day.resolved));
    const percent = Math.round(occupancy.occupancyRate * 100);
    return <div className="admin-analytics-grid">
        <ChartPanel title="New bookings per day" summary={`${hotel} hotel, ${dining} dining`} empty={reservations.total || hotel || dining ? "" : "No bookings in this range."}
            table={<DataTable label="New bookings per day" columns={["Date", "Hotel", "Dining"]} rows={dayRows(reservations.perDay, (day) => [day.hotel, day.restaurant])} />}>
            <PerDayBars label={`New bookings per day: ${hotel} hotel and ${dining} dining`} series={[{ label: "Hotel", className: "is-hotel" }, { label: "Dining", className: "is-dining" }]} days={reservations.perDay.map((day) => ({ date: day.date, values: [day.hotel, day.restaurant] }))} />
        </ChartPanel>
        <ChartPanel title="Revenue per day" summary={`${money(revenue.paid)} paid · ${money(revenue.refunded)} refunded`} empty={revenue.paid || revenue.refunded ? "" : "No payments in this range."}
            table={<DataTable label="Revenue per day" columns={["Date", "Paid"]} rows={dayRows(revenue.perDay, (day) => [money(day.paid)])} />}>
            <PerDayArea label={`Revenue per day: ${money(revenue.paid)} paid`} format={(value) => `₱${new Intl.NumberFormat("en-PH", { notation: "compact" }).format(value)}`} days={revenue.perDay.map((day) => ({ date: day.date, value: day.paid }))} />
        </ChartPanel>
        <ChartPanel title="Reservation status" summary={`${reservations.total} reservations · ${types.map((type) => `${type.count} ${type.label.toLowerCase()}`).join(", ")}`} empty={reservations.total ? "" : "No reservations in this range."}
            table={<><DataTable label="Reservations by status" columns={["Status", "Reservations"]} rows={statuses.map((item) => ({ key: item.label, head: item.label, cells: [item.count] }))} />
                <DataTable label="Reservations by type" rows={types.map((item) => ({ key: item.label, head: item.label, cells: [item.count] }))} /></>}>
            <BreakdownBars label={`Reservations by status: ${statuses.map((item) => `${item.count} ${item.label.toLowerCase()}`).join(", ")}`} items={statuses.map((item) => ({ ...item, className: `status-${item.label.toLowerCase()}` }))} />
        </ChartPanel>
        <ChartPanel title="Room occupancy" summary={`${occupancy.occupiedRooms} of ${occupancy.totalRooms} rooms occupied now`} empty={occupancy.totalRooms ? "" : "No rooms set up yet."}
            table={<DataTable label="Rooms occupied per day" columns={["Date", "Occupied"]} rows={dayRows(occupancy.perDay, (day) => [day.occupied])} />}>
            <div className="chart-with-ring">
                <RateRing label={`Occupancy now: ${percent}%`} rate={occupancy.occupancyRate} />
                <PerDayArea label={`Rooms occupied per day, out of ${occupancy.totalRooms} rooms`} max={occupancy.totalRooms} days={occupancy.perDay.map((day) => ({ date: day.date, value: day.occupied }))} />
            </div>
        </ChartPanel>
        <ChartPanel title="Support messages" summary={`${support.byStatus.open ?? 0} open · ${support.byStatus.resolved ?? 0} resolved · average resolution ${hours(support.avgResolutionHours)}`}
            empty={support.total || created || resolved ? "" : "No support messages in this range."}
            table={<DataTable label="Support messages per day" columns={["Date", "Created", "Resolved"]} rows={dayRows(support.perDay, (day) => [day.created, day.resolved])} />}>
            <PerDayBars label={`Support messages per day: ${created} created and ${resolved} resolved`} series={[{ label: "Created", className: "is-dining" }, { label: "Resolved", className: "status-confirmed" }]} days={support.perDay.map((day) => ({ date: day.date, values: [day.created, day.resolved] }))} />
        </ChartPanel>
        <ChartPanel title="New accounts per day" summary={`${accounts.total} new accounts`} empty={accounts.total ? "" : "No new accounts in this range."}
            table={<><DataTable label="New accounts per day" columns={["Date", "New accounts"]} rows={dayRows(accounts.perDay, (day) => [day.created])} />
                <DataTable label="New accounts by role" rows={roles.map((item) => ({ key: item.label, head: item.label, cells: [item.count] }))} /></>}>
            <PerDayBars label={`New accounts per day: ${accounts.total} in total`} series={[{ label: "New accounts", className: "is-hotel" }]} days={accounts.perDay.map((day) => ({ date: day.date, values: [day.created] }))} />
            <BreakdownBars label={`New accounts by role: ${roles.map((item) => `${item.count} ${item.label.toLowerCase()}`).join(", ")}`} items={roles.map((item) => ({ ...item, className: "is-hotel" }))} />
        </ChartPanel>
    </div>;
}
