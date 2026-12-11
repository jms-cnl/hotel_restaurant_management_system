import { useEffect, useState, type ReactNode } from "react";
import { apiGet } from "../api";
import { getTodayInManila } from "../reservationStats";
import { AvailabilityCard, RoomAvailabilityCard, TableAvailabilityCard } from "../staffDashboard";
import type { Reservation, Room, RestaurantTable, User } from "../types";
import { BookingDateBlock } from "./BookingDateBlock";
import { CustomerDiningTime } from "./CustomerReservations";
import { LoadingIndicator } from "./LoadingIndicator";
import { ClockIcon, DiningIcon, HotelIcon, OccupancyIcon, PaymentIcon, RefundIcon } from "./NavIcons";
import { StatTile, StatTiles } from "./StatTile";
import { StatusPill } from "./StatusPill";

type DashboardData = { rooms: number };
type OccupancyReport = { totalRooms: number; occupiedRooms: number; occupancyRate: number };

const manilaHour = (now: Date) => Number(new Intl.DateTimeFormat("en-US", { timeZone: "Asia/Manila", hour: "numeric", hourCycle: "h23" }).format(now));

/** "Good morning, Sam" by the time of day in Asia/Manila. */
export const greetingFor = (firstName: string, now = new Date()) => {
    const hour = manilaHour(now);
    const part = hour < 12 ? "morning" : hour < 18 ? "afternoon" : "evening";
    return `Good ${part}${firstName ? `, ${firstName}` : ""}`;
};

const guestName = (item: Reservation) => item.user ? `${item.user.first_name} ${item.user.last_name}`.trim() || item.user.email : "Guest";
const bookingDate = (item: Reservation) => item.reservation_type === "HOTEL" ? item.check_in_date : item.reservation_date;
const isActive = (item: Reservation) => item.status === "Pending" || item.status === "Confirmed";
const manilaDateOf = (timestamp?: string) => timestamp ? getTodayInManila(new Date(timestamp)) : "";
const shiftDate = (date: string, days: number) => { const value = new Date(`${date}T00:00:00Z`); value.setUTCDate(value.getUTCDate() + days); return value.toISOString().slice(0, 10); };
const shortDate = (date: string) => new Intl.DateTimeFormat("en-PH", { day: "numeric", month: "short", timeZone: "UTC" }).format(new Date(`${date}T00:00:00Z`));

/** Accessible chart frame: the SVG is one labelled image; the same numbers sit in a visually hidden table. */
function ChartPanel({ title, summary, children, table }: { title: string; summary: string; children: ReactNode; table: ReactNode }) {
    const id = `chart-${title.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`;
    return <section className="staff-dashboard-panel chart-panel" aria-labelledby={id}>
        <h2 id={id}>{title}</h2>
        <p className="chart-summary">{summary}</p>
        {children}
        <div className="visually-hidden">{table}</div>
    </section>;
}

function BookingsPerDayChart({ days }: { days: Array<{ date: string; hotel: number; dining: number }> }) {
    const width = 560; const height = 200; const left = 28; const bottom = 24; const top = 10;
    const max = Math.max(1, ...days.map((day) => Math.max(day.hotel, day.dining)));
    const ticks = max <= 4 ? Array.from({ length: max + 1 }, (_, index) => index) : [0, Math.round(max / 2), max];
    const slot = (width - left) / days.length; const bar = Math.max(3, Math.min(12, (slot - 6) / 2));
    const y = (value: number) => top + (height - top - bottom) * (1 - value / max);
    const totalHotel = days.reduce((sum, day) => sum + day.hotel, 0); const totalDining = days.reduce((sum, day) => sum + day.dining, 0);
    const label = `Bookings per day, last 14 days: ${totalHotel} hotel and ${totalDining} dining`;
    return <ChartPanel title="Bookings per day" summary={`Last 14 days · ${totalHotel} hotel, ${totalDining} dining`} table={<table aria-label="Bookings per day, last 14 days">
        <thead><tr><th>Date</th><th>Hotel</th><th>Dining</th></tr></thead>
        <tbody>{days.map((day) => <tr key={day.date}><th scope="row" data-date={day.date}>{shortDate(day.date)}</th><td>{day.hotel}</td><td>{day.dining}</td></tr>)}</tbody>
    </table>}>
        <div className="chart-legend" aria-hidden="true"><span><i className="chart-key is-hotel" />Hotel</span><span><i className="chart-key is-dining" />Dining</span></div>
        <svg className="dashboard-chart bookings-chart" viewBox={`0 0 ${width} ${height}`} role="img" aria-label={label} preserveAspectRatio="xMidYMid meet">
            {ticks.map((tick) => <g key={tick} className="chart-grid"><line x1={left} x2={width} y1={y(tick)} y2={y(tick)} /><text x={left - 6} y={y(tick) + 4} textAnchor="end">{tick}</text></g>)}
            {days.map((day, index) => {
                const x = left + index * slot + slot / 2;
                return <g key={day.date} className="chart-day">
                    <title>{`${shortDate(day.date)}: ${day.hotel} hotel, ${day.dining} dining`}</title>
                    <rect className="chart-hit" x={x - slot / 2} y={top} width={slot} height={height - top - bottom} />
                    {day.hotel > 0 && <rect className="chart-bar is-hotel" x={x - bar - 1} y={y(day.hotel)} width={bar} height={y(0) - y(day.hotel)} rx={Math.min(4, bar / 2)} />}
                    {day.dining > 0 && <rect className="chart-bar is-dining" x={x + 1} y={y(day.dining)} width={bar} height={y(0) - y(day.dining)} rx={Math.min(4, bar / 2)} />}
                    {(index % 2 === days.length % 2 || index === days.length - 1) && <text className="chart-axis-label" x={x} y={height - 6} textAnchor="middle">{index === days.length - 1 ? "Today" : shortDate(day.date)}</text>}
                </g>;
            })}
        </svg>
    </ChartPanel>;
}

