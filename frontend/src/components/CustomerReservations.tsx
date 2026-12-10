import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { apiDelete, apiGet } from "../api";
import { canCancelCombinedBooking, canCancelReservation, collectionState, combinedVenueLabel, countWhenAvailable, customerReservationsForCategory } from "../customerData";
import { countCustomerBookingStats, countUpcomingBookings, getTodayInManila } from "../reservationStats";
import { formatReservationTime } from "../bookingTime";
import { activateCombinedBookingTag, getCombinedBookingTargetId } from "../customerReservationNavigation";
import { PaymentPill } from "./PaymentPill";
import type { CombinedBooking, Reservation, RestaurantTable, Room } from "../types";
import { LoadingIndicator } from "./LoadingIndicator";
import { SuccessMessage } from "./SuccessMessage";

const statusClass = (status: string) => status.toLowerCase().replaceAll(" ", "-");
export function CombinedDiningTime({ startTime, endTime }: { startTime?: string | null; endTime?: string | null }) {
    const formattedEndTime = endTime ? formatReservationTime(endTime) : "";
    return <div><span>DINING TIME</span><strong>{formatReservationTime(startTime)}{formattedEndTime && formattedEndTime !== "—" ? `–${formattedEndTime}` : ""}</strong></div>;
}

export function CustomerDiningTime({ startTime, endTime }: { startTime?: string | null; endTime?: string | null }) {
    return <strong>{formatReservationTime(startTime)}{endTime ? `–${formatReservationTime(endTime)}` : ""}</strong>;
}

export function CombinedBookingTag({ bookingId, onActivate }: { bookingId: number; onActivate: () => void }) {
    return <button type="button" className="combined-booking-tag" onClick={onActivate}>Part of combined #{bookingId}</button>;
}

