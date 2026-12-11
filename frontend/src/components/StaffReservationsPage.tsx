import { useEffect, useState, type FormEvent } from "react";
import { apiGet, apiPatch, apiPost } from "../api";
import { useAuth } from "../auth";
import { isManager, role } from "../appAccess";
import { countUpcomingBookings, getBookingDateTimeBounds, getNightCountLabel, getTodayInManila, validateDiningBooking, validateHotelBookingDates, validateHotelCheckTimes } from "../reservationStats";
import { combinedBookingCountDisplay, loadCombinedBookingCountWithState } from "../adminBookings";
import { bookingsForPeriod, pageOf, type BookingPeriod } from "../reservationLists";
import { type CombinedBooking, type Reservation, type ReservationHistory, type RestaurantTable, type Room } from "../types";
import { CombinedStayWizardModal } from "./CombinedStayWizard";
import { ReservationCreateForm } from "./ReservationCreateForm";
import { refreshStaffReservationLists } from "../staffBookingRefresh";
import { CombinedStaffReservationActions, StaffReservationActions } from "./StaffReservationActions";
import { PaymentPill } from "./PaymentPill";
import { LoadingIndicator } from "./LoadingIndicator";
import { useConfirmation } from "./ConfirmationDialog";
import { ReservationsHeader, ReservationsTabs, type ReservationCategory } from "./ReservationsChrome";
import { BookingDateBlock, BookingDetails, formatBookingDate, StayDateTime } from "./BookingDateBlock";
import { formatClockRange, STANDARD_CHECK_IN_TIME, STANDARD_CHECK_OUT_TIME, withCheckTime } from "../bookingTime";
import { StatTile, StatTiles } from "./StatTile";
import { CalendarIcon, CombinedIcon, DiningIcon, HotelIcon } from "./NavIcons";
import { Pager } from "./Pager";
import { PeriodSwitch, periodForStatus } from "./PeriodSwitch";
import { bookingAmountItems, SeniorPwdBadge } from "./BookingAmounts";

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

const guestName = (item: Reservation | CombinedBooking) => item.user ? `${item.user.first_name} ${item.user.last_name}`.trim() || item.user.email : "—";
const timeRange = (item: Reservation) => item.start_time && item.end_time ? `${item.start_time.slice(0, 5)}–${item.end_time.slice(0, 5)}` : "—";

