import { useEffect, useState, type ReactNode } from "react";
import { apiGet, apiPatch } from "../api";
import { useAuth } from "../auth";
import { isAdmin, isManager } from "../appAccess";
import { formatAdminCombinedBookingDateTime } from "../bookingTime";
import type { CombinedBooking, Hotel, Restaurant, RestaurantTable, Room } from "../types";
import { PaymentPill } from "./PaymentPill";
import { LoadingIndicator } from "./LoadingIndicator";
import { useConfirmation } from "./ConfirmationDialog";
import { ReservationsHeader } from "./ReservationsChrome";
import { BookingDateBlock, BookingDetails, formatBookingDate } from "./BookingDateBlock";
import { CombinedStaffReservationActions } from "./StaffReservationActions";
import { StatusPill } from "./StatusPill";
import { PageHeading } from "./PageHeading";

export const reportRequestPath = (report: string, filters: Record<string, string>) => {
    const query = new URLSearchParams(Object.entries(filters).filter(([, value]) => value));
    return `/reports/${report}${query.toString() ? `?${query}` : ""}`;
};

export const reportHasNoRows = (report: string, data: Record<string, unknown> | null) =>
    Boolean(data && ["reservations", "revenue", "tables"].includes(report) && Array.isArray(data.reservations) && data.reservations.length === 0);

/** Staff and Admin combined bookings: one card per booking with its date, guest, room and table, pills and allowed status moves. */
export function CombinedBookings() {
    const { user } = useAuth(); const manager = isManager(user); const staff = !isAdmin(user);
    const [items, setItems] = useState<CombinedBooking[]>([]); const [rooms, setRooms] = useState<Room[]>([]); const [tables, setTables] = useState<RestaurantTable[]>([]); const [error, setError] = useState(""); const [loading, setLoading] = useState(true);
    const confirmation = useConfirmation();
    const load = () => { setLoading(true); apiGet<CombinedBooking[]>("/combined-bookings").then(setItems).catch(e => setError(e.message)).finally(() => setLoading(false)); };
    useEffect(() => { load(); apiGet<Room[]>("/rooms").then(setRooms).catch(() => undefined); apiGet<RestaurantTable[]>("/tables").then(setTables).catch(() => undefined); }, []);
    const status = async (item: CombinedBooking, next: string) => { setError(""); try { await apiPatch(`/combined-bookings/${item.combined_booking_id}/status`, { status: next }); confirmation.show({ title: "Booking updated", body: `Combined booking #${item.combined_booking_id} is now ${next.toLowerCase()}.` }); load(); } catch (e) { setError(e instanceof Error ? e.message : "Status update failed"); } };
    return <section className="listing-section reservations-page combined-bookings-page">
        <ReservationsHeader title="Combined bookings" description="Room and table booked together for one guest, with their status and payment." />
        {confirmation.dialog}
        {error && <div className="alert error" role="alert">{error}</div>}
        {loading ? <div className="reservations-empty-state"><LoadingIndicator label="Loading combined bookings…" /></div>
            : items.length === 0 ? <div className="reservations-empty-state"><h2>No combined bookings yet</h2><p>Combined stays planned for guests will show here.</p></div>
            : <div className="reservation-list">{items.map(item => {
                const hotelReservation = item.reservation?.find(reservation => reservation.room_id != null);
                const diningReservation = item.reservation?.find(reservation => reservation.table_id != null);
                const room = rooms.find(candidate => candidate.room_id === hotelReservation?.room_id) ?? hotelReservation?.room;
                const table = tables.find(candidate => candidate.table_id === diningReservation?.table_id) ?? diningReservation?.restaurant_table;
                const guest = item.user ? `${item.user.first_name} ${item.user.last_name}`.trim() || item.user.email : "—";
                const dining = formatAdminCombinedBookingDateTime(diningReservation?.reservation_date, diningReservation?.start_time, diningReservation?.end_time);
                const parts = [room ? `Room ${room.room_number}` : "", table ? `Table ${table.table_number}${table.restaurant?.name ? ` at ${table.restaurant.name}` : ""}` : ""].filter(Boolean).join(" + ");
                return <article className="reservation-card booking-row" key={item.combined_booking_id}>
                    <BookingDateBlock date={hotelReservation?.check_in_date ?? diningReservation?.reservation_date} />
                    <div className="reservation-details">
                        <div className="reservation-card-heading"><div><h2>{guest}</h2><p>{parts || "Room and table"}</p></div><div className="reservation-card-pills"><PaymentPill status={item.payment_status} /></div></div>
                        <BookingDetails items={[["Check-in", formatBookingDate(hotelReservation?.check_in_date)], ["Check-out", formatBookingDate(hotelReservation?.check_out_date)], ["Dining", dining || "—"]]} />
                        <div className="reservation-card-footer"><small>Combined booking #{item.combined_booking_id}</small>{manager ? <CombinedStaffReservationActions item={item} canManage={!staff || Boolean(item.can_manage)} onStatusChange={next => void status(item, next)} /> : <StatusPill status={item.status} />}</div>
                    </div>
                </article>;
            })}</div>}
    </section>;
}