export function CustomerReservations() {
    const [items, setItems] = useState<Reservation[]>([]);
    const [combinedItems, setCombinedItems] = useState<CombinedBooking[]>([]);
    const [rooms, setRooms] = useState<Room[]>([]);
    const [tables, setTables] = useState<RestaurantTable[]>([]);
    const [category, setCategory] = useState("HOTEL");
    const [status, setStatus] = useState("all");
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState("");
    const [reservationsLoadError, setReservationsLoadError] = useState("");
    const [combinedError, setCombinedError] = useState("");
    const [venueErrors, setVenueErrors] = useState({ rooms: "", tables: "" });
    const [message, setMessage] = useState("");
    const [cancelling, setCancelling] = useState("");
    const [highlightedCombinedId, setHighlightedCombinedId] = useState<number | null>(null);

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

    const visibleReservations = useMemo(() => customerReservationsForCategory(items, category, status), [items, category, status]);
    const visibleCombined = useMemo(() => combinedItems.filter((item) => status === "all" || item.status === status), [combinedItems, status]);
    useEffect(() => {
        if (category !== "COMBINED" || highlightedCombinedId === null) return;
        const target = document.getElementById(getCombinedBookingTargetId(highlightedCombinedId));
        if (!target) return;
        target.scrollIntoView?.({ behavior: "smooth", block: "center" });
        const timeout = window.setTimeout(() => setHighlightedCombinedId(null), 2400);
        return () => window.clearTimeout(timeout);
    }, [category, highlightedCombinedId, visibleCombined]);
    const bookingCounts = countCustomerBookingStats(items, combinedItems);
    const hotelCount = bookingCounts.hotelBookings;
    const diningCount = bookingCounts.diningBookings;
    const upcomingCount = countUpcomingBookings(items, combinedItems, getTodayInManila());

    const cancelReservation = async (reservation: Reservation) => {
        if (!canCancelReservation(reservation) || !window.confirm("Cancel this reservation?")) return;
        setCancelling(`reservation:${reservation.reservation_id}`);
        setError("");
        setMessage("");
        try {
            await apiDelete(`/reservations/${reservation.reservation_id}`);
            const refreshed = await load();
            setMessage(refreshed.reservationsLoaded
                ? "Reservation cancelled."
                : "Reservation cancelled, but the list could not be refreshed.");
        } catch (caught) {
            setError(caught instanceof Error ? caught.message : "Unable to cancel reservation");
        } finally { setCancelling(""); }
    };

    const cancelCombinedBooking = async (booking: CombinedBooking) => {
        if (!canCancelCombinedBooking(booking.status) || !window.confirm("Cancel this combined booking?")) return;
        setCancelling(`combined:${booking.combined_booking_id}`);
        setError("");
        setMessage("");
        try {
            await apiDelete(`/combined-bookings/${booking.combined_booking_id}`);
            const refreshed = await load();
            setMessage(refreshed.combinedLoaded
                ? "Combined booking cancelled."
                : "Combined booking cancelled, but the list could not be refreshed.");
        } catch (caught) {
            setError(caught instanceof Error ? caught.message : "Unable to cancel combined booking");
        } finally { setCancelling(""); }
    };

    return <div className="customer-reservations">
        <div className="reservations-heading"><div><h1>My Reservations</h1><p>Welcome back! Manage all your bookings here.</p></div><Link to="/combined-bookings" className="combined-stay-button">+ Plan a Combined Stay</Link></div>
        <div className="reservation-stats">
            <div className="stat-card"><span>Hotel Bookings</span><strong>{countWhenAvailable(hotelCount, loading, Boolean(reservationsLoadError)) ?? "—"}</strong></div>
            <div className="stat-card"><span>Dining Reservations</span><strong>{countWhenAvailable(diningCount, loading, Boolean(reservationsLoadError)) ?? "—"}</strong></div>
            <div className="stat-card"><span>Combined Stays</span><strong>{countWhenAvailable(bookingCounts.combinedBookings, loading, Boolean(combinedError)) ?? "—"}</strong></div>
            <div className="stat-card"><span>Upcoming</span><strong className="upcoming-number">{countWhenAvailable(upcomingCount, loading, Boolean(reservationsLoadError), Boolean(combinedError)) ?? "—"}</strong></div>
        </div>
        {error && <div className="alert error customer-alert" role="alert">{error}</div>}
        {combinedError && <div className="alert error customer-alert" role="alert">Combined bookings unavailable: {combinedError}</div>}
        {venueErrors.rooms && <div className="alert error customer-alert" role="alert">{venueErrors.rooms}</div>}
        {venueErrors.tables && <div className="alert error customer-alert" role="alert">{venueErrors.tables}</div>}
        {message && <SuccessMessage className="customer-alert">{message}</SuccessMessage>}
        <div className="reservation-toolbar">
            <div className="reservation-tabs" role="group" aria-label="Filter reservation type">
                {[ ["HOTEL", "Hotel"], ["RESTAURANT", "Dining"], ["COMBINED", "Combined"] ].map(([value, label]) => <button key={value} type="button" className={category === value ? "active" : ""} onClick={() => setCategory(value)}>{label}</button>)}
            </div>
            <select aria-label="Filter by reservation status" value={status} onChange={(event) => setStatus(event.target.value)}><option value="all">All Statuses</option>{["Pending", "Confirmed", "Cancelled", "Rejected", "Completed"].map((value) => <option key={value} value={value}>{value}</option>)}</select>
        </div>
        {loading ? <div className="reservations-empty-state"><LoadingIndicator label="Loading your reservations…" /></div> : category === "COMBINED" ? visibleCombined.length ? <div className="reservation-list">
            {visibleCombined.map((booking) => {
                const hotelReservation = booking.reservation?.find((reservation) => reservation.reservation_type === "HOTEL");
                const diningReservation = booking.reservation?.find((reservation) => reservation.reservation_type === "RESTAURANT");
                const room = rooms.find((item) => item.room_id === hotelReservation?.room_id);
                const table = tables.find((item) => item.table_id === diningReservation?.table_id);
                const hotelName = combinedVenueLabel(room?.hotel?.name, Boolean(venueErrors.rooms), "Hotel stay");
                const diningName = combinedVenueLabel(table?.restaurant?.name, Boolean(venueErrors.tables), "Restaurant table");
                const locations = [room?.hotel?.address, table?.restaurant?.address].filter(Boolean).join(" · ");
                const pendingCancel = cancelling === `combined:${booking.combined_booking_id}`;
                return <article id={getCombinedBookingTargetId(booking.combined_booking_id)} className={`reservation-card${highlightedCombinedId === booking.combined_booking_id ? " is-highlighted" : ""}`} key={booking.combined_booking_id}>
                    <div className="reservation-image-placeholder hotel-visual" aria-hidden="true">Stay</div>
                    <div className="reservation-details">
                        <div className="reservation-card-heading"><div><p className="eyebrow">COMBINED STAY</p><h2>{hotelName} &amp; {diningName}</h2>{locations && <p>{locations}</p>}</div><div className="reservation-card-pills"><span className={`reservation-status ${statusClass(booking.status)}`}>{booking.status}</span><PaymentPill status={booking.payment_status} reference={booking.payment_reference} showReference /></div></div>
                        <div className="reservation-meta">
                            <div><span>CHECK-IN</span><strong>{hotelReservation?.check_in_date ?? "—"}</strong></div>
                            <div><span>CHECK-OUT</span><strong>{hotelReservation?.check_out_date ?? "—"}</strong></div>
                            <div><span>DINING DATE</span><strong>{diningReservation?.reservation_date ?? "—"}</strong></div>
                            <CombinedDiningTime startTime={diningReservation?.start_time} endTime={diningReservation?.end_time} />
                        </div>
                        <div className="reservation-card-footer"><small>Combined booking #{booking.combined_booking_id}</small>{canCancelCombinedBooking(booking.status) && <button type="button" className="cancel-reservation-button" disabled={Boolean(cancelling)} onClick={() => void cancelCombinedBooking(booking)}>{pendingCancel ? "Cancelling…" : "Cancel"}</button>}</div>
                    </div>
                </article>;
            })}
        </div> : collectionState(combinedError, visibleCombined.length) === "unavailable"
            ? <div className="reservations-empty-state"><h2>Combined bookings unavailable</h2><p>Try again after checking your connection.</p></div>
            : <div className="reservations-empty-state"><h2>No combined stays found</h2><p>Your combined booking requests will appear here.</p></div> : visibleReservations.length ? <div className="reservation-list">
            {visibleReservations.map((item) => {
                const hotel = item.room?.hotel;
                const restaurant = item.restaurant_table?.restaurant;
                const isHotel = item.reservation_type === "HOTEL";
                const title = isHotel ? hotel?.name || `Room ${item.room?.room_number ?? item.room_id ?? ""}` : restaurant?.name || `Table ${item.restaurant_table?.table_number ?? item.table_id ?? ""}`;
                const location = isHotel ? hotel?.address : restaurant?.address;
                const pendingCancel = cancelling === `reservation:${item.reservation_id}`;
                return <article className="reservation-card" key={item.reservation_id}>
                    <div className={`reservation-image-placeholder ${isHotel ? "hotel-visual" : "restaurant-visual"}`} aria-hidden="true">{isHotel ? "Stay" : "Dining"}</div>
                    <div className="reservation-details">
                    <div className="reservation-card-heading"><div><p className="eyebrow">{isHotel ? "HOTEL" : "DINING"}</p><h2>{title}</h2>{item.combined_booking_id != null && <CombinedBookingTag bookingId={item.combined_booking_id} onActivate={() => activateCombinedBookingTag(item.combined_booking_id!, () => { setCategory("COMBINED"); setStatus("all"); }, setHighlightedCombinedId)} />}{location && <p>{location}</p>}</div><div className="reservation-card-pills"><span className={`reservation-status ${statusClass(item.status)}`}>{item.status}</span><PaymentPill status={item.payment_status} reference={item.payment_reference} showReference /></div></div>
                        <div className="reservation-meta">
                            {isHotel ? <><div><span>ROOM</span><strong>{item.room?.room_type ?? item.room_id ?? "—"}</strong></div><div><span>CHECK-IN</span><strong>{item.check_in_date ?? "—"}</strong></div><div><span>CHECK-OUT</span><strong>{item.check_out_date ?? "—"}</strong></div></> : <><div><span>TABLE</span><strong>{item.restaurant_table?.table_number ?? item.table_id ?? "—"}</strong></div><div><span>DATE</span><strong>{item.reservation_date ?? "—"}</strong></div><div><span>TIME</span><CustomerDiningTime startTime={item.start_time} endTime={item.end_time} /></div></>}
                        </div>
                        <div className="reservation-card-footer"><small>Reservation #{item.reservation_id}</small>{canCancelReservation(item) && <button type="button" className="cancel-reservation-button" disabled={Boolean(cancelling)} onClick={() => void cancelReservation(item)}>{pendingCancel ? "Cancelling…" : "Cancel"}</button>}</div>
                    </div>
                </article>;
            })}
        </div> : <div className="reservations-empty-state"><h2>{error ? "Reservations unavailable" : "No reservations found"}</h2><p>{error ? "Try again after checking your connection." : "Your reservations will appear here after you book a room or table."}</p><div><Link to="/hotels" className="combined-stay-button">Explore hotels</Link> <Link to="/restaurants" className="combined-stay-button">Explore restaurants</Link></div></div>}
    </div>;
}
