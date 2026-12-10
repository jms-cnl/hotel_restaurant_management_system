import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { Link, useLocation, useNavigate, useParams } from "react-router-dom";
import { apiGet, apiPost } from "../api";
import { useAuth } from "../auth";
import { loginRequiredTarget } from "../appAccess";
import { useDirtyForm } from "../dirtyForm";
import { buildHotelReservationPayload, getAddressCity, isVenueBookable, mergeRoomMedia, refreshRoomMediaOnce } from "../customerData";
import { getBookingDateTimeBounds, getCheckOutMin, validateHotelBookingDates } from "../reservationStats";
import { getRoomRequestedForBooking } from "../customerReservationNavigation";
import { createAvailabilityChecker, emptyAvailability, type AvailabilityResult, type AvailabilityState } from "../combinedAvailability";
import { MockPaymentStep } from "./MockPaymentStep";
import { BookingResourceOptions } from "./BookingResourceOptions";
import { loadRoomAmenities, RoomAmenityChips, type RoomAmenity } from "./RoomAmenityChips";
import { HotelRoomList } from "./HotelRoomList";
import { emptyMockPayment, mockPaymentPayload, roomBookingAmount, type MockPaymentResult, type MockPaymentValue } from "../mockPayment";
import type { Hotel, Media, Restaurant, Room } from "../types";
import { LoadingIndicator } from "./LoadingIndicator";
import { SuccessMessage } from "./SuccessMessage";
import { useLightbox } from "./ImageLightbox";

type Amenity = RoomAmenity;
const primaryMedia = (items: Media[]) => items.find((item) => item.is_primary) ?? items[0];

