import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { Link, useLocation, useNavigate, useParams } from "react-router-dom";
import { apiGet, apiPost } from "../api";
import { useAuth } from "../auth";
import { loginRequiredTarget } from "../appAccess";
import { useDirtyForm } from "../dirtyForm";
import { buildRestaurantReservationPayload, getAddressCity, isVenueBookable, refreshMediaOnce } from "../customerData";
import { mediaImageOrFallback } from "../mediaDisplay";
import { getBookingDateTimeBounds, getEndTimeMin, getStartTimeMin, validateDiningBooking } from "../reservationStats";
import { createAvailabilityChecker, emptyAvailability, type AvailabilityResult, type AvailabilityState } from "../combinedAvailability";
import { MockPaymentStep } from "./MockPaymentStep";
import { BookingResourceOptions } from "./BookingResourceOptions";
import { emptyMockPayment, mockPaymentPayload, tableBookingAmount, type MockPaymentResult, type MockPaymentValue } from "../mockPayment";
import type { Media, Restaurant, RestaurantTable } from "../types";
import { LoadingIndicator } from "./LoadingIndicator";
import { SuccessMessage } from "./SuccessMessage";
import { useLightbox } from "./ImageLightbox";

type Amenity = { amenity_id: number; name: string };
const primaryMedia = (items: Media[]) => items.find((item) => item.is_primary) ?? items[0];

