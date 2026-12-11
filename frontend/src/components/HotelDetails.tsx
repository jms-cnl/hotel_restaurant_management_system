import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { Link, useLocation, useNavigate, useParams } from "react-router-dom";
import { apiGet, apiPost } from "../api";
import { useAuth } from "../auth";
import { loginRequiredTarget } from "../appAccess";
import { useDirtyForm } from "../dirtyForm";
import { buildHotelReservationPayload, isVenueBookable, mergeRoomMedia, refreshRoomMediaOnce } from "../customerData";
import { getBookingDateTimeBounds, getCheckOutMin, getStartTimeMin, validateHotelBookingDates, validateHotelCheckTimes } from "../reservationStats";
import { STANDARD_CHECK_IN_TIME, STANDARD_CHECK_OUT_TIME } from "../bookingTime";
import { getRequestedRoomBookingId, getRoomRequestedForBooking } from "../customerReservationNavigation";
import { createAvailabilityChecker, emptyAvailability, type AvailabilityResult, type AvailabilityState } from "../combinedAvailability";
import { MockPaymentStep } from "./MockPaymentStep";
import { BookingResourceOptions } from "./BookingResourceOptions";
import { loadRoomAmenities, RoomAmenityChips, type RoomAmenity } from "./RoomAmenityChips";
import { HotelRoomList, roomCountLabel } from "./HotelRoomList";
import { HotelRestaurantCard, restaurantCountLabel } from "./HotelRestaurantCard";
import { SectionHeading } from "./SectionHeading";
import { emptyMockPayment, hotelPaymentBreakdown, mockPaymentPayload, SENIOR_PWD_CHECKBOX_LABEL, type MockPaymentResult, type MockPaymentValue } from "../mockPayment";
import { AvailabilityCalendar, invalidateRoomCalendar } from "./AvailabilityCalendar";
import { paidConfirmationBody } from "./BookingAmounts";
import type { Hotel, Media, Reservation, Restaurant, Room } from "../types";
import { LoadingIndicator } from "./LoadingIndicator";
import { useConfirmation } from "./ConfirmationDialog";
import { useLightbox } from "./ImageLightbox";
import { BookingField, BookingModalHeader, BookingPreview } from "./BookingModalParts";
import { stayErrorField, type StayField } from "../bookingFieldErrors";
import { BackLink, PhotoHero, scrollToSection } from "./PhotoHero";

type Amenity = RoomAmenity;
const primaryMedia = (items: Media[]) => items.find((item) => item.is_primary) ?? items[0];