export function Reports() {
    const { user } = useAuth();
    return isAdmin(user) ? <AdminReports /> : <StaffReports />;
}

function StaffReports() {
    const [report, setReport] = useState<AdminReportType>("reservations"); const [filters, setFilters] = useState(emptyReportFilters);
    const [data, setData] = useState<Record<string, unknown> | null>(null); const [error, setError] = useState(""); const [loading, setLoading] = useState(true);
    const load = async () => { setLoading(true); setError(""); try { setData(await apiGet<Record<string, unknown>>(reportRequestPath(report, filters))); } catch (e) { setError(e instanceof Error ? e.message : "Unable to load report"); } finally { setLoading(false); } };
    useEffect(() => { void load(); }, []);
    const options = useReportFilterOptions();
    const hasNoRows = reportHasNoRows(report, data);
    return <section className="listing-section staff-reports">
        {reportHeading}
        <ReportFilterCard report={report} filters={filters} options={options} onReportChange={setReport} onFilterChange={(key, value) => setFilters(current => ({ ...current, [key]: value }))} onSubmit={() => void load()} />
        {error && <div className="alert error" role="alert">{error}</div>}
        {loading ? <LoadingIndicator label="Loading report…" /> : hasNoRows ? <p className="empty">No matching records.</p> : data ? <div className="report-block"><h2>{reportTitle[report]}</h2><pre>{JSON.stringify(data, null, 2)}</pre></div> : <p className="empty">No report data.</p>}
    </section>;
}

type AdminReportType = "reservations" | "revenue" | "occupancy" | "tables";
type AdminReportViewProps = { report: AdminReportType; data?: Record<string, any> | null; loading?: boolean; error?: string; filters?: ReactNode };

const reportHeading = <PageHeading title="Reports" description="Bookings, revenue and occupancy for the dates and places you choose." />;
const emptyReportFilters = { date_from: "", date_to: "", status: "", type: "", hotel_id: "", restaurant_id: "", room_id: "", table_id: "" };
type ReportFilters = typeof emptyReportFilters;

const reportTitle: Record<AdminReportType, string> = {
    reservations: "Reservation summary",
    revenue: "Revenue report",
    occupancy: "Room occupancy",
    tables: "Table reservations",
};

const reportNumber = (value: unknown) => Number.isFinite(Number(value)) ? Number(value) : 0;
const reportMoney = (value: unknown) => new Intl.NumberFormat("en-PH", { style: "currency", currency: "PHP", maximumFractionDigits: 0 }).format(reportNumber(value));
const reportDate = (reservation: Record<string, any>) => reservation.reservation_type === "HOTEL"
    ? `${reservation.check_in_date ?? "—"}${reservation.check_out_date ? ` – ${reservation.check_out_date}` : ""}`
    : reservation.reservation_date ?? "—";
const reportResource = (reservation: Record<string, any>) => {
    const room = Array.isArray(reservation.room) ? reservation.room[0] : reservation.room;
    const table = Array.isArray(reservation.restaurant_table) ? reservation.restaurant_table[0] : reservation.restaurant_table;
    return room?.room_number ? `Room ${room.room_number}` : table?.table_number ? `Table ${table.table_number}${table.restaurant?.name ? ` · ${table.restaurant.name}` : ""}` : "—";
};