export function Reservations({ initialView = "cards" }: { initialView?: "cards" | "table" } = {}) {
    const { user } = useAuth();
    const manager = isManager(user);
    const isStaff = role(user) === "Staff";
    // H123: Admins do not plan combined stays; the button and its wizard are for Staff (and Customers on their own pages).
    const canPlanCombinedStay = role(user) !== "Admin";
    const [items, setItems] = useState<Reservation[]>([]);
    const [combinedItems, setCombinedItems] = useState<CombinedBooking[]>([]);
    const [itemsLoading, setItemsLoading] = useState(true);
    const [combinedLoading, setCombinedLoading] = useState(true);
    const [combinedError, setCombinedError] = useState("");
    const [rooms, setRooms] = useState<Room[]>([]);
    const [tables, setTables] = useState<RestaurantTable[]>([]);
    const [selected, setSelected] = useState<Reservation | null>(null);
    const [selectedCombined, setSelectedCombined] = useState<CombinedBooking | null>(null);
    const [history, setHistory] = useState<ReservationHistory[]>([]);
    const [type, setType] = useState("HOTEL");
    const [statusFilter, setStatusFilter] = useState("");
    const [category, setCategory] = useState<ReservationCategory>("Hotel");
    const [period, setPeriod] = useState<BookingPeriod>("active");
    const [page, setPage] = useState(1);
    const [search, setSearch] = useState("");
    const [error, setError] = useState("");
    const confirmation = useConfirmation();
    const [showCombinedWizard, setShowCombinedWizard] = useState(false);
    const [manageView, setManageView] = useState(initialView === "table");
    const [form, setForm] = useState<Record<string, string>>({});
    const load = () => { setItemsLoading(true); return apiGet<Reservation[]>(`/reservations${statusFilter ? `?status=${statusFilter}` : ""}`).then(setItems).catch(e => { setError(e.message); }).finally(() => setItemsLoading(false)); };
    const loadCombined = () => {
        setCombinedError("");
        return loadCombinedBookingCountWithState(() => apiGet<CombinedBooking[]>("/combined-bookings"), setCombinedLoading)
            .then(({ bookings }) => { setCombinedItems(bookings); setCombinedError(""); })
            .catch(e => { setCombinedItems([]); setCombinedError(e instanceof Error ? e.message : "Unable to load combined bookings"); setError(e instanceof Error ? e.message : "Unable to load combined bookings"); });
    };
    useEffect(() => { load(); loadCombined(); apiGet<Room[]>("/rooms").then(setRooms).catch(() => undefined); apiGet<RestaurantTable[]>("/tables").then(setTables).catch(() => undefined); }, [statusFilter]);
    // Back to the first page whenever what is listed changes.
    useEffect(() => { setPage(1); }, [category, period, statusFilter, search, manageView]);
    const bookingBounds = getBookingDateTimeBounds();
    const submit = async (event: FormEvent) => {
        event.preventDefault(); setError("");
        const validationError = type === "HOTEL"
            ? validateHotelBookingDates(form.check_in_date ?? "", form.check_out_date ?? "") || validateHotelCheckTimes(form.check_in_date ?? "", form.check_in_time ?? STANDARD_CHECK_IN_TIME, form.check_out_time ?? STANDARD_CHECK_OUT_TIME)
            : validateDiningBooking(form.reservation_date ?? "", form.start_time ?? "", form.end_time ?? "");
        if (validationError) { setError(validationError); return; }
        // The checkbox keeps "true" or "" in the text form; the API takes a boolean, on hotel bookings only.
        // H119: the room times (prefilled 14:00 / 12:00) go with a hotel booking only.
        const { senior_pwd_discount: seniorPwd, check_in_time: checkInTime, check_out_time: checkOutTime, ...fields } = form;
        const roomTimes = type === "HOTEL" ? { check_in_time: checkInTime || STANDARD_CHECK_IN_TIME, check_out_time: checkOutTime || STANDARD_CHECK_OUT_TIME } : {};
        try { await apiPost("/reservations", { ...fields, reservation_type: type, room_id: type === "HOTEL" ? Number(form.room_id) : null, table_id: type === "RESTAURANT" ? Number(form.table_id) : null, ...roomTimes, ...(type === "HOTEL" && seniorPwd === "true" ? { senior_pwd_discount: true } : {}) }); setForm({}); confirmation.show({ title: "Booking created", body: "Reservation created" }); load(); } catch (e) { setError(e instanceof Error ? e.message : "Reservation failed"); }
    };
    const show = async (item: Reservation) => { setSelected(item); setSelectedCombined(null); try { setHistory(await apiGet<ReservationHistory[]>(`/reservations/${item.reservation_id}/history`)); } catch (e) { setError(e instanceof Error ? e.message : "History failed"); } };
    const showCombined = async (item: CombinedBooking) => { setSelected(null); setSelectedCombined(item); const child = item.reservation?.[0]; if (child) { try { setHistory(await apiGet<ReservationHistory[]>(`/reservations/${child.reservation_id}/history`)); } catch (e) { setError(e instanceof Error ? e.message : "History failed"); } } else setHistory([]); };
    const status = async (item: Reservation, next: string) => { try { await apiPatch(`/reservations/${item.reservation_id}/status`, { status: next }); confirmation.show({ title: "Reservation updated", body: "Status updated" }); load(); } catch (e) { setError(e instanceof Error ? e.message : "Status update failed"); } };
    const combinedStatus = async (item: CombinedBooking, next: string) => { try { await apiPatch(`/combined-bookings/${item.combined_booking_id}/status`, { status: next }); confirmation.show({ title: "Reservation updated", body: "Status updated" }); loadCombined(); } catch (e) { setError(e instanceof Error ? e.message : "Status update failed"); } };
    const changeCategory = (next: ReservationCategory) => { setCategory(next); setSelected(null); setSelectedCombined(null); if (next === "Combined") void loadCombined(); };
    const roomFor = (item?: Reservation) => item ? rooms.find(candidate => candidate.room_id === item.room_id) ?? item.room : undefined;
    const tableFor = (item?: Reservation) => item ? tables.find(candidate => candidate.table_id === item.table_id) ?? item.restaurant_table : undefined;
    const combinedParts = (item: CombinedBooking) => {
        const hotelReservation = item.reservation?.find(reservation => reservation.room_id != null);
        const diningReservation = item.reservation?.find(reservation => reservation.table_id != null);
        return { hotelReservation, diningReservation, room: roomFor(hotelReservation), table: tableFor(diningReservation) };
    };
    const canManageCombined = (item: CombinedBooking) => !isStaff || Boolean(item.can_manage);

    const hotelCount = items.filter(item => item.reservation_type === "HOTEL").length;
    const diningCount = items.filter(item => item.reservation_type === "RESTAURANT").length;
    const upcomingCount = countUpcomingBookings(items, combinedItems, getTodayInManila());
    const matches = (text: string) => text.toLowerCase().includes(search.trim().toLowerCase());
    const reservationRows = bookingsForPeriod(items.filter(item => item.reservation_type === (category === "Dining" ? "RESTAURANT" : "HOTEL")), period)
        .filter(item => !manageView || matches(`${item.reservation_id} ${guestName(item)} ${roomFor(item)?.hotel?.name ?? tableFor(item)?.restaurant?.name ?? ""} ${roomFor(item)?.room_number ?? tableFor(item)?.table_number ?? ""}`));
    const combinedRows = bookingsForPeriod(combinedItems.filter(item => !statusFilter || item.status === statusFilter), period)
        .filter(item => { const { room, table } = combinedParts(item); return !manageView || matches(`${item.combined_booking_id} ${guestName(item)} ${room?.hotel?.name ?? ""} ${table?.restaurant?.name ?? ""} ${room?.room_number ?? ""} ${table?.table_number ?? ""}`); });
    const isCombined = category === "Combined";
    const listed = isCombined ? combinedRows : reservationRows;
    const paged = pageOf<Reservation | CombinedBooking>(listed, page);
    const pageReservations = isCombined ? [] : paged.rows as Reservation[];
    const pageCombined = isCombined ? paged.rows as CombinedBooking[] : [];
    const listLoading = isCombined ? combinedLoading : itemsLoading;
    const emptyTitle = period === "active" ? "No active bookings" : "No past bookings";

    const reservationStatusControl = (item: Reservation) => <StaffReservationActions item={item} onStatusChange={next => void status(item, next)} />;
    const combinedStatusControl = (item: CombinedBooking) => <CombinedStaffReservationActions item={item} canManage={canManageCombined(item)} onStatusChange={next => void combinedStatus(item, next)} />;

    const listContent = <>
        <div className="staff-manage-toolbar">
            <input type="search" placeholder="Search by reservation ID, guest, or property..." aria-label="Search reservations" value={search} onChange={event => setSearch(event.target.value)} />
            <span>{listed.length} reservations</span>
        </div>
        <div className="staff-table-wrap data-table-wrap">
            <table className="staff-reservations-table data-table">
                <thead><tr><th>Reservation</th><th>Guest</th><th>Property / Booking</th><th>Date</th><th>Status</th><th>Payment</th><th>Actions</th></tr></thead>
                <tbody>{isCombined ? pageCombined.map(item => {
                    const { hotelReservation, diningReservation, room, table } = combinedParts(item);
                    return <tr key={item.combined_booking_id}><td><strong>#{item.combined_booking_id}</strong><small>{item.reservation?.length ?? 0} reservations</small></td><td>{guestName(item)}</td><td><strong>{room?.hotel?.name ?? (room ? `Hotel #${room.hotel_id}` : "—")}{table?.restaurant?.name ? ` + ${table.restaurant.name}` : ""}</strong><small>{room ? `Room ${room.room_number}` : "—"}{table ? `${room ? ", " : ""}Table ${table.table_number}` : ""}</small></td><td>{hotelReservation?.check_in_date ? withCheckTime(formatBookingDate(hotelReservation.check_in_date), hotelReservation.check_in_time) : formatBookingDate(diningReservation?.reservation_date)}{hotelReservation?.check_out_date && <small>Until {withCheckTime(formatBookingDate(hotelReservation.check_out_date), hotelReservation.check_out_time)}</small>}</td><td>{combinedStatusControl(item)}</td><td><PaymentPill status={item.payment_status} /></td><td><div className="staff-table-actions"><button type="button" onClick={() => showCombined(item)}>View</button></div></td></tr>;
                }) : pageReservations.map(item => {
                    const room = roomFor(item);
                    const table = tableFor(item);
                    const isHotel = item.reservation_type === "HOTEL";
                    return <tr key={item.reservation_id}>
                        <td><strong>#{item.reservation_id}</strong><small>{isHotel ? "Hotel" : "Dining"}</small></td>
                        <td>{guestName(item)}</td>
                        <td><strong>{room?.hotel?.name ?? table?.restaurant?.name ?? "—"}</strong><small>{room ? `${room.room_type} · Room ${room.room_number}` : table ? `Table ${table.table_number}` : "—"}{room?.price_per_night != null ? ` · ₱${Number(room.price_per_night).toLocaleString("en-PH")}/night` : ""}</small></td>
                        <td>{isHotel ? withCheckTime(formatBookingDate(item.check_in_date), item.check_in_time) : formatBookingDate(item.reservation_date)}{isHotel && item.check_out_date && <small>Until {withCheckTime(formatBookingDate(item.check_out_date), item.check_out_time)}</small>}{!isHotel && item.start_time && item.end_time && <small>{timeRange(item)}</small>}</td>
                        <td>{reservationStatusControl(item)}</td><td><PaymentPill status={item.payment_status} /></td>
                        <td><div className="staff-table-actions"><button type="button" onClick={() => show(item)}>View</button></div></td>
                    </tr>;
                })}{listLoading ? <tr><td colSpan={7} className="staff-empty-state"><LoadingIndicator label="Loading reservations…" /></td></tr> : listed.length === 0 && <tr><td colSpan={7} className="staff-empty-state">No reservations match your search.</td></tr>}</tbody>
            </table>
        </div>
        {selected && <section className="staff-manage-panel"><h2>Reservation #{selected.reservation_id}</h2><p><strong>Type:</strong> {selected.reservation_type === "HOTEL" ? "Hotel" : "Dining"}</p><p><strong>Guest:</strong> {guestName(selected)}</p><p><strong>Property:</strong> {roomFor(selected)?.hotel?.name ?? tableFor(selected)?.restaurant?.name ?? "—"}</p><p><strong>Room / Booking:</strong> {selected.room ? `${selected.room.room_type} · Room ${selected.room.room_number}` : selected.restaurant_table ? `Table ${selected.restaurant_table.table_number}` : "—"}</p><p><strong>Date:</strong> {selected.check_in_date ? withCheckTime(formatBookingDate(selected.check_in_date), selected.check_in_time) : formatBookingDate(selected.reservation_date)}</p>{selected.check_out_date && <p><strong>Check-out:</strong> {withCheckTime(formatBookingDate(selected.check_out_date), selected.check_out_time)}</p>}{selected.start_time && <p><strong>Time:</strong> {timeRange(selected)}</p>}<p><strong>Status:</strong> {selected.status}</p>{bookingAmountItems([selected]).map(([label, value]) => <p key={label}><strong>{label}:</strong> {value}</p>)}<SeniorPwdBadge rows={[selected]} audience="staff" /><h3>Status history</h3>{history.length ? <ul>{history.map(entry => <li key={entry.history_id}>{entry.status} at {entry.changed_at}: {entry.remarks ?? ""}</li>)}</ul> : <p>No history.</p>}<button type="button" className="staff-secondary-button" onClick={() => setSelected(null)}>Close details</button></section>}
        {selectedCombined && <section className="staff-manage-panel"><h2>Combined stay #{selectedCombined.combined_booking_id}</h2><p><strong>Guest:</strong> {guestName(selectedCombined)}</p><p><strong>Status:</strong> {selectedCombined.status}</p>{bookingAmountItems(selectedCombined.reservation ?? []).map(([label, value]) => <p key={label}><strong>{label}:</strong> {value}</p>)}<SeniorPwdBadge rows={selectedCombined.reservation ?? []} audience="staff" />{selectedCombined.reservation?.[0] && <><h3>Status history · Reservation #{selectedCombined.reservation[0].reservation_id}</h3>{history.length ? <ul>{history.map(entry => <li key={entry.history_id}>{entry.status} at {entry.changed_at}: {entry.remarks ?? ""}</li>)}</ul> : <p>No history.</p>}</>}<button type="button" className="staff-secondary-button" onClick={() => setSelectedCombined(null)}>Close details</button></section>}
    </>;

    const cardContent = <div className="reservation-list">
        {listLoading ? <div className="reservations-empty-state"><LoadingIndicator label={isCombined ? "Loading combined stays…" : "Loading reservations…"} /></div>
            : listed.length === 0 ? <div className="reservations-empty-state"><h2>{emptyTitle}</h2><p>Try another category, status or the {period === "active" ? "History" : "Active"} list.</p></div>
            : isCombined ? pageCombined.map(item => {
                const { hotelReservation, diningReservation, room, table } = combinedParts(item);
                const propertyName = [room?.hotel?.name, table?.restaurant?.name].filter(Boolean).join(" + ") || "Combined stay";
                return <article className="reservation-card" key={item.combined_booking_id}>
                    <BookingDateBlock date={hotelReservation?.check_in_date ?? diningReservation?.reservation_date} />
                    <div className="reservation-details">
                        <div className="reservation-card-heading"><div><h2>{propertyName}</h2><p>Guest: {guestName(item)}</p><p>{room ? `Room ${room.room_number}` : ""}{table ? `${room ? ", " : ""}Table ${table.table_number}` : ""}</p></div><div className="reservation-card-pills"><PaymentPill status={item.payment_status} /><SeniorPwdBadge rows={item.reservation ?? []} audience="staff" /></div></div>
                        <BookingDetails items={[["Check-in", <StayDateTime date={hotelReservation?.check_in_date} time={hotelReservation?.check_in_time} />], ["Dining date", formatBookingDate(diningReservation?.reservation_date)], ["Reservations", item.reservation?.length ?? 0], ...bookingAmountItems(item.reservation ?? [])]} />
                        <div className="reservation-card-footer"><small>Combined booking #{item.combined_booking_id}</small>{manager && combinedStatusControl(item)}</div>
                    </div>
                </article>;
            }) : pageReservations.map(item => {
                const room = roomFor(item);
                const table = tableFor(item);
                const isHotel = item.reservation_type === "HOTEL";
                const start = isHotel ? item.check_in_date : item.reservation_date;
                const nights = isHotel && item.check_in_date && item.check_out_date ? Math.ceil((Date.parse(item.check_out_date) - Date.parse(item.check_in_date)) / 86400000) : null;
                const nightlyRate = isHotel && room?.price_per_night != null ? `₱${Number(room.price_per_night).toLocaleString("en-PH")} / night` : null;
                const address = room?.hotel?.address ?? table?.restaurant?.address;
                return <article className="reservation-card" key={item.reservation_id}>
                    <BookingDateBlock date={start} />
                    <div className="reservation-details">
                        <div className="reservation-card-heading">
                            <div><h2>{room?.hotel?.name ?? table?.restaurant?.name ?? (isHotel ? `Room ${room?.room_number ?? "—"}` : `Table ${table?.table_number ?? "—"}`)}</h2><p>Guest: {guestName(item)}</p><p>{isHotel ? `${room?.room_type ?? ""}${room ? `, room ${room.room_number}` : ""}` : table ? `Table ${table.table_number}` : ""}</p>{address && <p>{address}</p>}</div>
                            <div className="reservation-card-pills"><PaymentPill status={item.payment_status} /><SeniorPwdBadge rows={[item]} audience="staff" /></div>
                        </div>
                        <BookingDetails items={[
                            [isHotel ? "Check-in" : "Date", isHotel ? <StayDateTime date={start} time={item.check_in_time} /> : formatBookingDate(start)],
                            [isHotel ? "Check-out" : "Time", isHotel ? <StayDateTime date={item.check_out_date} time={item.check_out_time} /> : formatClockRange(item.start_time, item.end_time) ?? "—"],
                            [isHotel ? "Duration" : "Table", isHotel ? nights === null ? "—" : getNightCountLabel(nights) : table?.table_number ?? "—"],
                            ...bookingAmountItems([item]),
                        ]} />
                        <div className="reservation-card-footer">
                            {nightlyRate ? <strong className="reservation-price">{nightlyRate}</strong> : <span />}
                            {manager && reservationStatusControl(item)}
                        </div>
                    </div>
                </article>;
            })}
    </div>;

    return <>
        <section className="reservations-page">
            <ReservationsHeader description="View booking details and manage hotel, dining, and combined reservations." actions={<>{canPlanCombinedStay && <button type="button" className="combined-stay-button" onClick={() => setShowCombinedWizard(true)}>Plan a combined stay</button>}{isStaff && <StaffReservationsViewToggle view={manageView ? "table" : "cards"} onViewChange={view => { setManageView(view === "table"); setSelected(null); setSelectedCombined(null); }} />}</>} />
            {confirmation.dialog}{error && <div className="alert error">{error}</div>}
            {canPlanCombinedStay && showCombinedWizard && <CombinedStayWizardModal user={user} onClose={() => setShowCombinedWizard(false)} onCreated={() => { setShowCombinedWizard(false); void refreshStaffReservationLists(load, loadCombined); confirmation.show({ title: "Booking created", body: "Combined booking created" }); }} />}
            <StatTiles label="Reservation summary">
                <StatTile icon={<HotelIcon />} label="Hotel bookings" value={hotelCount} />
                <StatTile icon={<DiningIcon />} label="Dining reservations" value={diningCount} />
                <StatTile icon={<CombinedIcon />} label="Combined stays" value={combinedBookingCountDisplay(combinedItems, combinedLoading, combinedError)} />
                <StatTile icon={<CalendarIcon />} label="Upcoming" value={upcomingCount} tone="success" />
            </StatTiles>
            <div className="reservation-toolbar">
                <ReservationsTabs active={category} onChange={changeCategory} counts={{ Hotel: hotelCount, Dining: diningCount, Combined: combinedBookingCountDisplay(combinedItems, combinedLoading, combinedError) }} />
                <div className="reservation-toolbar-filters">
                    <PeriodSwitch value={period} onChange={setPeriod} />
                    <select aria-label="Filter by reservation status" value={statusFilter} onChange={event => { setStatusFilter(event.target.value); setPeriod(current => periodForStatus(event.target.value) ?? current); }}>
                        <option value="">All statuses</option>{["Pending", "Confirmed", "Rejected", "Cancelled", "Completed"].map(value => <option key={value}>{value}</option>)}
                    </select>
                </div>
            </div>
            {manageView ? listContent : cardContent}
            <Pager page={paged.page} pageCount={paged.pageCount} onChange={setPage} label="Reservation pages" />
        </section>
        <ReservationCreateForm user={user} type={type} setType={setType} form={form} setForm={setForm} rooms={rooms} tables={tables} bookingBounds={bookingBounds} submit={submit} />
    </>;
}
