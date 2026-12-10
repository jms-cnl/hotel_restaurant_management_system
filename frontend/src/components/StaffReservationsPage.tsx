import { useEffect, useState, type FormEvent } from "react";
import { apiGet, apiPatch, apiPost } from "../api";
import { useAuth } from "../auth";
import { isAdmin, isManager, role } from "../appAccess";
import { canCompleteReservation, countUpcomingBookings, getBookingDateTimeBounds, getNightCountLabel, getTodayInManila, statusOptionsForCompletion, validateDiningBooking, validateHotelBookingDates } from "../reservationStats";
import { combinedBookingCountDisplay, loadCombinedBookingCountWithState } from "../adminBookings";
import { canCancelCombinedBooking } from "../customerData";
import { type CombinedBooking, type Hotel, type Reservation, type ReservationHistory, type RestaurantTable, type Room } from "../types";
import { CombinedStayWizard } from "./CombinedStayWizard";
import { ReservationCreateForm } from "./ReservationCreateForm";
import { refreshStaffReservationLists } from "../staffBookingRefresh";
import { CombinedStaffReservationActions, StaffReservationActions } from "./StaffReservationActions";
import { PaymentPill } from "./PaymentPill";
import { LoadingIndicator } from "./LoadingIndicator";
import { SuccessMessage } from "./SuccessMessage";
import { ReservationsHeader, ReservationsTabs, type ReservationCategory } from "./ReservationsChrome";

export function StaffReservationsViewToggle({ view, onViewChange }: { view: "cards" | "table"; onViewChange: (view: "cards" | "table") => void }) {
    return <div className="staff-view-toggle" role="group" aria-label="Reservations view">
        <button type="button" className={view === "cards" ? "active" : ""} aria-label="Card view" title="Card view" aria-pressed={view === "cards"} onClick={() => onViewChange("cards")}>
            <svg aria-hidden="true" viewBox="0 0 24 24"><rect x="3" y="3" width="7" height="7" rx="1" /><rect x="14" y="3" width="7" height="7" rx="1" /><rect x="3" y="14" width="7" height="7" rx="1" /><rect x="14" y="14" width="7" height="7" rx="1" /></svg>
        </button>
        <button type="button" className={view === "table" ? "active" : ""} aria-label="Table view" title="Table view" aria-pressed={view === "table"} onClick={() => onViewChange("table")}>
            <svg aria-hidden="true" viewBox="0 0 24 24"><path d="M8 6h13M8 12h13M8 18h13" /><path d="M3 6h.01M3 12h.01M3 18h.01" /></svg>
        </button>
    </div>;
}