export function RestaurantDetails() {
    const { restaurantId } = useParams();
    const location = useLocation();
    const navigate = useNavigate();
    const { user } = useAuth();
    const id = Number(restaurantId);
    const [restaurant, setRestaurant] = useState<Restaurant | null>(null);
    const [tables, setTables] = useState<RestaurantTable[]>([]);
    const [media, setMedia] = useState<Media[]>([]);
    const [failedMediaIds, setFailedMediaIds] = useState<Set<number>>(new Set());
    const [amenities, setAmenities] = useState<Amenity[]>([]);
    const [amenitiesError, setAmenitiesError] = useState(false);
    const [form, setForm] = useState({ tableId: "", date: "", startTime: "", endTime: "", specialRequest: "" });
    const [availability, setAvailability] = useState<AvailabilityState>(emptyAvailability);
    const [selectionMessage, setSelectionMessage] = useState("");
    const [bookingOpen, setBookingOpen] = useState(false);
    const [paymentStep, setPaymentStep] = useState(false);
    const [paymentValue, setPaymentValue] = useState<MockPaymentValue>(emptyMockPayment);
    const bookingDirty = useDirtyForm({ ...form, paymentStarted: Object.values(paymentValue).some(Boolean) });
    const [paymentError, setPaymentError] = useState("");
    const [paymentSuccess, setPaymentSuccess] = useState(false);
    const [loading, setLoading] = useState(true);
    const [saving, setSaving] = useState(false);
    const [error, setError] = useState("");
    const attemptedMediaRefreshes = useRef(new Set<number>());
    const availabilityChecker = useRef(createAvailabilityChecker(apiGet<AvailabilityResult>));

    useEffect(() => {
        let active = true;
        setAvailability({ ...emptyAvailability, loading: !!form.date && !!form.startTime && !!form.endTime });
        void availabilityChecker.current.check({ reservation_date: form.date, start_time: form.startTime, end_time: form.endTime }).then((state) => {
            if (active) setAvailability(state);
        });
        return () => { active = false; };
    }, [form.date, form.startTime, form.endTime]);

    useEffect(() => {
        if (!form.tableId || !availability.unavailableTableIds.includes(Number(form.tableId))) return;
        setForm((current) => ({ ...current, tableId: "" }));
        setSelectionMessage("Your selected table is no longer available for this time. Choose another table.");
    }, [availability.unavailableTableIds, form.tableId]);

    useEffect(() => {
        let active = true;
        setLoading(true);
        setError("");
        setRestaurant(null);
        setTables([]);
        setMedia([]);
        setFailedMediaIds(new Set());
        setAmenities([]);
        setAmenitiesError(false);
        setBookingOpen(false);
        attemptedMediaRefreshes.current.clear();
        if (!Number.isInteger(id) || id <= 0) {
            setError("Restaurant not found");
            setLoading(false);
            return () => { active = false; };
        }
        Promise.all([
            apiGet<Restaurant>(`/restaurants/${id}`),
            apiGet<RestaurantTable[]>("/tables"),
            apiGet<Media[]>(`/media/restaurant/${id}`).catch(() => [] as Media[]),
            apiGet<Amenity[]>(`/restaurants/${id}/amenities`).then((rows) => ({ rows, failed: false })).catch(() => ({ rows: [] as Amenity[], failed: true })),
        ]).then(([restaurantData, tableRows, mediaRows, amenityResult]) => {
            if (!active) return;
            setRestaurant(restaurantData);
            setTables(tableRows.filter((table) => table.restaurant_id === id));
            setMedia(mediaRows);
            setAmenities(amenityResult.rows);
            setAmenitiesError(amenityResult.failed);
        }).catch((caught: unknown) => {
            if (active) setError(caught instanceof Error ? caught.message : "Unable to load restaurant details");
        }).finally(() => { if (active) setLoading(false); });
        return () => { active = false; };
    }, [id]);

    const visibleMedia = media.filter(item => !failedMediaIds.has(item.media_id));
    const mainImage = primaryMedia(visibleMedia);
    const gallery = useMemo(() => mainImage ? [mainImage, ...visibleMedia.filter((item) => item.media_id !== mainImage.media_id)].slice(0, 3) : visibleMedia.slice(0, 3), [visibleMedia, mainImage]);
    const restaurantLightbox = useLightbox(gallery.map((item, index) => ({ src: item.url, alt: index === 0 && mainImage ? restaurant?.name ?? "Restaurant" : `${restaurant?.name ?? "Restaurant"} gallery` })));
    const refreshExpiredMedia = async (mediaId: number) => {
        const refreshed = await refreshMediaOnce(id, attemptedMediaRefreshes.current, () => apiGet<Media[]>(`/media/restaurant/${id}`));
        if (refreshed) { setMedia(refreshed); setFailedMediaIds(new Set()); }
        else setFailedMediaIds(current => new Set(current).add(mediaId));
    };
    const venueBookable = isVenueBookable(restaurant?.status);
    const availableTables = venueBookable ? tables.filter((table) => table.status.toLowerCase() === "available") : [];
    const bookingBounds = getBookingDateTimeBounds();

    const openBooking = () => {
        if (!user) {
            const target = loginRequiredTarget(location);
            navigate(target.pathname, { state: target.state });
            return;
        }
        setForm({ tableId: "", date: "", startTime: "", endTime: "", specialRequest: "" });
        setAvailability(emptyAvailability);
        setSelectionMessage("");
        bookingDirty.reset({ tableId: "", date: "", startTime: "", endTime: "", specialRequest: "", paymentStarted: false });
        setPaymentStep(false);
        setPaymentValue(emptyMockPayment);
        setPaymentError("");
        setError("");
        setBookingOpen(true);
    };

    const closeBooking = () => {
        if (!bookingDirty.confirmDiscard()) return;
        setBookingOpen(false);
        setPaymentStep(false);
        setPaymentValue(emptyMockPayment);
        setForm({ tableId: "", date: "", startTime: "", endTime: "", specialRequest: "" });
        bookingDirty.reset({ tableId: "", date: "", startTime: "", endTime: "", specialRequest: "", paymentStarted: false });
    };

    const reserve = async (event: FormEvent) => {
        event.preventDefault();
        setError("");
        if (availability.loading) return;
        if (!form.tableId) { setError("Choose a table first."); return; }
        const validationError = validateDiningBooking(form.date, form.startTime, form.endTime);
        if (validationError) { setError(validationError); return; }
        setPaymentStep(true);
    };

    const pay = async (result: MockPaymentResult) => {
        if (!form.tableId) return;
        setSaving(true);
        setPaymentError("");
        try {
            await apiPost("/reservations", { ...buildRestaurantReservationPayload(Number(form.tableId), form.date, form.startTime, form.endTime, form.specialRequest), ...mockPaymentPayload(result) });
            setBookingOpen(false);
            setForm({ tableId: "", date: "", startTime: "", endTime: "", specialRequest: "" });
            setPaymentValue(emptyMockPayment);
            bookingDirty.reset({ tableId: "", date: "", startTime: "", endTime: "", specialRequest: "", paymentStarted: false });
            setPaymentSuccess(true);
        } catch (caught) {
            setPaymentError(caught instanceof Error && (caught.message === "Payment failed" || (caught as { status?: number }).status === 402)
                ? "Payment failed. Try another card."
                : caught instanceof Error ? caught.message : "Unable to create reservation");
        } finally { setSaving(false); }
    };

    if (loading) return <div className="customer-state"><LoadingIndicator label="Loading restaurant details…" /></div>;
    if (error && !restaurant) return <div className="customer-state"><div className="alert error" role="alert">{error}</div><Link to="/restaurants" className="restaurant-back-link">Back to restaurants</Link></div>;
    if (!restaurant) return <div className="customer-state">Restaurant not found. <Link to="/restaurants">Return to restaurants</Link></div>;

    const sideImages = gallery.filter((item) => item.media_id !== mainImage?.media_id).slice(0, 2);
    const restaurantCity = getAddressCity(restaurant.address);
    return <div className="restaurant-detail-page">
        <Link to="/home" className="restaurant-back-link">← Back to Home</Link>
        <div className="restaurant-detail-gallery">
            {restaurantLightbox.lightbox}
            {mediaImageOrFallback(mainImage?.url, url => <img className="restaurant-detail-main-image" src={url} alt={restaurant.name} onError={() => mainImage && void refreshExpiredMedia(mainImage.media_id)} {...restaurantLightbox.triggerProps(0)} />, <div className="customer-detail-placeholder restaurant-visual" role="img" aria-label="Restaurant image not available"><span>R</span></div>)}
            <div className="restaurant-detail-side-images">{sideImages.map((item) => <img key={item.media_id} src={item.url} alt={`${restaurant.name} gallery`} onError={() => void refreshExpiredMedia(item.media_id)} {...restaurantLightbox.triggerProps(gallery.indexOf(item))} />)}{Array.from({ length: 2 - sideImages.length }, (_, index) => <div className="customer-detail-placeholder restaurant-visual" aria-hidden="true" key={`empty-${index}`} />)}</div>
        </div>
        <div className="restaurant-detail-heading"><div><p className="eyebrow">RESTAURANT{restaurantCity ? ` · ${restaurantCity}` : ""}</p><h1>{restaurant.name}</h1><p>📍 {restaurant.address}</p>{restaurant.contact_number && <p>{restaurant.contact_number}{restaurant.email ? ` · ${restaurant.email}` : ""}</p>}</div></div>
        {paymentSuccess && <SuccessMessage className="customer-alert">Payment successful (mock). Booking pending approval.</SuccessMessage>}
        {restaurant.description && <p className="restaurant-detail-description">{restaurant.description}</p>}
        {amenitiesError ? <div className="customer-form-note" role="status">Restaurant amenities are unavailable.</div> : amenities.length > 0 && <div className="restaurant-detail-tags" aria-label="Restaurant amenities">{amenities.map((amenity) => <span key={amenity.amenity_id}>{amenity.name}</span>)}</div>}
        {!venueBookable && <div className="customer-form-note">This restaurant is not active and cannot accept reservation requests.</div>}
        <div className="restaurant-detail-content-grid">
            <section className="restaurant-detail-panel"><p className="eyebrow">DINING OPTIONS</p><h2>Plan your visit</h2>{tables.length > 0 ? <div className="option-row"><div><h3>Table reservations</h3><p>{availableTables.length} available of {tables.length} listed</p></div><strong>Choose a table</strong></div> : <p>No tables are listed for this restaurant.</p>}</section>
            <aside className="restaurant-detail-booking-card"><p className="eyebrow">MAKE A RESERVATION</p><h2>Enjoy a table at {restaurant.name}</h2><p>Choose your preferred table, date, and time.</p><button type="button" className="restaurant-detail-book-button" disabled={!venueBookable || !availableTables.length} onClick={openBooking}>Reserve a Table</button>{!availableTables.length && venueBookable && <p>No tables are currently listed as available.</p>}</aside>
        </div>
        {bookingOpen && <div className="booking-overlay" role="presentation" onClick={closeBooking}>
            <section className="booking-modal" role="dialog" aria-modal="true" aria-labelledby="restaurant-booking-title" onClick={(event) => event.stopPropagation()}>
                <button type="button" className="booking-modal-close" aria-label="Close reservation form" onClick={closeBooking}>×</button>
                {paymentStep ? <><button type="button" className="combined-secondary-button" onClick={() => setPaymentStep(false)}>Back</button><MockPaymentStep amount={tableBookingAmount()} value={paymentValue} error={paymentError} onChange={setPaymentValue} onPay={pay} /></> : <>
                    <h2 id="restaurant-booking-title">Reserve a Table</h2>
                    <p className="booking-modal-subtitle">{restaurant.name} · {restaurant.address}</p>
                    <div className="booking-room-preview">
                        {mediaImageOrFallback(mainImage?.url, url => <img src={url} alt={restaurant.name} onError={() => mainImage && void refreshExpiredMedia(mainImage.media_id)} />, <div className="customer-detail-placeholder restaurant-visual booking-room-preview-fallback" aria-hidden="true">R</div>)}
                        <div><h3>{form.tableId ? `Table ${availableTables.find((table) => String(table.table_id) === form.tableId)?.table_number ?? ""}` : "Table reservation"}</h3><p>{form.tableId ? restaurant.name : "Choose a table for your visit."}</p></div>
                    </div>
                    {error && <p className="booking-error" role="alert">{error}</p>}
                    {selectionMessage && <p className="booking-error" role="status">{selectionMessage}</p>}
                    {availability.error && <p className="customer-form-note" role="status">Availability could not be checked. You can still submit; availability is checked again when booking.</p>}
                    <form className="booking-form" onSubmit={reserve}>
                        <label>Table<BookingResourceOptions kind="table" items={availableTables} unavailableIds={availability.unavailableTableIds} value={form.tableId} onChange={(tableId) => { setForm({ ...form, tableId }); setSelectionMessage(""); }} /></label>
                        <div className="booking-form-row"><label>Reservation date<input type="date" min={bookingBounds.today} required value={form.date} onChange={(event) => { setForm({ ...form, date: event.target.value, tableId: "" }); setSelectionMessage(""); }} /></label><label>Reservation time<input type="time" min={getStartTimeMin(form.date, bookingBounds.today, bookingBounds.currentTime)} required value={form.startTime} onChange={(event) => { setForm({ ...form, startTime: event.target.value, tableId: "" }); setSelectionMessage(""); }} /></label></div>
                        <label>End time<input type="time" min={getEndTimeMin(form.startTime)} required value={form.endTime} onChange={(event) => { setForm({ ...form, endTime: event.target.value, tableId: "" }); setSelectionMessage(""); }} /></label>
                        <label>Special Requests (optional)<textarea rows={3} value={form.specialRequest} onChange={(event) => setForm({ ...form, specialRequest: event.target.value })} placeholder="Seating preferences or special occasions" /></label>
                        <button type="submit" className="booking-submit-button" disabled={!availableTables.length || availability.loading || !form.tableId}>Confirm Reservation</button>
                    </form>
                </>}
            </section>
        </div>}
    </div>;
}