export function AvailableRoomsLabel({ rooms }: { rooms: Room[] }) {
    const availableRoomCount = rooms.filter((room) => room.status.toLowerCase() === "available").length;
    return <span>{availableRoomCount} {availableRoomCount === 1 ? "room" : "rooms"} available</span>;
}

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
    const [specialRequest, setSpecialRequest] = useState("");
    const [paymentStep, setPaymentStep] = useState(false);
    const [paymentValue, setPaymentValue] = useState<MockPaymentValue>(emptyMockPayment);
    const [paymentError, setPaymentError] = useState("");
    const [paymentSuccess, setPaymentSuccess] = useState(false);
    const roomRequestInitial = { dates: { checkIn: "", checkOut: "" }, specialRequest: "", paymentStarted: false };
    const bookingDirty = useDirtyForm({ dates, specialRequest, paymentStarted: Object.values(paymentValue).some(Boolean) });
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
            const requestedRoom = getRoomRequestedForBooking(location.state, hotelRooms, isVenueBookable(hotelData.status));
            if (requestedRoom) setSelectedRoom(requestedRoom);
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
    }, [id, location.state]);

    const mainImage = primaryMedia(media);
    const gallery = useMemo(() => mainImage ? [mainImage, ...media.filter((item) => item.media_id !== mainImage.media_id)].slice(0, 3) : media.slice(0, 3), [media, mainImage]);
    const hotelLightbox = useLightbox(gallery.map((item, index) => ({ src: item.url, alt: index === 0 && mainImage ? hotel?.name ?? "Hotel" : `${hotel?.name ?? "Hotel"} gallery` })));
    const selectedRoomMedia = selectedRoom ? roomMedia[selectedRoom.room_id] ?? [] : [];
    const selectedRoomPrimary = primaryMedia(selectedRoomMedia);
    const roomLightbox = useLightbox((selectedRoomPrimary ? [selectedRoomPrimary, ...selectedRoomMedia.filter((item) => item.media_id !== selectedRoomPrimary.media_id)] : selectedRoomMedia).map((item) => ({ src: item.url, alt: selectedRoom?.room_type ?? "Room" })));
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
        setBookingOpen(true);
        setAvailability(emptyAvailability);
        setSelectionMessage("");
        setDates(roomRequestInitial.dates);
        setSpecialRequest("");
        bookingDirty.reset(roomRequestInitial);
        setPaymentStep(false);
        setPaymentValue(emptyMockPayment);
        setPaymentError("");
        setError("");
    };

    const closeBooking = () => {
        if (!bookingDirty.confirmDiscard()) return;
        setSelectedRoom(null);
        setBookingOpen(false);
        setDates(roomRequestInitial.dates);
        setSpecialRequest("");
        setPaymentStep(false);
        setPaymentValue(emptyMockPayment);
        bookingDirty.reset(roomRequestInitial);
    };

    const book = async (event: FormEvent) => {
        event.preventDefault();
        setError("");
        if (availability.loading) return;
        if (!selectedRoom) return;
        const validationError = validateHotelBookingDates(dates.checkIn, dates.checkOut);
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
            await apiPost("/reservations", { ...buildHotelReservationPayload(selectedRoom.room_id, dates.checkIn, dates.checkOut, specialRequest), ...mockPaymentPayload(result) });
            setSelectedRoom(null);
            setBookingOpen(false);
            setDates(roomRequestInitial.dates);
            setSpecialRequest("");
            setPaymentValue(emptyMockPayment);
            bookingDirty.reset(roomRequestInitial);
            setPaymentSuccess(true);
        } catch (caught) {
            setPaymentError(caught instanceof Error && (caught.message === "Payment failed" || (caught as { status?: number }).status === 402)
                ? "Payment failed. Try another card."
                : caught instanceof Error ? caught.message : "Unable to create reservation");
        } finally { setSaving(false); }
    };

    if (loading) return <div className="customer-state"><LoadingIndicator label="Loading hotel details…" /></div>;
    if (error && !hotel) return <div className="customer-state"><div className="alert error" role="alert">{error}</div><Link to="/hotels" className="hotel-back-link">Back to hotels</Link></div>;
    if (!hotel) return <div className="customer-state">Hotel not found. <Link to="/hotels">Return to hotels</Link></div>;

    const sideImages = gallery.filter((item) => item.media_id !== mainImage?.media_id).slice(0, 2);
    const venueBookable = isVenueBookable(hotel.status);
    const hotelCity = getAddressCity(hotel.address);
    const bookingBounds = getBookingDateTimeBounds();
    return <div className="hotel-detail-page">
        <Link to="/home" className="hotel-back-link">← Back to Home</Link>
        <div className="hotel-detail-gallery">
            {hotelLightbox.lightbox}{roomLightbox.lightbox}
            {mainImage ? <img className="hotel-detail-main-image" src={mainImage.url} alt={hotel.name} onError={() => void refreshExpiredMedia()} {...hotelLightbox.triggerProps(0)} /> : <div className="customer-detail-placeholder hotel-visual" role="img" aria-label="Hotel image not available"><span>H</span></div>}
            <div className="hotel-detail-side-images">{sideImages.map((item) => <img key={item.media_id} src={item.url} alt={`${hotel.name} gallery`} onError={() => void refreshExpiredMedia()} {...hotelLightbox.triggerProps(gallery.indexOf(item))} />)}{Array.from({ length: 2 - sideImages.length }, (_, index) => <div className="customer-detail-placeholder hotel-visual" aria-hidden="true" key={`empty-${index}`} />)}</div>
        </div>
        <div className="hotel-detail-heading"><div><p className="eyebrow">HOTEL{hotelCity ? ` · ${hotelCity}` : ""}</p><h1>{hotel.name}</h1><p>📍 {hotel.address}</p>{hotel.contact_number && <p>{hotel.contact_number}{hotel.email ? ` · ${hotel.email}` : ""}</p>}</div></div>
        {paymentSuccess && <SuccessMessage className="customer-alert">Payment successful (mock). Booking pending approval.</SuccessMessage>}
        {hotel.description && <p className="hotel-detail-description">{hotel.description}</p>}
        {amenitiesError ? <div className="customer-form-note" role="status">Hotel amenities are unavailable.</div> : amenities.length > 0 && <div className="hotel-detail-tags" aria-label="Hotel amenities">{amenities.map((amenity) => <span key={amenity.amenity_id}>{amenity.name}</span>)}</div>}
        <section className="hotel-rooms-section">
            <div className="hotel-rooms-heading"><div><p className="eyebrow">FIND YOUR PERFECT STAY</p><h2>Available Rooms</h2></div><AvailableRoomsLabel rooms={rooms} /></div>
            {rooms.length ? <HotelRoomList rooms={rooms} amenities={roomAmenities} bookLabel="Book Room" bookingOpen={venueBookable} onBook={openBooking}
                renderImage={(room) => { const roomImage = primaryMedia(roomMedia[room.room_id] ?? []); return roomImage ? <img className="hotel-room-image" src={roomImage.url} alt={room.room_type} onError={() => void refreshExpiredRoomMedia(room.room_id)} /> : <div className="hotel-room-image customer-room-placeholder" aria-hidden="true">{room.room_type.slice(0, 1)}</div>; }} /> : <div className="customer-empty-state">No rooms are listed for this hotel.</div>}
        </section>
        <section className="hotel-restaurants-section" aria-labelledby="hotel-restaurants-title">
            <div className="hotel-rooms-heading"><div><p className="eyebrow">DINING AT MAISON VALMENT</p><h2 id="hotel-restaurants-title">Restaurants</h2></div><span>{restaurants.length} {restaurants.length === 1 ? "restaurant" : "restaurants"}</span></div>
            {restaurantsError ? <div className="customer-form-note" role="status">Restaurant information is unavailable.</div> : restaurants.length ? <div className="hotel-restaurant-grid">{restaurants.map((restaurant) => <article className="hotel-restaurant-card" key={restaurant.restaurant_id}>
                <p className="eyebrow">RESTAURANT · {restaurant.status}</p><h3>{restaurant.name}</h3><p>{restaurant.description || "Explore the menu and reserve a table."}</p><small>{restaurant.address}</small><Link to={`/restaurants/${restaurant.restaurant_id}`}>View restaurant details</Link>
            </article>)}</div> : <div className="customer-empty-state">No restaurants are listed for Maison Valment.</div>}
        </section>
        {!venueBookable && <div className="customer-form-note">This hotel is not active and cannot accept reservation requests.</div>}
        {bookingOpen && <div className="booking-overlay" role="presentation" onClick={closeBooking}>
            <section className="booking-modal" role="dialog" aria-modal="true" aria-labelledby="hotel-booking-title" onClick={(event) => event.stopPropagation()}>
                <button type="button" className="booking-modal-close" aria-label="Close booking form" onClick={closeBooking}>×</button>
                {paymentStep && selectedRoom ? <><button type="button" className="combined-secondary-button" onClick={() => setPaymentStep(false)}>Back</button><MockPaymentStep amount={roomBookingAmount(dates.checkIn, dates.checkOut, selectedRoom.price_per_night)} value={paymentValue} error={paymentError} onChange={setPaymentValue} onPay={pay} /></> : <>
                    <h2 id="hotel-booking-title">Book a Room</h2>
                    <p className="booking-modal-subtitle">{hotel.name} · {hotel.address}</p>
                    {selectedRoom && <div className="booking-room-preview">
                        {selectedRoomPrimary ? <img src={selectedRoomPrimary.url} alt={selectedRoom.room_type} onError={() => void refreshExpiredRoomMedia(selectedRoom.room_id)} {...roomLightbox.triggerProps(0)} /> : <div className="customer-room-placeholder booking-room-preview-fallback" aria-hidden="true">{selectedRoom.room_type.slice(0, 1)}</div>}
                        <div><h3>{selectedRoom.room_type}</h3><p>Room {selectedRoom.room_number}</p><strong>₱{Number(selectedRoom.price_per_night).toLocaleString("en-PH")} / night</strong></div>
                    </div>}
                    {selectedRoom && <RoomAmenityChips amenities={roomAmenities[selectedRoom.room_id] ?? []} />}
                    <form className="booking-form" onSubmit={book}>
                        {error && <p className="booking-error" role="alert">{error}</p>}
                        {selectionMessage && <p className="booking-error" role="status">{selectionMessage}</p>}
                        {availability.error && <p className="customer-form-note" role="status">Availability could not be checked. You can still submit; availability is checked again when booking.</p>}
                        <label>Room<BookingResourceOptions kind="room" items={rooms.filter((room) => room.status.toLowerCase() === "available")} unavailableIds={availability.unavailableRoomIds} value={selectedRoom ? String(selectedRoom.room_id) : ""} onChange={(roomId) => { setSelectedRoom(rooms.find((room) => String(room.room_id) === roomId) ?? null); setSelectionMessage(""); }} /></label>
                        <div className="booking-form-row"><label>Check-in<input type="date" min={bookingBounds.today} required value={dates.checkIn} onChange={(event) => { setDates({ ...dates, checkIn: event.target.value }); setSelectedRoom(null); setSelectionMessage(""); }} /></label><label>Check-out<input type="date" min={getCheckOutMin(dates.checkIn, bookingBounds.today)} required value={dates.checkOut} onChange={(event) => { setDates({ ...dates, checkOut: event.target.value }); setSelectedRoom(null); setSelectionMessage(""); }} /></label></div>
                        <label>Special Requests (optional)<textarea rows={3} value={specialRequest} onChange={(event) => setSpecialRequest(event.target.value)} placeholder="Anything we should know before your stay?" /></label>
                        <button type="submit" className="booking-submit-button" disabled={saving || availability.loading || !selectedRoom}>Confirm Reservation</button>
                    </form>
                </>}
            </section>
        </div>}
    </div>;
}