function StatusChart({ counts }: { counts: Array<{ label: string; count: number }> }) {
    const total = counts.reduce((sum, item) => sum + item.count, 0);
    const max = Math.max(1, ...counts.map((item) => item.count));
    const width = 360; const row = 30; const labelWidth = 92; const valueWidth = 64;
    const label = `Reservations by status: ${counts.map((item) => `${item.count} ${item.label.toLowerCase()}`).join(", ")}`;
    return <ChartPanel title="Status breakdown" summary={`${total} reservations in total`} table={<table aria-label="Reservations by status">
        <thead><tr><th>Status</th><th>Reservations</th></tr></thead>
        <tbody>{counts.map((item) => <tr key={item.label}><th scope="row">{item.label}</th><td>{item.count}</td></tr>)}</tbody>
    </table>}>
        <svg className="dashboard-chart status-chart" viewBox={`0 0 ${width} ${counts.length * row}`} role="img" aria-label={label}>
            {counts.map((item, index) => {
                const barWidth = ((width - labelWidth - valueWidth) * item.count) / max;
                const percent = total ? Math.round((item.count / total) * 100) : 0;
                return <g key={item.label}>
                    <title>{`${item.label}: ${item.count} (${percent}%)`}</title>
                    <text className="chart-label" x={0} y={index * row + 19}>{item.label}</text>
                    <rect className="chart-track" x={labelWidth} y={index * row + 9} width={width - labelWidth - valueWidth} height={12} rx={4} />
                    {item.count > 0 && <rect className={`chart-bar status-${item.label.toLowerCase()}`} x={labelWidth} y={index * row + 9} width={Math.max(4, barWidth)} height={12} rx={4} />}
                    <text className="chart-value" x={width} y={index * row + 19} textAnchor="end">{item.count} · {percent}%</text>
                </g>;
            })}
        </svg>
    </ChartPanel>;
}

function OccupancyChart({ report }: { report: OccupancyReport | null }) {
    if (!report) return <section className="staff-dashboard-panel chart-panel" aria-labelledby="chart-room-occupancy"><h2 id="chart-room-occupancy">Room occupancy</h2><p className="chart-summary">Occupancy is unavailable right now.</p></section>;
    const percent = Math.round(report.occupancyRate * 100);
    const width = 360;
    return <ChartPanel title="Room occupancy" summary={`${report.occupiedRooms} of ${report.totalRooms} rooms occupied`} table={<table aria-label="Room occupancy">
        <tbody><tr><th scope="row">Occupied</th><td>{report.occupiedRooms}</td></tr><tr><th scope="row">Total rooms</th><td>{report.totalRooms}</td></tr><tr><th scope="row">Rate</th><td>{percent}%</td></tr></tbody>
    </table>}>
        <svg className="dashboard-chart occupancy-chart" viewBox={`0 0 ${width} 56`} role="img" aria-label={`Room occupancy: ${report.occupiedRooms} of ${report.totalRooms} rooms occupied (${percent}%)`}>
            <text className="chart-big-value" x={0} y={24}>{percent}%</text>
            <rect className="chart-track" x={0} y={36} width={width} height={14} rx={4} />
            {percent > 0 && <rect className="chart-bar is-hotel" x={0} y={36} width={Math.max(4, (width * Math.min(percent, 100)) / 100)} height={14} rx={4} />}
        </svg>
    </ChartPanel>;
}