export function Reservations({ initialView = "cards" }: { initialView?: "cards" | "table" } = {}) {
    const { user } = useAuth(); const manager = isManager(user); const [items, setItems] = useState<Reservation[]>([]); const [combinedItems, setCombinedItems] = useState<CombinedBooking[]>([]); const [itemsLoading, setItemsLoading] = useState(true); const [combinedLoading, setCombinedLoading] = useState(true); const [combinedError, setCombinedError] = useState(""); const [rooms, setRooms] = useState<Room[]>([]); const [tables, setTables] = useState<RestaurantTable[]>([]); const [selected, setSelected] = useState<Reservation | null>(null); const [selectedCombined, setSelectedCombined] = useState<CombinedBooking | null>(null); const [history, setHistory] = useState<ReservationHistory[]>([]); const [type, setType] = useState("HOTEL"); const [statusFilter, setStatusFilter] = useState(""); const [category, setCategory] = useState<"Hotel" | "Dining" | "Combined">("Hotel"); const [search, setSearch] = useState(""); const [error, setError] = useState(""); const [message, setMessage] = useState(""); const [showCombinedWizard, setShowCombinedWizard] = useState(false); const [manageView, setManageView] = useState(initialView === "table");
    const [form, setForm] = useState<Record<string, string>>({});
    const load = () => { setItemsLoading(true); return apiGet<Reservation[]>(`/reservations${statusFilter ? `?status=${statusFilter}` : ""}`).then(setItems).catch(e => { setError(e.message); }).finally(() => setItemsLoading(false)); };
    const loadCombined = () => {
        setCombinedError("");
        return loadCombinedBookingCountWithState(() => apiGet<CombinedBooking[]>("/combined-bookings"), setCombinedLoading)
            .then(({ bookings }) => { setCombinedItems(bookings); setCombinedError(""); })
            .catch(e => { setCombinedItems([]); setCombinedError(e instanceof Error ? e.message : "Unable to load combined bookings"); setError(e instanceof Error ? e.message : "Unable to load combined bookings"); })
            ;
    };
    useEffect(() => { load(); loadCombined(); apiGet<Room[]>("/rooms").then(setRooms).catch(() => undefined); apiGet<RestaurantTable[]>("/tables").then(setTables).catch(() => undefined); }, [statusFilter]);
    const bookingBounds = getBookingDateTimeBounds();
    const submit = async (event: FormEvent) => {
        event.preventDefault(); setError(""); setMessage("");
        const validationError = type === "HOTEL"
            ? validateHotelBookingDates(form.check_in_date ?? "", form.check_out_date ?? "")
            : validateDiningBooking(form.reservation_date ?? "", form.start_time ?? "", form.end_time ?? "");
        if (validationError) { setError(validationError); return; }
        try { await apiPost("/reservations", { ...form, reservation_type: type, room_id: type === "HOTEL" ? Number(form.room_id) : null, table_id: type === "RESTAURANT" ? Number(form.table_id) : null }); setForm({}); setMessage("Reservation created"); load(); } catch (e) { setError(e instanceof Error ? e.message : "Reservation failed"); }
    };
    const show = async (item: Reservation) => { setSelected(item); setSelectedCombined(null); try { setHistory(await apiGet<ReservationHistory[]>(`/reservations/${item.reservation_id}/history`)); } catch (e) { setError(e instanceof Error ? e.message : "History failed"); } };
    const showCombined = async (item: CombinedBooking) => { setSelected(null); setSelectedCombined(item); const child = item.reservation?.[0]; if (child) { try { setHistory(await apiGet<ReservationHistory[]>(`/reservations/${child.reservation_id}/history`)); } catch (e) { setError(e instanceof Error ? e.message : "History failed"); } } else setHistory([]); };
    const status = async (item: Reservation, next: string) => { try { await apiPatch(`/reservations/${item.reservation_id}/status`, { status: next }); setMessage("Status updated"); load(); } catch (e) { setError(e instanceof Error ? e.message : "Status update failed"); } };
    const combinedStatus = async (item: CombinedBooking, next: string) => { try { await apiPatch(`/combined-bookings/${item.combined_booking_id}/status`, { status: next }); setMessage("Status updated"); loadCombined(); } catch (e) { setError(e instanceof Error ? e.message : "Status update failed"); } };
    const manageType = category === "Dining" ? "Restaurant" : category;
    const changeCategory = (next: ReservationCategory) => { setCategory(next); setSelected(null); setSelectedCombined(null); if (next === "Combined") void loadCombined(); };
    const hotelCount = items.filter(item => item.reservation_type === "HOTEL").length;
    const diningCount = items.filter(item => item.reservation_type === "RESTAURANT").length;
    const upcomingCount = countUpcomingBookings(items, combinedItems, getTodayInManila());
    const displayed = items.filter(item => item.reservation_type === (category === "Dining" ? "RESTAURANT" : "HOTEL"));
    const displayedCombined = combinedItems.filter(item => !statusFilter || item.status === statusFilter);
    const managedItems = items.filter(item => {
        if (manageType === "Combined" || item.reservation_type !== (manageType === "Hotel" ? "HOTEL" : "RESTAURANT")) return false;
        const room = rooms.find(candidate => candidate.room_id === item.room_id) ?? item.room;
        const table = tables.find(candidate => candidate.table_id === item.table_id) ?? item.restaurant_table;
        return `${item.reservation_id} ${item.user?.first_name ?? ""} ${item.user?.last_name ?? ""} ${room?.hotel?.name ?? table?.restaurant?.name ?? ""} ${room?.room_number ?? table?.table_number ?? ""}`.toLowerCase().includes(search.toLowerCase());
    });
    const managedCombinedItems = combinedItems.filter(item => {
        const hotelReservation = item.reservation?.find(reservation => reservation.room_id != null);
        const diningReservation = item.reservation?.find(reservation => reservation.table_id != null);
        const room = rooms.find(candidate => candidate.room_id === hotelReservation?.room_id);
        const table = tables.find(candidate => candidate.table_id === diningReservation?.table_id);
        return `${item.combined_booking_id} ${item.user?.first_name ?? ""} ${item.user?.last_name ?? ""} ${room?.hotel?.name ?? ""} ${table?.restaurant?.name ?? ""} ${room?.room_number ?? ""} ${table?.table_number ?? ""}`.toLowerCase().includes(search.toLowerCase());
    });
    const listContent = <>
        <div className="staff-manage-toolbar">
            <input type="search" placeholder="Search by reservation ID, guest, or property..." aria-label="Search reservations" value={search} onChange={event => setSearch(event.target.value)} />
            <span>{manageType === "Combined" ? managedCombinedItems.length : managedItems.length} reservations</span>
        </div>
        <div className="staff-table-wrap data-table-wrap">
            <table className="staff-reservations-table data-table">
                <thead><tr><th>Reservation</th><th>Guest</th><th>Property / Booking</th><th>Date</th><th>Status</th><th>Payment</th><th>Actions</th></tr></thead>
                <tbody>{manageType === "Combined" ? managedCombinedItems.map(item => {
                    const hotelReservation = item.reservation?.find(reservation => reservation.room_id != null);
                    const diningReservation = item.reservation?.find(reservation => reservation.table_id != null);
                    const room = rooms.find(candidate => candidate.room_id === hotelReservation?.room_id) ?? hotelReservation?.room;
                    const table = tables.find(candidate => candidate.table_id === diningReservation?.table_id) ?? diningReservation?.restaurant_table;
                    const guest = item.user ? `${item.user.first_name} ${item.user.last_name}`.trim() || item.user.email : "—";
                    return <tr key={item.combined_booking_id}><td><strong>#{item.combined_booking_id}</strong><small>{item.reservation?.length ?? 0} reservations</small></td><td>{guest}</td><td><strong>{room?.hotel?.name ?? (room ? `Hotel #${room.hotel_id}` : "—")}{table?.restaurant?.name ? ` + ${table.restaurant.name}` : ""}</strong><small>{room ? `Room ${room.room_number}` : "—"}{table ? ` · Table ${table.table_number}` : ""}</small></td><td>{hotelReservation?.check_in_date?.slice(0, 10) ?? diningReservation?.reservation_date?.slice(0, 10) ?? "—"}{hotelReservation?.check_out_date && <small>Until {hotelReservation.check_out_date.slice(0, 10)}</small>}</td><td>{role(user) !== "Staff" || item.can_manage ? <select aria-label={`Status for combined booking ${item.combined_booking_id}`} className={`staff-status-select ${item.status.toLowerCase()}`} value={item.status} onChange={event => combinedStatus(item, event.target.value)}>{statusOptionsForCompletion(item).map(value => <option key={value} disabled={value === "Completed" && !canCompleteReservation(item)}>{value}</option>)}</select> : <small>Dining at another restaurant — view only</small>}</td><td><PaymentPill status={item.payment_status} /></td><td><div className="staff-table-actions"><button type="button" onClick={() => showCombined(item)}>View</button></div></td></tr>;
                }) : managedItems.map(item => {
                    const room = rooms.find(candidate => candidate.room_id === item.room_id) ?? item.room;
                    const table = tables.find(candidate => candidate.table_id === item.table_id) ?? item.restaurant_table;
                    const propertyName = room?.hotel?.name ?? table?.restaurant?.name ?? "—";
                    const bookingName = room ? `${room.room_type} · Room ${room.room_number}` : table ? `Table ${table.table_number}` : "—";
                    const startDate = item.reservation_type === "HOTEL" ? item.check_in_date : item.reservation_date;
                    const endDate = item.reservation_type === "HOTEL" ? item.check_out_date : null;
                    return <tr key={item.reservation_id}>
                        <td><strong>#{item.reservation_id}</strong><small>{item.reservation_type}</small></td>
                        <td>{item.user ? `${item.user.first_name} ${item.user.last_name}`.trim() || item.user.email : "—"}</td>
                        <td><strong>{propertyName}</strong><small>{bookingName}{room?.price_per_night != null ? ` · ₱${Number(room.price_per_night).toLocaleString("en-PH")}/night` : ""}</small></td>
                        <td>{startDate?.slice(0, 10) ?? "—"}{endDate && <small>Until {endDate.slice(0, 10)}</small>}{item.reservation_type === "RESTAURANT" && item.start_time && item.end_time && <small>{item.start_time}–{item.end_time}</small>}</td>
                        <td><select aria-label={`Status for reservation ${item.reservation_id}`} className={`staff-status-select ${item.status.toLowerCase()}`} value={item.status} onChange={event => status(item, event.target.value)}>{statusOptionsForCompletion(item).map(value => <option key={value} disabled={value === "Completed" && !canCompleteReservation(item)}>{value}</option>)}</select></td><td><PaymentPill status={item.payment_status} /></td>
                        <td><div className="staff-table-actions"><button type="button" onClick={() => show(item)}>View</button></div></td>
                    </tr>;
                })}{(manageType === "Combined" ? combinedLoading : itemsLoading) ? <tr><td colSpan={7} className="staff-empty-state"><LoadingIndicator label="Loading reservations…" /></td></tr> : (manageType === "Combined" ? managedCombinedItems.length === 0 : managedItems.length === 0) && <tr><td colSpan={7} className="staff-empty-state">No reservations match your search.</td></tr>}</tbody>
            </table>
        </div>
        {selected && <section className="staff-manage-panel"><h2>Reservation #{selected.reservation_id}</h2><p><strong>Type:</strong> {selected.reservation_type}</p><p><strong>Guest:</strong> {selected.user ? `${selected.user.first_name} ${selected.user.last_name}`.trim() || selected.user.email : "—"}</p><p><strong>Property:</strong> {selected.room?.hotel?.name ?? rooms.find(room => room.room_id === selected.room_id)?.hotel?.name ?? selected.restaurant_table?.restaurant?.name ?? tables.find(table => table.table_id === selected.table_id)?.restaurant?.name ?? "—"}</p><p><strong>Room / Booking:</strong> {selected.room ? `${selected.room.room_type} · Room ${selected.room.room_number}` : selected.restaurant_table ? `Table ${selected.restaurant_table.table_number}` : "—"}</p><p><strong>Date:</strong> {selected.check_in_date ?? selected.reservation_date ?? "—"}</p>{selected.check_out_date && <p><strong>Check-out:</strong> {selected.check_out_date}</p>}{selected.start_time && <p><strong>Time:</strong> {selected.start_time}{selected.end_time ? `–${selected.end_time}` : ""}</p>}<p><strong>Status:</strong> {selected.status}</p><h3>Status history</h3>{history.length ? <ul>{history.map(entry => <li key={entry.history_id}>{entry.status} at {entry.changed_at}: {entry.remarks ?? ""}</li>)}</ul> : <p>No history.</p>}<button type="button" className="staff-secondary-button" onClick={() => setSelected(null)}>Close Details</button></section>}
        {selectedCombined && <section className="staff-manage-panel"><h2>Combined Stay #{selectedCombined.combined_booking_id}</h2><p><strong>Guest:</strong> {selectedCombined.user ? `${selectedCombined.user.first_name} ${selectedCombined.user.last_name}`.trim() || selectedCombined.user.email : "—"}</p><p><strong>Status:</strong> {selectedCombined.status}</p>{selectedCombined.reservation?.[0] && <><h3>Status history · Reservation #{selectedCombined.reservation[0].reservation_id}</h3>{history.length ? <ul>{history.map(entry => <li key={entry.history_id}>{entry.status} at {entry.changed_at}: {entry.remarks ?? ""}</li>)}</ul> : <p>No history.</p>}</>}<button type="button" className="staff-secondary-button" onClick={() => setSelectedCombined(null)}>Close Details</button></section>}
    </>;
    return <>
        <section className="reservations-page">
            <ReservationsHeader eyebrow={isAdmin(user) ? "ADMIN WORKSPACE" : "STAFF WORKSPACE"} description="View booking details and manage hotel, dining, and combined reservations." actions={<><button type="button" className="combined-stay-button" onClick={() => setShowCombinedWizard(true)}>+ Plan a Combined Stay</button>{role(user) === "Staff" && <StaffReservationsViewToggle view={manageView ? "table" : "cards"} onViewChange={view => { setManageView(view === "table"); setSelected(null); setSelectedCombined(null); }} />}</>} />
            {message && <SuccessMessage>{message}</SuccessMessage>}{error && <div className="alert error">{error}</div>}
            {showCombinedWizard && <CombinedStayWizard user={user} onCreated={() => { void refreshStaffReservationLists(load, loadCombined); setMessage("Combined booking created"); setShowCombinedWizard(false); }} />}
            <div className="reservation-stats">
                <div className="stat-card"><span>Hotel Bookings</span><strong>{hotelCount}</strong></div>
                <div className="stat-card"><span>Dining Reservations</span><strong>{diningCount}</strong></div>
                <div className="stat-card"><span>Combined Stays</span><strong>{combinedBookingCountDisplay(combinedItems, combinedLoading, combinedError)}</strong></div>
                <div className="stat-card"><span>Upcoming</span><strong className="upcoming-number">{upcomingCount}</strong></div>
            </div>
            <div className="reservation-toolbar">
                <ReservationsTabs active={category} onChange={changeCategory} counts={{ Hotel: hotelCount, Dining: diningCount, Combined: combinedBookingCountDisplay(combinedItems, combinedLoading, combinedError) }} />
                <select aria-label="Filter by reservation status" value={statusFilter} onChange={event => setStatusFilter(event.target.value)}>
                    <option value="">All Statuses</option>{["Pending", "Confirmed", "Rejected", "Cancelled", "Completed"].map(value => <option key={value}>{value}</option>)}
                </select>
            </div>
            {manageView ? listContent : <div className="reservation-list">
                {category === "Combined" ? combinedLoading ? <div className="reservations-empty-state"><LoadingIndicator label="Loading combined stays…" /></div> : displayedCombined.length ? displayedCombined.map(item => {
                    const hotelReservation = item.reservation?.find(reservation => reservation.room_id != null);
                    const diningReservation = item.reservation?.find(reservation => reservation.table_id != null);
                    const room = rooms.find(candidate => candidate.room_id === hotelReservation?.room_id) ?? hotelReservation?.room;
                    const table = tables.find(candidate => candidate.table_id === diningReservation?.table_id) ?? diningReservation?.restaurant_table;
                    const guestName = item.user ? `${item.user.first_name} ${item.user.last_name}`.trim() || item.user.email : "—";
                    const propertyName = [room?.hotel?.name, table?.restaurant?.name].filter(Boolean).join(" + ") || "Combined Stay";
                    return <article className="reservation-card" key={item.combined_booking_id}>
                        <div className="reservation-image-placeholder">Stay + Dining</div>
                        <div className="reservation-details">
                            <div className="reservation-card-heading"><div><h2>{propertyName}</h2><p>Guest: {guestName}</p><p>{room ? `Room ${room.room_number}` : ""}{table ? ` · Table ${table.table_number}` : ""}</p></div><div className="reservation-card-pills"><span className={`reservation-status ${item.status.toLowerCase()}`}>{item.status}</span><PaymentPill status={item.payment_status} /></div></div>
                            <div className="reservation-meta"><div><span>CHECK-IN</span><strong>{hotelReservation?.check_in_date?.slice(0, 10) ?? "—"}</strong></div><div><span>DINING</span><strong>{diningReservation?.reservation_date?.slice(0, 10) ?? "—"}</strong></div><div><span>RESERVATIONS</span><strong>{item.reservation?.length ?? 0}</strong></div></div>
                            <div className="reservation-card-footer"><span />{role(user) === "Staff" ? <CombinedStaffReservationActions item={item} onStatusChange={next => void combinedStatus(item, next)} onCancel={() => void combinedStatus(item, "Cancelled")} /> : manager && canCancelCombinedBooking(item.status) && <button type="button" className="cancel-reservation-button" onClick={() => combinedStatus(item, "Cancelled")}>Cancel</button>}</div>
                        </div>
                    </article>;
                }) : <div className="reservations-empty-state"><h2>No combined stays found</h2><p>Try another status filter.</p></div> : itemsLoading ? <div className="reservations-empty-state"><LoadingIndicator label="Loading reservations…" /></div> : displayed.length ? displayed.map(item => {
                    const room = rooms.find(candidate => candidate.room_id === item.room_id) ?? item.room;
                    const table = tables.find(candidate => candidate.table_id === item.table_id) ?? item.restaurant_table;
                    const hotel = room?.hotel;
                    const restaurant = table?.restaurant;
                    const isHotel = item.reservation_type === "HOTEL";
                    const start = isHotel ? item.check_in_date : item.reservation_date;
                    const end = isHotel ? item.check_out_date : item.end_time;
                    const nights = isHotel && item.check_in_date && item.check_out_date ? Math.ceil((Date.parse(item.check_out_date) - Date.parse(item.check_in_date)) / 86400000) : null;
                    const nightlyRate = isHotel && room?.price_per_night != null ? `₱${Number(room.price_per_night).toLocaleString("en-PH")} / night` : null;
                    const guestName = item.user ? `${item.user.first_name} ${item.user.last_name}`.trim() || item.user.email : "—";
                    return <article className="reservation-card" key={item.reservation_id}>
                        <div className="reservation-image-placeholder">{isHotel ? "Stay" : "Dining"}</div>
                        <div className="reservation-details">
                            <div className="reservation-card-heading">
                                <div><h2>{hotel?.name ?? restaurant?.name ?? (isHotel ? `Room ${room?.room_number ?? "—"}` : `Table ${table?.table_number ?? "—"}`)}</h2><p>Guest: {guestName}</p><p>{isHotel ? `${room?.room_type ?? ""}${room ? ` · Room ${room.room_number}` : ""}` : table ? `Table ${table.table_number}` : ""}{(hotel?.address ?? restaurant?.address) ? ` · ${hotel?.address ?? restaurant?.address}` : ""}</p></div>
                                <div className="reservation-card-pills"><span className={`reservation-status ${item.status.toLowerCase()}`}>{item.status}</span><PaymentPill status={item.payment_status} /></div>
                            </div>
                            <div className="reservation-meta">
                                <div><span>{isHotel ? "CHECK-IN" : "DATE"}</span><strong>{start?.slice(0, 10) ?? "—"}</strong></div>
                                <div><span>{isHotel ? "CHECK-OUT" : "TIME"}</span><strong>{isHotel ? end?.slice(0, 10) ?? "—" : item.start_time && item.end_time ? `${item.start_time}–${item.end_time}` : "—"}</strong></div>
                                <div><span>{isHotel ? "DURATION" : "TABLE"}</span><strong>{isHotel ? nights === null ? "—" : getNightCountLabel(nights) : table?.table_number ?? "—"}</strong></div>
                            </div>
                            <div className="reservation-card-footer">
                                {nightlyRate ? <strong className="reservation-price">{nightlyRate}</strong> : <span />}
                                <div>
                                    {role(user) === "Staff" ? <StaffReservationActions item={item} onStatusChange={next => void status(item, next)} onCancel={() => void status(item, "Cancelled")} /> : manager && !["Cancelled", "Completed"].includes(item.status) && <button type="button" className="cancel-reservation-button" onClick={() => status(item, "Cancelled")}>Cancel</button>}
                                </div>
                            </div>
                        </div>
                    </article>;
                }) : <div className="reservations-empty-state"><h2>No reservations found</h2><p>Try another category or status.</p></div>}
            </div>}
        </section>
        <ReservationCreateForm user={user} type={type} setType={setType} form={form} setForm={setForm} rooms={rooms} tables={tables} bookingBounds={bookingBounds} submit={submit} />
    </>;
}

