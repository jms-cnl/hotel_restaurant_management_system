import { useEffect, useMemo, useState, type ReactNode } from "react";
import { Link, useLocation } from "react-router-dom";
import { apiDelete, apiGet } from "../api";
import { canCancelCombinedBooking, canCancelReservation, collectionState, combinedVenueLabel, countWhenAvailable, customerReservationsForCategory } from "../customerData";
import { countCustomerBookingStats, countUpcomingBookings, getTodayInManila } from "../reservationStats";
import { formatReservationTime, withCheckTime } from "../bookingTime";
import { activateCombinedBookingTag, getCombinedBookingTargetId, getRequestedCombinedBookingId } from "../customerReservationNavigation";
import { PaymentPill } from "./PaymentPill";
import type { CombinedBooking, Reservation, RestaurantTable, Room } from "../types";
import { LoadingIndicator } from "./LoadingIndicator";
import { useConfirmation } from "./ConfirmationDialog";
import { BookingDateBlock, BookingDetails, formatBookingDate } from "./BookingDateBlock";
import { requestConfirm } from "./ConfirmDialog";
import { bookingsForPeriod, isActiveStatus, pageOf, type BookingPeriod } from "../reservationLists";
import { PeriodSwitch, periodForStatus } from "./PeriodSwitch";
import { Pager } from "./Pager";
import { scrollBehavior } from "../accessibility";
import { bookingAmountItems, SeniorPwdBadge } from "./BookingAmounts";

const statusClass = (status: string) => status.toLowerCase().replaceAll(" ", "-");
export function CombinedDiningTime({ startTime, endTime }: { startTime?: string | null; endTime?: string | null }) {
    const formattedEndTime = endTime ? formatReservationTime(endTime) : "";
    return <>{formatReservationTime(startTime)}{formattedEndTime && formattedEndTime !== "—" ? `–${formattedEndTime}` : ""}</>;
}

export function CustomerDiningTime({ startTime, endTime }: { startTime?: string | null; endTime?: string | null }) {
    return <strong>{formatReservationTime(startTime)}{endTime ? `–${formatReservationTime(endTime)}` : ""}</strong>;
}

export function CombinedBookingTag({ bookingId, onActivate }: { bookingId: number; onActivate: () => void }) {
    return <button type="button" className="combined-booking-tag" onClick={onActivate}>Part of combined #{bookingId}</button>;
}