export function AdminReportsView({ report, data = null, loading = false, error = "", filters }: AdminReportViewProps) {
    const page = (content: ReactNode) => <section className="listing-section admin-page admin-reports">{reportHeading}{filters}{content}</section>;
    if (loading) return page(<LoadingIndicator label="Loading report…" />);
    if (error) return page(<div className="alert error" role="alert">{error}</div>);
    if (!data) return page(<p className="admin-empty">Choose report filters and load a report.</p>);

    const rows: Record<string, any>[] = report === "occupancy" ? (data.roomUtilization ?? []) : (data.reservations ?? []);
    const empty = report === "occupancy" ? rows.length === 0 : (report === "revenue" ? (data.reservations ?? []).length === 0 : rows.length === 0);
    const statusBreakdown = data.summary?.statusBreakdown ?? {};
    const cards: Array<{ label: string; value: string }> = report === "reservations" ? [
        { label: "Total reservations", value: String(reportNumber(data.summary?.totalReservations)) },
        { label: "Hotel reservations", value: String(reportNumber(data.summary?.hotelReservations)) },
        { label: "Table reservations", value: String(reportNumber(data.summary?.restaurantReservations)) },
        { label: "Combined reservations", value: String(reportNumber(data.summary?.combinedChildReservations)) },
    ] : report === "tables" ? [
        { label: "Total table reservations", value: String(reportNumber(data.summary?.totalTableReservations)) },
        ...["Pending", "Confirmed", "Completed"].map(status => ({ label: status, value: String(reportNumber(statusBreakdown[status])) })),
    ] : report === "revenue" ? [
        { label: "Total revenue", value: reportMoney(data.totalRevenue) },
        { label: "Hotel revenue", value: reportMoney(data.hotelRevenue) },
        { label: "Restaurant revenue", value: reportMoney(data.restaurantRevenue) },
    ] : [
        { label: "Occupancy rate", value: `${Math.round(reportNumber(data.occupancyRate) * 100)}%` },
        { label: "Occupied rooms", value: String(reportNumber(data.occupiedRooms)) },
        { label: "Available rooms", value: String(reportNumber(data.availableRooms)) },
        { label: "Total rooms", value: String(reportNumber(data.totalRooms)) },
    ];

    return <section className="listing-section admin-page admin-reports">
        {reportHeading}
        {filters}
        <div className="admin-stat-grid">{cards.map(card => <article className="admin-stat-card" key={card.label}><p>{card.label}</p><strong>{card.value}</strong></article>)}</div>
        <section className="admin-panel"><h2>{reportTitle[report]}</h2>{empty ? <div className="admin-empty" role="status"><strong>No matching records.</strong></div> : <div className="admin-crud-table-wrap data-table-wrap"><table className="admin-crud-table data-table"><thead>{report === "occupancy" ? <tr><th>Room</th><th>Room type</th><th>Occupancy</th><th>Reservations</th></tr> : <tr><th>Date</th><th>Type</th><th>Booking</th><th>Status</th><th>Combined</th></tr>}</thead><tbody>{report === "occupancy" ? rows.map((entry, index) => {
            const room = Array.isArray(entry.room) ? entry.room[0] : entry.room;
            return <tr key={`${room?.room_number ?? "room"}-${index}`}><td>{room?.room_number ? `Room ${room.room_number}` : "—"}</td><td>{room?.room_type ?? "—"}</td><td>{entry.occupied ? "Occupied" : "Available"}</td><td>{Array.isArray(entry.reservations) ? entry.reservations.length : 0}</td></tr>;
        }) : rows.map((reservation, index) => <tr key={`${reservation.reservation_type ?? "reservation"}-${reportDate(reservation)}-${index}`}><td>{reportDate(reservation)}{reservation.start_time && <> <small>{String(reservation.start_time).slice(0, 5)}{reservation.end_time ? `–${String(reservation.end_time).slice(0, 5)}` : ""}</small></>}</td><td>{reservation.reservation_type === "HOTEL" ? "Hotel" : "Table"}</td><td>{reportResource(reservation)}</td><td>{reservation.status ?? "—"}</td><td>{reservation.combined_booking_id ? "Yes" : "No"}</td></tr>)}</tbody></table></div>}</section>
    </section>;
}

type ReportFilterOption = { value: string; label: string };
type ReportFilterOptions = Record<"hotels" | "restaurants" | "rooms" | "tables", ReportFilterOption[] | null>;

function ReportResourceField({ label, allLabel, value, options, onChange }: { label: string; allLabel: string; value: string; options: ReportFilterOption[] | null; onChange: (value: string) => void }) {
    return <label>{label}{options
        ? <select value={value} onChange={event => onChange(event.target.value)}><option value="">{allLabel}</option>{options.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}</select>
        : <input inputMode="numeric" placeholder={`${label} ID`} value={value} onChange={event => onChange(event.target.value)} />}</label>;
}