function BookingRow({ item, rooms, tables }: { item: Reservation; rooms: Room[]; tables: RestaurantTable[] }) {
    const isHotel = item.reservation_type === "HOTEL";
    const room = rooms.find((candidate) => candidate.room_id === item.room_id) ?? item.room;
    const table = tables.find((candidate) => candidate.table_id === item.table_id) ?? item.restaurant_table;
    const place = isHotel ? `Room ${room?.room_number ?? item.room_id ?? "—"}` : `Table ${table?.table_number ?? item.table_id ?? "—"}${table?.restaurant?.name ? ` at ${table.restaurant.name}` : ""}`;
    return <li className="dashboard-booking-row">
        <BookingDateBlock date={bookingDate(item)} />
        <span className="dashboard-booking-icon" aria-hidden="true">{isHotel ? <HotelIcon /> : <DiningIcon />}</span>
        <div className="dashboard-booking-text"><strong>{guestName(item)}</strong><small>{place}{!isHotel && item.start_time ? <> · <CustomerDiningTime startTime={item.start_time} endTime={item.end_time} /></> : null}</small></div>
        <StatusPill status={item.status} />
    </li>;
}

export function StaffDashboardPage({ user }: { user: User | null }) {
    const [data, setData] = useState<DashboardData | null>(null);
    const [occupancyReport, setOccupancyReport] = useState<OccupancyReport | null>(null);
    const [items, setItems] = useState<Reservation[]>([]);
    const [rooms, setRooms] = useState<Room[]>([]);
    const [tables, setTables] = useState<RestaurantTable[]>([]);
    const [error, setError] = useState("");
    const [loading, setLoading] = useState(true);

    useEffect(() => {
        let active = true;
        Promise.allSettled([
            apiGet<DashboardData>("/dashboard"),
            apiGet<Reservation[]>("/reservations"),
            apiGet<Room[]>("/rooms"),
            apiGet<RestaurantTable[]>("/tables"),
            apiGet<OccupancyReport>("/reports/occupancy"),
        ]).then((results) => {
            if (!active) return;
            const [dashboardResult, reservationResult, roomResult, tableResult, occupancyResult] = results;
            if (dashboardResult.status === "fulfilled") setData(dashboardResult.value);
            else setError(dashboardResult.reason instanceof Error ? dashboardResult.reason.message : "Unable to load dashboard.");
            if (reservationResult.status === "fulfilled") setItems(reservationResult.value);
            if (roomResult.status === "fulfilled") setRooms(roomResult.value);
            if (tableResult.status === "fulfilled") setTables(tableResult.value);
            if (occupancyResult.status === "fulfilled") setOccupancyReport(occupancyResult.value);
        }).finally(() => { if (active) setLoading(false); });
        return () => { active = false; };
    }, []);

    const today = getTodayInManila();
    const cards: AvailabilityCard[] = [new RoomAvailabilityCard(rooms), new TableAvailabilityCard(tables)];
    const hotelReservations = items.filter((item) => item.reservation_type === "HOTEL");
    const diningReservations = items.filter((item) => item.reservation_type === "RESTAURANT");
    const occupancy = occupancyReport ? Math.round(occupancyReport.occupancyRate * 100) : null;
    const pending = items.filter((item) => item.status === "Pending").length;
    const todays = items.filter((item) => isActive(item) && bookingDate(item) === today)
        .sort((left, right) => (left.reservation_type === right.reservation_type ? (left.start_time ?? "").localeCompare(right.start_time ?? "") : left.reservation_type === "HOTEL" ? -1 : 1));
    const days = Array.from({ length: 14 }, (_, index) => shiftDate(today, index - 13)).map((date) => {
        const created = items.filter((item) => manilaDateOf(item.created_at) === date);
        return { date, hotel: created.filter((item) => item.reservation_type === "HOTEL").length, dining: created.filter((item) => item.reservation_type === "RESTAURANT").length };
    });
    const statusCounts = ["Pending", "Confirmed", "Completed", "Cancelled", "Rejected"].map((label) => ({ label, count: items.filter((item) => item.status === label).length }));
    const payments = { paid: items.filter((item) => item.payment_status === "paid").length, refunded: items.filter((item) => item.payment_status === "refunded").length, unpaid: items.filter((item) => isActive(item) && item.payment_status === "unpaid").length };
    const arrivals = hotelReservations.filter((item) => isActive(item) && (item.check_in_date ?? "") >= today)
        .sort((left, right) => (left.check_in_date ?? "").localeCompare(right.check_in_date ?? "") || left.reservation_id - right.reservation_id).slice(0, 5);
    const recent = [...items].sort((left, right) => Date.parse(right.created_at ?? "") - Date.parse(left.created_at ?? "")).slice(0, 5);
    const roleName = user?.role?.role_name ?? "Staff";

    return <section className="listing-section staff-dashboard-page">
        {error && <div className="alert error" role="alert">{error}</div>}
        <div className="staff-dashboard-heading">
            <div>
                <h1>{greetingFor(user?.first_name ?? "")}</h1>
                <p className="staff-manage-description">Here's what's happening at the hotel today.</p>
            </div>
            <span className="staff-dashboard-badge">{roleName}</span>
        </div>
        {loading && <LoadingIndicator label="Loading dashboard…" />}
        <StatTiles label="Dashboard summary">
            <StatTile icon={<HotelIcon />} label="Hotel bookings" value={hotelReservations.filter(isActive).length} note={`${hotelReservations.length} in total`} />
            <StatTile icon={<DiningIcon />} label="Dining reservations" value={diningReservations.filter(isActive).length} note={`${diningReservations.length} in total`} />
            <StatTile icon={<OccupancyIcon />} label="Room occupancy" value={occupancy === null ? "—" : `${occupancy}%`} note={occupancyReport ? `${occupancyReport.occupiedRooms} of ${occupancyReport.totalRooms} rooms occupied` : "Unavailable right now"} />
            <StatTile icon={<ClockIcon />} label="Pending approval" value={pending} note="Waiting for a decision" />
        </StatTiles>
        <div className="staff-dashboard-grid">
            <section className="staff-dashboard-panel" aria-labelledby="dashboard-today">
                <h2 id="dashboard-today">Today</h2>
                {todays.length ? <ul className="dashboard-booking-list">{todays.map((item) => <BookingRow key={item.reservation_id} item={item} rooms={rooms} tables={tables} />)}</ul>
                    : !loading && <p className="dashboard-empty">No check-ins or table bookings today.</p>}
            </section>
            <section className="staff-dashboard-panel" aria-labelledby="dashboard-arrivals">
                <h2 id="dashboard-arrivals">Upcoming arrivals</h2>
                {arrivals.length ? <ul className="dashboard-booking-list">{arrivals.map((item) => <BookingRow key={item.reservation_id} item={item} rooms={rooms} tables={tables} />)}</ul>
                    : !loading && <p className="dashboard-empty">No upcoming check-ins.</p>}
            </section>
        </div>
        <BookingsPerDayChart days={days} />
        <div className="staff-dashboard-grid">
            <StatusChart counts={statusCounts} />
            <div className="staff-dashboard-stack">
                <OccupancyChart report={occupancyReport} />
                <section className="staff-dashboard-panel" aria-labelledby="dashboard-payments">
                    <h2 id="dashboard-payments">Payments</h2>
                    <div className="dashboard-payments">
                        <div><span className="dashboard-payment-icon" aria-hidden="true"><PaymentIcon /></span><span>Paid deposits</span><strong>{payments.paid}</strong></div>
                        <div><span className="dashboard-payment-icon" aria-hidden="true"><RefundIcon /></span><span>Refunds</span><strong>{payments.refunded}</strong></div>
                        <div><span className="dashboard-payment-icon" aria-hidden="true"><ClockIcon /></span><span>Awaiting payment</span><strong>{payments.unpaid}</strong></div>
                    </div>
                </section>
            </div>
        </div>
        <section className="staff-dashboard-panel" aria-labelledby="dashboard-inventory">
            <h2 id="dashboard-inventory">Inventory status</h2>
            <div className="staff-inventory-status-cards">
                {cards.map((card) => {
                    const counts = card.getStatusCounts();
                    return <article className="staff-dashboard-stat" key={card.resourceName}>
                        <h3>{card.resourceName}</h3>
                        <div className="staff-inventory-status-counts">
                            {Object.entries(counts).map(([status, count]) => <p key={status}><span>{status}</span><strong>{count}</strong></p>)}
                        </div>
                    </article>;
                })}
            </div>
        </section>
        <section className="staff-dashboard-panel" aria-labelledby="dashboard-activity">
            <h2 id="dashboard-activity">Recent activity</h2>
            {recent.length ? <ul className="dashboard-booking-list">{recent.map((item) => <BookingRow key={item.reservation_id} item={item} rooms={rooms} tables={tables} />)}</ul>
                : !loading && <p className="dashboard-empty">No recent reservations.</p>}
        </section>
        {!data && !loading && !error && <p className="empty">No dashboard data.</p>}
    </section>;
}