export function CustomerReservations() {
    const location = useLocation();
    const requestedCombinedId = getRequestedCombinedBookingId(location.state);
    const [items, setItems] = useState<Reservation[]>([]);
    const [combinedItems, setCombinedItems] = useState<CombinedBooking[]>([]);
    const [rooms, setRooms] = useState<Room[]>([]);
    const [tables, setTables] = useState<RestaurantTable[]>([]);
    const [category, setCategory] = useState(requestedCombinedId === null ? "HOTEL" : "COMBINED");
    const [status, setStatus] = useState("all");
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState("");
    const [reservationsLoadError, setReservationsLoadError] = useState("");
    const [combinedError, setCombinedError] = useState("");
    const [venueErrors, setVenueErrors] = useState({ rooms: "", tables: "" });
    const confirmation = useConfirmation();
    const [cancelling, setCancelling] = useState("");
    const [highlightedCombinedId, setHighlightedCombinedId] = useState<number | null>(requestedCombinedId);
    const [period, setPeriod] = useState<BookingPeriod>("active");
    const [page, setPage] = useState(1);

    const load = async () => {
        setLoading(true);
        setError("");
        setReservationsLoadError("");
        const [reservationResult, combinedResult, roomsResult, tablesResult] = await Promise.allSettled([
            apiGet<Reservation[]>("/reservations"),
            apiGet<CombinedBooking[]>("/combined-bookings"),
            apiGet<Room[]>("/rooms"),
            apiGet<RestaurantTable[]>("/tables"),
        ]);
        const failures: string[] = [];
        if (reservationResult.status === "fulfilled") setItems(reservationResult.value);
        else {
            setItems([]);
            failures.push(reservationResult.reason instanceof Error ? reservationResult.reason.message : "Unable to load reservations");
        }
        const nextCombinedError = combinedResult.status === "rejected"
            ? combinedResult.reason instanceof Error ? combinedResult.reason.message : "Unable to load combined bookings"
            : "";
        setCombinedError(nextCombinedError);
        if (combinedResult.status === "fulfilled") setCombinedItems(combinedResult.value);
        else setCombinedItems([]);
        const nextVenueErrors = {
            rooms: roomsResult.status === "rejected" ? "Unable to load hotel details for combined bookings" : "",
            tables: tablesResult.status === "rejected" ? "Unable to load restaurant details for combined bookings" : "",
        };
        setVenueErrors(nextVenueErrors);
        if (roomsResult.status === "fulfilled") setRooms(roomsResult.value);
        else setRooms([]);
        if (tablesResult.status === "fulfilled") setTables(tablesResult.value);
        else setTables([]);
        const nextReservationsError = failures.join(" ");
        setReservationsLoadError(nextReservationsError);
        setError(nextReservationsError);
        setLoading(false);
        return { reservationsLoaded: reservationResult.status === "fulfilled", combinedLoaded: combinedResult.status === "fulfilled" };
    };
    useEffect(() => { void load(); }, []);

    const categoryReservations = useMemo(() => customerReservationsForCategory(items, category, status), [items, category, status]);
    const statusCombined = useMemo(() => combinedItems.filter((item) => status === "all" || item.status === status), [combinedItems, status]);
    // Active = Pending and Confirmed (soonest first); History = Cancelled, Rejected and Completed (latest first); 10 a page.
    const periodReservations = useMemo(() => bookingsForPeriod(categoryReservations, period), [categoryReservations, period]);
    const periodCombined = useMemo(() => bookingsForPeriod(statusCombined, period), [statusCombined, period]);
    const paged = pageOf<Reservation | CombinedBooking>(category === "COMBINED" ? periodCombined : periodReservations, page);
    const visibleReservations = category === "COMBINED" ? [] : paged.rows as Reservation[];
    const visibleCombined = category === "COMBINED" ? paged.rows as CombinedBooking[] : [];
    const otherPeriodHasItems = (category === "COMBINED" ? statusCombined : categoryReservations).some((item) => isActiveStatus(item.status) !== (period === "active"));
    useEffect(() => { setPage(1); }, [category, status, period]);
    useEffect(() => {
        // A combined booking opened from a link or a "Part of combined" tag: show its list and page.
        if (category !== "COMBINED" || highlightedCombinedId === null) return;
        const booking = combinedItems.find((item) => item.combined_booking_id === highlightedCombinedId);
        if (!booking) return;
        const bookingPeriod: BookingPeriod = isActiveStatus(booking.status) ? "active" : "history";
        if (bookingPeriod !== period) { setPeriod(bookingPeriod); return; }
        const index = periodCombined.findIndex((item) => item.combined_booking_id === highlightedCombinedId);
        if (index >= 0) setPage(Math.floor(index / 10) + 1);
    }, [category, highlightedCombinedId, combinedItems, period, periodCombined]);
    useEffect(() => {
        if (category !== "COMBINED" || highlightedCombinedId === null) return;
        const target = document.getElementById(getCombinedBookingTargetId(highlightedCombinedId));
        if (!target) return;
        target.scrollIntoView?.({ behavior: scrollBehavior(), block: "center" });
        const timeout = window.setTimeout(() => setHighlightedCombinedId(null), 2400);
        return () => window.clearTimeout(timeout);
    }, [category, highlightedCombinedId, visibleCombined]);
    const bookingCounts = countCustomerBookingStats(items, combinedItems);
    const upcomingCount = countUpcomingBookings(items, combinedItems, getTodayInManila());

    const cancelReservation = async (reservation: Reservation) => {
        if (!canCancelReservation(reservation)) return;
        if (!(await requestConfirm({ title: "Cancel this reservation?", body: "This can't be undone.", confirmLabel: "Cancel reservation", cancelLabel: "Keep it", tone: "danger" }))) return;
        setCancelling(`reservation:${reservation.reservation_id}`);
        setError("");
        try {
            await apiDelete(`/reservations/${reservation.reservation_id}`);
            const refreshed = await load();
            confirmation.show({ title: "Reservation cancelled", body: refreshed.reservationsLoaded
                ? "Reservation cancelled."
                : "Reservation cancelled, but the list could not be refreshed." });
        } catch (caught) {
            setError(caught instanceof Error ? caught.message : "Unable to cancel reservation");
        } finally { setCancelling(""); }
    };

    const cancelCombinedBooking = async (booking: CombinedBooking) => {
        if (!canCancelCombinedBooking(booking.status)) return;
        if (!(await requestConfirm({ title: "Cancel this combined booking?", body: "Both the room and the table will be cancelled. This can't be undone.", confirmLabel: "Cancel booking", cancelLabel: "Keep it", tone: "danger" }))) return;
        setCancelling(`combined:${booking.combined_booking_id}`);
        setError("");
        try {
            await apiDelete(`/combined-bookings/${booking.combined_booking_id}`);
            const refreshed = await load();
            confirmation.show({ title: "Booking cancelled", body: refreshed.combinedLoaded
                ? "Combined booking cancelled."
                : "Combined booking cancelled, but the list could not be refreshed." });
        } catch (caught) {
            setError(caught instanceof Error ? caught.message : "Unable to cancel combined booking");
        } finally { setCancelling(""); }
    };

    const upcomingSummary = countWhenAvailable(upcomingCount, Boolean(reservationsLoadError), Boolean(combinedError));
    const totalSummary = countWhenAvailable(bookingCounts.totalBookings, Boolean(reservationsLoadError), Boolean(combinedError));
    const summary = loading ? "Counting your bookings…"
        : upcomingSummary === null || totalSummary === null ? "Booking counts are unavailable right now."
            : `${upcomingSummary} upcoming, ${totalSummary} in total`;

    return <div className="customer-reservations">
        <div className="reservations-heading"><div><h1>My reservations</h1><p className="reservations-summary">{summary}</p></div><Link to="/combined-bookings" className="combined-stay-button">Plan a combined stay</Link></div>
        {error && <div className="alert error customer-alert" role="alert">{error}</div>}
        {combinedError && <div className="alert error customer-alert" role="alert">Combined bookings unavailable: {combinedError}</div>}
        {venueErrors.rooms && <div className="alert error customer-alert" role="alert">{venueErrors.rooms}</div>}
        {venueErrors.tables && <div className="alert error customer-alert" role="alert">{venueErrors.tables}</div>}
        {confirmation.dialog}
        <div className="reservation-toolbar">
            <div className="reservation-tabs" role="group" aria-label="Filter reservation type">
                {[ ["HOTEL", "Hotel"], ["RESTAURANT", "Dining"], ["COMBINED", "Combined"] ].map(([value, label]) => <button key={value} type="button" className={category === value ? "active" : ""} aria-pressed={category === value} onClick={() => setCategory(value)}>{label}</button>)}
            </div>
            <div className="reservation-toolbar-filters"><PeriodSwitch value={period} onChange={setPeriod} /><select aria-label="Filter by reservation status" value={status} onChange={(event) => { setStatus(event.target.value); setPeriod((current) => periodForStatus(event.target.value === "all" ? "" : event.target.value) ?? current); }}><option value="all">All statuses</option>{["Pending", "Confirmed", "Cancelled", "Rejected", "Completed"].map((value) => <option key={value} value={value}>{value}</option>)}</select></div>
        </div>
        {loading ? <div className="reservations-empty-state"><LoadingIndicator label="Loading your reservations…" /></div> : category === "COMBINED" ? visibleCombined.length ? <div className="reservation-list">
            {visibleCombined.map((booking) => {
                const hotelReservation = booking.reservation?.find((reservation) => reservation.reservation_type === "HOTEL");
                const diningReservation = booking.reservation?.find((reservation) => reservation.reservation_type === "RESTAURANT");
                const room = rooms.find((item) => item.room_id === hotelReservation?.room_id);
                const table = tables.find((item) => item.table_id === diningReservation?.table_id);
                const hotelName = combinedVenueLabel(room?.hotel?.name, Boolean(venueErrors.rooms), "Hotel stay");
                const diningName = combinedVenueLabel(table?.restaurant?.name, Boolean(venueErrors.tables), "Restaurant table");
                const pendingCancel = cancelling === `combined:${booking.combined_booking_id}`;
                return <article id={getCombinedBookingTargetId(booking.combined_booking_id)} className={`reservation-card booking-row${highlightedCombinedId === booking.combined_booking_id ? " is-highlighted" : ""}`} key={booking.combined_booking_id}>
                    <BookingDateBlock date={hotelReservation?.check_in_date ?? diningReservation?.reservation_date} />
                    <div className="reservation-details">
                        <div className="reservation-card-heading"><div><h2>{hotelName} and {diningName}</h2>{room?.hotel?.address && <p>{room.hotel.address}</p>}</div><div className="reservation-card-pills"><span className={`reservation-status ${statusClass(booking.status)}`}>{booking.status}</span><PaymentPill status={booking.payment_status} reference={booking.payment_reference} showReference /><SeniorPwdBadge rows={booking.reservation ?? []} audience="customer" /></div></div>
                        <BookingDetails items={[
                            ["Check-in", withCheckTime(formatBookingDate(hotelReservation?.check_in_date), hotelReservation?.check_in_time)],
                            ["Check-out", withCheckTime(formatBookingDate(hotelReservation?.check_out_date), hotelReservation?.check_out_time)],
                            ["Dining date", formatBookingDate(diningReservation?.reservation_date)],
                            ["Time", <CombinedDiningTime startTime={diningReservation?.start_time} endTime={diningReservation?.end_time} />],
                            ...bookingAmountItems(booking.reservation ?? []),
                        ]} />
                        <div className="reservation-card-footer"><small>Combined booking #{booking.combined_booking_id}</small>{canCancelCombinedBooking(booking.status) && <button type="button" className="cancel-reservation-button" disabled={Boolean(cancelling)} onClick={() => void cancelCombinedBooking(booking)}>{pendingCancel ? "Cancelling…" : "Cancel"}</button>}</div>
                    </div>
                </article>;
            })}
        </div> : collectionState(combinedError, visibleCombined.length) === "unavailable"
            ? <div className="reservations-empty-state"><h2>Combined bookings are unavailable</h2><p>Check your connection and reload the page.</p></div>
            : otherPeriodHasItems ? <div className="reservations-empty-state"><h2>{period === "active" ? "No active combined stays" : "No past combined stays"}</h2><p>Switch to {period === "active" ? "History" : "Active"} to see your other combined stays.</p></div>
            : <div className="reservations-empty-state"><h2>No combined stays yet</h2><p>Book a room and a table together and it will show up here.</p><div><Link to="/combined-bookings" className="combined-stay-button">Plan a combined stay</Link></div></div> : visibleReservations.length ? <div className="reservation-list">
            {visibleReservations.map((item) => {
                const hotel = item.room?.hotel;
                const restaurant = item.restaurant_table?.restaurant;
                const isHotel = item.reservation_type === "HOTEL";
                const title = isHotel ? hotel?.name || `Room ${item.room?.room_number ?? item.room_id ?? ""}` : restaurant?.name || `Table ${item.restaurant_table?.table_number ?? item.table_id ?? ""}`;
                const location = isHotel ? hotel?.address : restaurant?.address;
                const pendingCancel = cancelling === `reservation:${item.reservation_id}`;
                const roomLabel = item.room ? `${item.room.room_type}, room ${item.room.room_number}` : item.room_id != null ? `Room ${item.room_id}` : "—";
                const tableNumber = item.restaurant_table?.table_number ?? item.table_id;
                return <article className="reservation-card booking-row" key={item.reservation_id}>
                    <BookingDateBlock date={isHotel ? item.check_in_date : item.reservation_date} />
                    <div className="reservation-details">
                        <div className="reservation-card-heading"><div><h2>{title}</h2>{item.combined_booking_id != null && <CombinedBookingTag bookingId={item.combined_booking_id} onActivate={() => activateCombinedBookingTag(item.combined_booking_id!, () => { setCategory("COMBINED"); setStatus("all"); }, setHighlightedCombinedId)} />}{location && <p>{location}</p>}</div><div className="reservation-card-pills"><span className={`reservation-status ${statusClass(item.status)}`}>{item.status}</span><PaymentPill status={item.payment_status} reference={item.payment_reference} showReference /><SeniorPwdBadge rows={[item]} audience="customer" /></div></div>
                        <BookingDetails items={[...((isHotel ? [
                            ["Check-in", withCheckTime(formatBookingDate(item.check_in_date), item.check_in_time)],
                            ["Check-out", withCheckTime(formatBookingDate(item.check_out_date), item.check_out_time)],
                            ["Room", roomLabel],
                        ] : [
                            ["Table", tableNumber != null ? `Table ${tableNumber}` : "—"],
                            ["Time", <CustomerDiningTime startTime={item.start_time} endTime={item.end_time} />],
                        ]) as Array<[string, ReactNode]>), ...bookingAmountItems([item])]} />
                        <div className="reservation-card-footer"><small>Reservation #{item.reservation_id}</small>{canCancelReservation(item) && <button type="button" className="cancel-reservation-button" disabled={Boolean(cancelling)} onClick={() => void cancelReservation(item)}>{pendingCancel ? "Cancelling…" : "Cancel"}</button>}</div>
                    </div>
                </article>;
            })}
        </div> : !error && otherPeriodHasItems ? <div className="reservations-empty-state"><h2>{period === "active" ? "No active reservations" : "No past reservations"}</h2><p>Switch to {period === "active" ? "History" : "Active"} to see your other reservations.</p></div> : <div className="reservations-empty-state"><h2>{error ? "Reservations are unavailable" : "No reservations yet"}</h2><p>{error ? "Check your connection and reload the page." : "Book a room or a table and it will show up here."}</p><div><Link to="/hotels" className="combined-stay-button">Explore hotels</Link> <Link to="/restaurants" className="combined-stay-button">Explore restaurants</Link></div></div>}
        {!loading && <Pager page={paged.page} pageCount={paged.pageCount} onChange={setPage} label="Reservation pages" />}
    </div>;
}