/** Hotel, restaurant, room and table choices for the report filters; null where a list could not be loaded (an ID box is shown instead). */
function useReportFilterOptions() {
    const [options, setOptions] = useState<ReportFilterOptions>({ hotels: null, restaurants: null, rooms: null, tables: null });
    useEffect(() => {
        let active = true;
        Promise.allSettled([apiGet<Hotel[]>("/hotels"), apiGet<Restaurant[]>("/restaurants"), apiGet<Room[]>("/rooms"), apiGet<RestaurantTable[]>("/tables")]).then(([hotels, restaurants, rooms, tables]) => {
            if (!active) return;
            const value = <T,>(result: PromiseSettledResult<T[]>) => result.status === "fulfilled" && Array.isArray(result.value) ? result.value : null;
            setOptions({
                hotels: value(hotels)?.map(hotel => ({ value: String(hotel.hotel_id), label: hotel.name })) ?? null,
                restaurants: value(restaurants)?.map(restaurant => ({ value: String(restaurant.restaurant_id), label: restaurant.name })) ?? null,
                rooms: value(rooms)?.map(room => ({ value: String(room.room_id), label: `Room ${room.room_number}${room.room_type ? ` · ${room.room_type}` : ""}` })) ?? null,
                tables: value(tables)?.map(table => ({ value: String(table.table_id), label: `Table ${table.table_number}${table.restaurant?.name ? ` · ${table.restaurant.name}` : ""}` })) ?? null,
            });
        });
        return () => { active = false; };
    }, []);
    return options;
}

/** The report filter card shared by Staff and Admin Reports. */
function ReportFilterCard({ report, filters, options, onReportChange, onFilterChange, onSubmit }: {
    report: AdminReportType; filters: ReportFilters; options: ReportFilterOptions;
    onReportChange: (report: AdminReportType) => void; onFilterChange: (key: keyof ReportFilters, value: string) => void; onSubmit: () => void;
}) {
    return <form className="admin-crud-panel admin-crud-toolbar admin-report-filters report-filter-card" aria-label="Report filters" onSubmit={event => { event.preventDefault(); onSubmit(); }}>
        <label className="report-select-field">Report<select value={report} onChange={event => onReportChange(event.target.value as AdminReportType)}><option value="reservations">Reservation summary/status</option><option value="revenue">Revenue</option><option value="occupancy">Room occupancy</option><option value="tables">Table reservations</option></select></label>
        <label>From<input type="date" value={filters.date_from} onChange={event => onFilterChange("date_from", event.target.value)} /></label><label>To<input type="date" value={filters.date_to} onChange={event => onFilterChange("date_to", event.target.value)} /></label>
        <label>Status<select value={filters.status} onChange={event => onFilterChange("status", event.target.value)}><option value="">All statuses</option>{["Pending", "Confirmed", "Rejected", "Completed", "Cancelled"].map(status => <option key={status}>{status}</option>)}</select></label>
        <label>Type<select value={filters.type} onChange={event => onFilterChange("type", event.target.value)}><option value="">All types</option><option value="HOTEL">Hotel</option><option value="RESTAURANT">Dining</option></select></label>
        <ReportResourceField label="Hotel" allLabel="All hotels" value={filters.hotel_id} options={options.hotels} onChange={value => onFilterChange("hotel_id", value)} />
        <ReportResourceField label="Restaurant" allLabel="All restaurants" value={filters.restaurant_id} options={options.restaurants} onChange={value => onFilterChange("restaurant_id", value)} />
        <ReportResourceField label="Room" allLabel="All rooms" value={filters.room_id} options={options.rooms} onChange={value => onFilterChange("room_id", value)} />
        <ReportResourceField label="Table" allLabel="All tables" value={filters.table_id} options={options.tables} onChange={value => onFilterChange("table_id", value)} />
        <div className="admin-report-filter-actions"><button type="submit" className="admin-crud-add">Load report</button></div>
    </form>;
}

function AdminReports() {
    const [report, setReport] = useState<AdminReportType>("reservations");
    const [filters, setFilters] = useState(emptyReportFilters);
    const [data, setData] = useState<Record<string, any> | null>(null);
    const [error, setError] = useState("");
    const [loading, setLoading] = useState(true);
    const load = async () => {
        setLoading(true);
        setError("");
        try { setData(await apiGet<Record<string, any>>(reportRequestPath(report, filters))); }
        catch (caught) { setData(null); setError(caught instanceof Error ? caught.message : "Unable to load report"); }
        finally { setLoading(false); }
    };
    useEffect(() => { void load(); }, []);
    const options = useReportFilterOptions();
    const filterCard = <ReportFilterCard report={report} filters={filters} options={options} onReportChange={setReport} onFilterChange={(key, value) => setFilters(current => ({ ...current, [key]: value }))} onSubmit={() => void load()} />;
    return <AdminReportsView report={report} data={data} loading={loading} error={error} filters={filterCard} />;
}