export function HotelDetails() {
    const { hotelId } = useParams();
    const location = useLocation();
    const navigate = useNavigate();
    const { user } = useAuth();
    const id = Number(hotelId);
    const [hotel, setHotel] = useState<Hotel | null>(null);
    const [rooms, setRooms] = useState<Room[]>([]);
    const [restaurants, setRestaurants] = useState<Restaurant[]>([]);
    const [restaurantsError, setRestaurantsError] = useState(false);
    const [media, setMedia] = useState<Media[]>([]);
    const [roomMedia, setRoomMedia] = useState<Record<number, Media[]>>({});
    const [roomAmenities, setRoomAmenities] = useState<Record<number, RoomAmenity[]>>({});
    const [amenities, setAmenities] = useState<Amenity[]>([]);
    const [amenitiesError, setAmenitiesError] = useState(false);
    const [selectedRoom, setSelectedRoom] = useState<Room | null>(null);
    const [bookingOpen, setBookingOpen] = useState(false);
    const [availability, setAvailability] = useState<AvailabilityState>(emptyAvailability);
    const [selectionMessage, setSelectionMessage] = useState("");
    const [dates, setDates] = useState({ checkIn: "", checkOut: "" });
    const standardTimes = { checkInTime: STANDARD_CHECK_IN_TIME, checkOutTime: STANDARD_CHECK_OUT_TIME };
    const [times, setTimes] = useState(standardTimes);
    const [specialRequest, setSpecialRequest] = useState("");
    const [seniorPwd, setSeniorPwd] = useState(false);
    const [paymentStep, setPaymentStep] = useState(false);
    const [paymentValue, setPaymentValue] = useState<MockPaymentValue>(emptyMockPayment);
    const [paymentError, setPaymentError] = useState("");
    const [requestNote, setRequestNote] = useState("");
    const confirmation = useConfirmation();
    const roomRequestInitial = { dates: { checkIn: "", checkOut: "" }, times: standardTimes, specialRequest: "", seniorPwd: false, paymentStarted: false };
    const bookingDirty = useDirtyForm({ dates, times, specialRequest, seniorPwd, paymentStarted: Object.values(paymentValue).some(Boolean) });
    const [loading, setLoading] = useState(true);
    const [saving, setSaving] = useState(false);
    const [error, setError] = useState("");
    const refreshedMedia = useRef(false);
    const refreshingMedia = useRef(false);
    const attemptedRoomMediaRefreshes = useRef(new Set<number>());
    const availabilityChecker = useRef(createAvailabilityChecker(apiGet<AvailabilityResult>));

    useEffect(() => {
        let active = true;
        setAvailability({ ...emptyAvailability, loading: !!dates.checkIn && !!dates.checkOut });
        void availabilityChecker.current.check({ check_in_date: dates.checkIn, check_out_date: dates.checkOut }).then((state) => {
            if (active) setAvailability(state);
        });
        return () => { active = false; };
    }, [dates.checkIn, dates.checkOut]);

    useEffect(() => {
        if (!selectedRoom || !availability.unavailableRoomIds.includes(selectedRoom.room_id)) return;
        setSelectedRoom(null);
        setSelectionMessage("Your selected room is no longer available for these dates. Choose another room.");
    }, [availability.unavailableRoomIds, selectedRoom]);

    useEffect(() => {
        let active = true;
        setLoading(true);
        setError("");
        setHotel(null);
        setRooms([]);
        setRestaurants([]);
        setRestaurantsError(false);
        setMedia([]);
        setRoomMedia({});
        setRoomAmenities({});
        attemptedRoomMediaRefreshes.current.clear();
        setAmenities([]);
        setAmenitiesError(false);
        setSelectedRoom(null);
        setRequestNote("");
        refreshedMedia.current = false;
        if (!Number.isInteger(id) || id <= 0) {
            setError("Hotel not found");
            setLoading(false);
            return () => { active = false; };
        }
        Promise.all([
            apiGet<Hotel>(`/hotels/${id}`),
            apiGet<Room[]>("/rooms"),
            apiGet<Restaurant[]>("/restaurants").then((rows) => ({ rows, failed: false })).catch(() => ({ rows: [] as Restaurant[], failed: true })),
            apiGet<Media[]>(`/media/hotel/${id}`).catch(() => [] as Media[]),
            apiGet<Amenity[]>(`/amenities?hotel_id=${id}`).then((rows) => ({ rows, failed: false })).catch(() => ({ rows: [] as Amenity[], failed: true })),
        ]).then(async ([hotelData, roomRows, restaurantResult, mediaRows, amenityResult]) => {
            const hotelRooms = roomRows.filter((room) => room.hotel_id === id);
            const entries = await Promise.all(hotelRooms.map(async (room) => {
                const [roomMediaRows, amenityRows] = await Promise.all([
                    apiGet<Media[]>(`/media/room/${room.room_id}`).catch(() => [] as Media[]),
                    loadRoomAmenities(room.room_id, (roomId) => apiGet<RoomAmenity[]>(`/rooms/${roomId}/amenities`)),
                ]);
                return [room.room_id, roomMediaRows, amenityRows] as const;
            }));
            if (!active) return;
            setHotel(hotelData);
            setRooms(hotelRooms);
            setRestaurants(restaurantResult.rows);
            setRestaurantsError(restaurantResult.failed);
            setMedia(mediaRows);
            setRoomMedia(Object.fromEntries(entries));
            setRoomAmenities(Object.fromEntries(entries.map(([roomId, , amenityRows]) => [roomId, amenityRows])));
            setAmenities(amenityResult.rows);
            setAmenitiesError(amenityResult.failed);
        }).catch((caught: unknown) => {
            if (active) setError(caught instanceof Error ? caught.message : "Unable to load hotel details");
        }).finally(() => { if (active) setLoading(false); });
        return () => { active = false; };
    }, [id]);

    const mainImage = primaryMedia(media);
    const gallery = useMemo(() => mainImage ? [mainImage, ...media.filter((item) => item.media_id !== mainImage.media_id)] : media, [media, mainImage]);
    const hotelLightbox = useLightbox(gallery.map((item, index) => ({ src: item.url, alt: index === 0 && mainImage ? hotel?.name ?? "Hotel" : `${hotel?.name ?? "Hotel"} gallery` })));
    const selectedRoomMedia = selectedRoom ? roomMedia[selectedRoom.room_id] ?? [] : [];
    const selectedRoomPrimary = primaryMedia(selectedRoomMedia);
    const selectedRoomName = selectedRoom ? `${selectedRoom.room_type}, room ${selectedRoom.room_number}` : "Room";
    const selectedRoomGallery = selectedRoomPrimary ? [selectedRoomPrimary, ...selectedRoomMedia.filter((item) => item.media_id !== selectedRoomPrimary.media_id)] : selectedRoomMedia;
    const roomLightbox = useLightbox(selectedRoomGallery.map((item) => ({ src: item.url, alt: selectedRoomName })));
    const refreshExpiredMedia = async () => {
        if (refreshedMedia.current || refreshingMedia.current) return;
        refreshedMedia.current = true;
        refreshingMedia.current = true;
        try { setMedia(await apiGet<Media[]>(`/media/hotel/${id}`)); }
        catch { /* Keep the current images if refreshed signed URLs are unavailable. */ }
        finally { refreshingMedia.current = false; }
    };

    const refreshExpiredRoomMedia = async (roomId: number) => {
        const refreshedRoomMedia = await refreshRoomMediaOnce(roomId, attemptedRoomMediaRefreshes.current,
            (failedRoomId) => apiGet<Media[]>(`/media/room/${failedRoomId}`));
        setRoomMedia((current) => mergeRoomMedia(current, roomId, refreshedRoomMedia));
    };

    const openBooking = (room: Room) => {
        if (!user) {
            const target = loginRequiredTarget(location);
            navigate(target.pathname, { state: target.state });
            return;
        }
        setSelectedRoom(room);
        setRequestNote("");
        setBookingOpen(true);
        setAvailability(emptyAvailability);
        setSelectionMessage("");
        setDates(roomRequestInitial.dates);
        setTimes(standardTimes);
        setSpecialRequest("");
        setSeniorPwd(false);
        bookingDirty.reset(roomRequestInitial);
        setPaymentStep(false);
        setPaymentValue(emptyMockPayment);
        setPaymentError("");
        setError("");
    };

    const closeBooking = async () => {
        if (!(await bookingDirty.confirmDiscard())) return;
        setSelectedRoom(null);
        setBookingOpen(false);
        setDates(roomRequestInitial.dates);
        setTimes(standardTimes);
        setSpecialRequest("");
        setSeniorPwd(false);
        setPaymentStep(false);
        setPaymentValue(emptyMockPayment);
        bookingDirty.reset(roomRequestInitial);
    };

    const book = async (event: FormEvent) => {
        event.preventDefault();
        setError("");
        if (availability.loading) return;
        if (!selectedRoom) return;
        const validationError = validateHotelBookingDates(dates.checkIn, dates.checkOut) || validateHotelCheckTimes(dates.checkIn, times.checkInTime, times.checkOutTime);
        if (validationError) {
            setError(validationError);
            return;
        }
        setPaymentStep(true);
    };

    const pay = async (result: MockPaymentResult) => {
        if (!selectedRoom) return;
        setSaving(true);
        setPaymentError("");
        try {
            const created = await apiPost<Reservation | null>("/reservations", { ...buildHotelReservationPayload(selectedRoom.room_id, dates.checkIn, dates.checkOut, specialRequest, times), ...(seniorPwd ? { senior_pwd_discount: true } : {}), ...mockPaymentPayload(result) });
            invalidateRoomCalendar(selectedRoom.room_id);
            setSelectedRoom(null);
            setBookingOpen(false);
            setDates(roomRequestInitial.dates);
            setTimes(standardTimes);
            setSpecialRequest("");
            setSeniorPwd(false);
            setPaymentValue(emptyMockPayment);
            bookingDirty.reset(roomRequestInitial);
            confirmation.show({ title: "Booking requested", body: paidConfirmationBody([created]), link: { label: "View my reservations", to: "/reservations" } });
        } catch (caught) {
            setPaymentError(caught instanceof Error && (caught.message === "Payment failed" || (caught as { status?: number }).status === 402)
                ? "Payment failed. Try another card."
                : caught instanceof Error ? caught.message : "Unable to create reservation");
        } finally { setSaving(false); }
    };

    useEffect(() => {
        // A room chosen on /home arrives as navigation state: open its booking form once, then drop the state
        // so a refresh or Back does not reopen it.
        if (loading || !hotel) return;
        const requestedId = getRequestedRoomBookingId(location.state);
        if (requestedId === null) return;
        const requestedRoom = getRoomRequestedForBooking(location.state, rooms, isVenueBookable(hotel.status));
        if (requestedRoom && user) openBooking(requestedRoom);
        else if (!requestedRoom) {
            const room = rooms.find((item) => item.room_id === requestedId);
            setRequestNote(`${room ? `Room ${room.room_number}` : "That room"} isn't available right now. Choose another room.`);
        }
        navigate({ pathname: location.pathname, search: location.search, hash: location.hash }, { replace: true, state: null });
    }, [loading, hotel, location.state]);

    if (loading) return <div className="customer-state"><LoadingIndicator label="Loading hotel details…" /></div>;
    if (error && !hotel) return <div className="customer-state"><div className="alert error" role="alert">{error}</div><Link to="/hotels" className="hotel-back-link">Back to hotels</Link></div>;
    if (!hotel) return <div className="customer-state">Hotel not found. <Link to="/hotels">Return to hotels</Link></div>;

    const venueBookable = isVenueBookable(hotel.status);
    const bookingBounds = getBookingDateTimeBounds();
    const errorField = stayErrorField(error);
    const fieldError = (field: StayField) => errorField === field ? error : undefined;
    const generalError = errorField ? "" : error;
    return <div className="venue-page">
        {hotelLightbox.lightbox}{roomLightbox.lightbox}
        <BackLink to="/home">Home</BackLink>
        <PhotoHero title={hotel.name} photo={mainImage?.url} onPhotoError={() => void refreshExpiredMedia()}
            description={hotel.description} address={hotel.address} phone={hotel.contact_number} email={hotel.email}
            onViewPhotos={gallery.length > 1 ? (event) => hotelLightbox.triggerProps(0).onClick(event) : undefined}
            actions={<>
                <a className="home-hero-primary" href="#hotel-rooms" onClick={scrollToSection}>Book a room</a>
                <a className="home-hero-secondary" href="#hotel-dining" onClick={scrollToSection}>Reserve a table</a>
            </>} />
        {confirmation.dialog}
        {amenitiesError ? <div className="customer-form-note" role="status">Hotel amenities are unavailable.</div> : amenities.length > 0 && <ul className="venue-amenities" aria-label="Hotel amenities">{amenities.map((amenity) => <li key={amenity.amenity_id}>{amenity.name}</li>)}</ul>}
        <section className="hotel-rooms-section" id="hotel-rooms" aria-labelledby="hotel-rooms-title">
            <SectionHeading id="hotel-rooms-title" title="Stay" count={roomCountLabel(rooms)} />
            {requestNote && <p className="customer-form-note venue-request-note" role="status">{requestNote}</p>}
            {rooms.length ? <HotelRoomList rooms={rooms} amenities={roomAmenities} bookingOpen={venueBookable} onBook={openBooking}
                photos={(room) => { const items = roomMedia[room.room_id] ?? []; const primary = primaryMedia(items); return primary ? [primary, ...items.filter((item) => item !== primary)].map((item) => item.url) : []; }}
                onPhotoError={(room) => void refreshExpiredRoomMedia(room.room_id)} /> : <div className="customer-empty-state">No rooms are listed for this hotel.</div>}
        </section>
        <section className="hotel-restaurants-section" id="hotel-dining" aria-labelledby="hotel-restaurants-title">
            <SectionHeading id="hotel-restaurants-title" title="Dine" count={restaurantCountLabel(restaurants)} />
            {restaurantsError ? <div className="customer-form-note" role="status">Restaurant information is unavailable.</div> : restaurants.length ? <div className="dine-grid">{restaurants.map((restaurant) => <HotelRestaurantCard key={restaurant.restaurant_id} restaurant={restaurant} />)}</div> :<div className="customer-empty-state">No restaurants are listed for Maison Valment.</div>}
        </section>
        {!venueBookable && <div className="customer-form-note">This hotel is not active and cannot accept reservation requests.</div>}
        {bookingOpen && <div className="booking-overlay" role="presentation" onClick={closeBooking}>
            <section className="booking-modal" role="dialog" aria-modal="true" aria-labelledby="hotel-booking-title" onClick={(event) => event.stopPropagation()}>
                <BookingModalHeader titleId="hotel-booking-title" title="Book a room" venue={hotel.name} address={hotel.address} onClose={closeBooking} closeLabel="Close booking form" />
                {paymentStep && selectedRoom ? <MockPaymentStep breakdown={hotelPaymentBreakdown(dates.checkIn, dates.checkOut, selectedRoom.price_per_night, seniorPwd)} value={paymentValue} error={paymentError} onChange={setPaymentValue} onPay={pay} onBack={() => setPaymentStep(false)} headingLevel={3} /> : <>
                    {selectedRoom && <BookingPreview key={selectedRoom.room_id} photo={selectedRoomPrimary?.url} alt={selectedRoomName} photoCount={selectedRoomGallery.length} viewLabel={`View photos of ${selectedRoomName}`}
                        onView={(event) => roomLightbox.triggerProps(0).onClick(event)} onPhotoError={() => void refreshExpiredRoomMedia(selectedRoom.room_id)}
                        fallback={<div className="customer-room-placeholder booking-room-preview-fallback" aria-hidden="true">{selectedRoom.room_type.slice(0, 1)}</div>}
                        title={selectedRoomName} lines={[`Up to ${selectedRoom.capacity} ${selectedRoom.capacity === 1 ? "guest" : "guests"}`]}
                        amount={`₱${Number(selectedRoom.price_per_night).toLocaleString("en-PH")} a night`} />}
                    {selectedRoom && <RoomAmenityChips amenities={roomAmenities[selectedRoom.room_id] ?? []} />}
                    <form className="booking-form" onSubmit={book}>
                        {generalError && <p className="booking-error" role="alert">{generalError}</p>}
                        {availability.error && <p className="customer-form-note" role="status">Availability could not be checked. You can still submit; availability is checked again when booking.</p>}
                        <BookingField label="Room" note={selectionMessage && <p className="booking-error" role="status">{selectionMessage}</p>}>
                            {(props) => <BookingResourceOptions {...props} kind="room" items={rooms.filter((room) => room.status.toLowerCase() === "available")} unavailableIds={availability.unavailableRoomIds} value={selectedRoom ? String(selectedRoom.room_id) : ""} onChange={(roomId) => { setSelectedRoom(rooms.find((room) => String(room.room_id) === roomId) ?? null); setSelectionMessage(""); }} />}
                        </BookingField>
                        <AvailabilityCalendar roomId={selectedRoom?.room_id} checkIn={dates.checkIn} checkOut={dates.checkOut} onChange={(next) => { setDates(next); setSelectionMessage(""); }} />
                        {/* H119: Check-in + Time in on one row, Check-out + Time out on the next. */}
                        <div className="booking-form-row">
                            <BookingField label="Check-in" error={fieldError("checkIn")}>{(props) => <input {...props} type="date" min={bookingBounds.today} required value={dates.checkIn} onChange={(event) => { setDates({ ...dates, checkIn: event.target.value }); setSelectionMessage(""); }} />}</BookingField>
                            <BookingField label="Time in" error={fieldError("timeIn")}>{(props) => <input {...props} type="time" min={getStartTimeMin(dates.checkIn, bookingBounds.today, bookingBounds.currentTime)} required value={times.checkInTime} onChange={(event) => setTimes({ ...times, checkInTime: event.target.value })} />}</BookingField>
                        </div>
                        <div className="booking-form-row">
                            <BookingField label="Check-out" error={fieldError("checkOut")}>{(props) => <input {...props} type="date" min={getCheckOutMin(dates.checkIn, bookingBounds.today)} required value={dates.checkOut} onChange={(event) => { setDates({ ...dates, checkOut: event.target.value }); setSelectionMessage(""); }} />}</BookingField>
                            <BookingField label="Time out" error={fieldError("timeOut")}>{(props) => <input {...props} type="time" required value={times.checkOutTime} onChange={(event) => setTimes({ ...times, checkOutTime: event.target.value })} />}</BookingField>
                        </div>
                        <BookingField label="Special requests (optional)">{(props) => <textarea {...props} rows={3} value={specialRequest} onChange={(event) => setSpecialRequest(event.target.value)} placeholder="Anything we should know before your stay" />}</BookingField>
                        <label className="senior-pwd-option"><input type="checkbox" checked={seniorPwd} onChange={(event) => setSeniorPwd(event.target.checked)} /><span>{SENIOR_PWD_CHECKBOX_LABEL}</span></label>
                        <button type="submit" className="booking-submit-button" disabled={saving || availability.loading || !selectedRoom}>Continue to payment</button>
                    </form>
                </>}
            </section>
        </div>}
    </div>;
}
