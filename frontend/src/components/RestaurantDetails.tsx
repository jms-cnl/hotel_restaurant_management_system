import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { Link, useLocation, useNavigate, useParams } from "react-router-dom";
import { apiGet, apiPost } from "../api";
import { useAuth } from "../auth";
import { loginRequiredTarget } from "../appAccess";
import { useDirtyForm } from "../dirtyForm";
import { buildRestaurantReservationPayload, isVenueBookable, mergeRoomMedia, refreshMediaOnce, refreshRoomMediaOnce } from "../customerData";
import { getBookingDateTimeBounds, getEndTimeMin, getStartTimeMin, validateDiningBooking } from "../reservationStats";
import { createAvailabilityChecker, emptyAvailability, type AvailabilityResult, type AvailabilityState } from "../combinedAvailability";
import { MockPaymentStep } from "./MockPaymentStep";
import { BookingResourceOptions } from "./BookingResourceOptions";
import { emptyMockPayment, mockPaymentPayload, restaurantPaymentBreakdown, tableBookingAmount, type MockPaymentResult, type MockPaymentValue } from "../mockPayment";
import type { Media, Restaurant, RestaurantTable } from "../types";
import { LoadingIndicator } from "./LoadingIndicator";
import { useConfirmation } from "./ConfirmationDialog";
import { useLightbox } from "./ImageLightbox";
import { BookingField, BookingModalHeader, BookingPreview } from "./BookingModalParts";
import { diningErrorField, type DiningField } from "../bookingFieldErrors";
import { SectionHeading } from "./SectionHeading";
import { BackLink, PhotoHero } from "./PhotoHero";
import { tableCountLabel } from "./HotelRestaurantCard";

type Amenity = { amenity_id: number; name: string };
const primaryMedia = (items: Media[]) => items.find((item) => item.is_primary) ?? items[0];
/** Primary photo first, then the rest in their given order. */
const primaryFirst = (items: Media[]) => { const primary = primaryMedia(items); return primary ? [primary, ...items.filter((item) => item !== primary)] : items; };
const EMPTY_TABLE_REQUEST = { date: "", startTime: "", endTime: "", specialRequest: "", paymentStarted: false };
const sortTablesByNumber = (tables: RestaurantTable[]) => [...tables].sort((a, b) => String(a.table_number).localeCompare(String(b.table_number), undefined, { numeric: true }));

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
    const [tableMedia, setTableMedia] = useState<Record<number, Media[]>>({});
    const [amenities, setAmenities] = useState<Amenity[]>([]);
    const [amenitiesError, setAmenitiesError] = useState(false);
    const [form, setForm] = useState({ tableId: "", date: "", startTime: "", endTime: "", specialRequest: "" });
    const [availability, setAvailability] = useState<AvailabilityState>(emptyAvailability);
    const [selectionMessage, setSelectionMessage] = useState("");
    const [bookingOpen, setBookingOpen] = useState(false);
    const [paymentStep, setPaymentStep] = useState(false);
    const [paymentValue, setPaymentValue] = useState<MockPaymentValue>(emptyMockPayment);
    // Choosing or switching a table alone is not unsaved work; dates, times, the request and payment fields are.
    const bookingDirty = useDirtyForm({ date: form.date, startTime: form.startTime, endTime: form.endTime, specialRequest: form.specialRequest, paymentStarted: Object.values(paymentValue).some(Boolean) });
    const [paymentError, setPaymentError] = useState("");
    const confirmation = useConfirmation();
    const [loading, setLoading] = useState(true);
    const [saving, setSaving] = useState(false);
    const [error, setError] = useState("");
    const attemptedMediaRefreshes = useRef(new Set<number>());
    const attemptedTableMediaRefreshes = useRef(new Set<number>());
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
        setTableMedia({});
        attemptedTableMediaRefreshes.current.clear();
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
        ]).then(async ([restaurantData, tableRows, mediaRows, amenityResult]) => {
            const restaurantTables = tableRows.filter((table) => table.restaurant_id === id);
            const tableMediaEntries = await Promise.all(restaurantTables.map(async (table) =>
                [table.table_id, await apiGet<Media[]>(`/media/table/${table.table_id}`).catch(() => [] as Media[])] as const));
            if (!active) return;
            setRestaurant(restaurantData);
            setTables(restaurantTables);
            setTableMedia(Object.fromEntries(tableMediaEntries));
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
    const gallery = useMemo(() => mainImage ? [mainImage, ...visibleMedia.filter((item) => item.media_id !== mainImage.media_id)] : visibleMedia, [visibleMedia, mainImage]);
    const restaurantLightbox = useLightbox(gallery.map((item, index) => ({ src: item.url, alt: index === 0 && mainImage ? restaurant?.name ?? "Restaurant" : `${restaurant?.name ?? "Restaurant"} gallery` })));
    const refreshExpiredMedia = async (mediaId: number) => {
        const refreshed = await refreshMediaOnce(id, attemptedMediaRefreshes.current, () => apiGet<Media[]>(`/media/restaurant/${id}`));
        if (refreshed) { setMedia(refreshed); setFailedMediaIds(new Set()); }
        else setFailedMediaIds(current => new Set(current).add(mediaId));
    };
    const refreshExpiredTableMedia = async (tableId: number) => {
        const refreshed = await refreshRoomMediaOnce(tableId, attemptedTableMediaRefreshes.current,
            (failedTableId) => apiGet<Media[]>(`/media/table/${failedTableId}`));
        setTableMedia((current) => mergeRoomMedia(current, tableId, refreshed));
    };
    const venueBookable = isVenueBookable(restaurant?.status);
    const availableTables = venueBookable ? tables.filter((table) => table.status.toLowerCase() === "available") : [];
    const bookingBounds = getBookingDateTimeBounds();
    const selectedTable = availableTables.find((table) => String(table.table_id) === form.tableId);
    const selectedTableGallery = selectedTable ? primaryFirst(tableMedia[selectedTable.table_id] ?? []) : [];
    const selectedTableName = selectedTable ? `Table ${selectedTable.table_number}` : "Table";
    const tableLightbox = useLightbox(selectedTableGallery.map((item) => ({ src: item.url, alt: selectedTableName })));
    const errorField = diningErrorField(error);
    const fieldError = (field: DiningField) => errorField === field ? error : undefined;
    const generalError = errorField ? "" : error;

    const openBooking = (table?: RestaurantTable) => {
        if (!user) {
            const target = loginRequiredTarget(location);
            navigate(target.pathname, { state: target.state });
            return;
        }
        setForm({ tableId: table ? String(table.table_id) : "", date: "", startTime: "", endTime: "", specialRequest: "" });
        setAvailability(emptyAvailability);
        setSelectionMessage("");
        bookingDirty.reset(EMPTY_TABLE_REQUEST);
        setPaymentStep(false);
        setPaymentValue(emptyMockPayment);
        setPaymentError("");
        setError("");
        setBookingOpen(true);
    };

    const closeBooking = async () => {
        if (!(await bookingDirty.confirmDiscard())) return;
        setBookingOpen(false);
        setPaymentStep(false);
        setPaymentValue(emptyMockPayment);
        setForm({ tableId: "", date: "", startTime: "", endTime: "", specialRequest: "" });
        bookingDirty.reset(EMPTY_TABLE_REQUEST);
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
            bookingDirty.reset(EMPTY_TABLE_REQUEST);
            confirmation.show({ title: "Booking requested", body: "Payment successful. Booking pending approval.", link: { label: "View my reservations", to: "/reservations" } });
        } catch (caught) {
            setPaymentError(caught instanceof Error && (caught.message === "Payment failed" || (caught as { status?: number }).status === 402)
                ? "Payment failed. Try another card."
                : caught instanceof Error ? caught.message : "Unable to create reservation");
        } finally { setSaving(false); }
    };

    if (loading) return <div className="customer-state"><LoadingIndicator label="Loading restaurant details…" /></div>;
    if (error && !restaurant) return <div className="customer-state"><div className="alert error" role="alert">{error}</div><Link to="/restaurants" className="restaurant-back-link">Back to restaurants</Link></div>;
    if (!restaurant) return <div className="customer-state">Restaurant not found. <Link to="/restaurants">Return to restaurants</Link></div>;

    return <div className="venue-page">
        {restaurantLightbox.lightbox}{tableLightbox.lightbox}
        <BackLink to="/restaurants">All restaurants</BackLink>
        <PhotoHero title={restaurant.name} photo={mainImage?.url} onPhotoError={() => mainImage && void refreshExpiredMedia(mainImage.media_id)}
            description={restaurant.description} address={restaurant.address} phone={restaurant.contact_number} email={restaurant.email}
            onViewPhotos={gallery.length > 1 ? (event) => restaurantLightbox.triggerProps(0).onClick(event) : undefined}
            actions={<button type="button" className="home-hero-primary" disabled={!venueBookable || !availableTables.length} onClick={() => openBooking()}>Reserve a table</button>} />
        {confirmation.dialog}
        {amenitiesError ? <div className="customer-form-note" role="status">Restaurant amenities are unavailable.</div> : amenities.length > 0 && <ul className="venue-amenities" aria-label="Restaurant amenities">{amenities.map((amenity) => <li key={amenity.amenity_id}>{amenity.name}</li>)}</ul>}
        <section className="venue-tables-section" aria-labelledby="restaurant-tables-title">
            <SectionHeading id="restaurant-tables-title" title="Tables" count={tableCountLabel(tables.length)} />
            {!venueBookable && <p className="customer-form-note">This restaurant is not active and cannot accept reservation requests.</p>}
            {tables.length ? <div className="venue-table-grid">{sortTablesByNumber(tables).map((table) => {
                const available = table.status.toLowerCase() === "available";
                const unavailableReason = !venueBookable ? `restaurant ${restaurant.status.toLowerCase()}` : available ? "" : table.status.toLowerCase();
                return <button type="button" key={table.table_id} className="venue-table-button" disabled={Boolean(unavailableReason)}
                    aria-label={`Table ${table.table_number}, seats ${table.capacity}${unavailableReason ? `, ${unavailableReason}` : ""}`} onClick={() => openBooking(table)}>
                    <TableThumbnail table={table} photo={primaryMedia(tableMedia[table.table_id] ?? [])?.url} onPhotoError={() => void refreshExpiredTableMedia(table.table_id)} />
                    <span className="venue-table-text"><span>Table {table.table_number}</span><small>Seats {table.capacity}</small></span>
                </button>;
            })}</div> : <div className="customer-empty-state">No tables are listed for this restaurant.</div>}
        </section>
        {bookingOpen && <div className="booking-overlay" role="presentation" onClick={closeBooking}>
            <section className="booking-modal" role="dialog" aria-modal="true" aria-labelledby="restaurant-booking-title" onClick={(event) => event.stopPropagation()}>
                <BookingModalHeader titleId="restaurant-booking-title" title="Reserve a table" venue={restaurant.name} address={restaurant.address} onClose={closeBooking} closeLabel="Close reservation form" />
                {paymentStep ? <MockPaymentStep breakdown={restaurantPaymentBreakdown()} value={paymentValue} error={paymentError} onChange={setPaymentValue} onPay={pay} onBack={() => setPaymentStep(false)} headingLevel={3} /> : <>
                    {selectedTable && selectedTableGallery.length ? <BookingPreview key={`table-${selectedTable.table_id}`} photo={selectedTableGallery[0].url} alt={selectedTableName} photoCount={selectedTableGallery.length} viewLabel={`View photos of ${selectedTableName}`}
                        onView={(event) => tableLightbox.triggerProps(0).onClick(event)} onPhotoError={() => void refreshExpiredTableMedia(selectedTable.table_id)}
                        fallback={null} title={selectedTableName} lines={[`Seats ${selectedTable.capacity}`]}
                        amount={`Deposit ₱${tableBookingAmount().toLocaleString("en-PH")}`} /> : <BookingPreview key="restaurant" photo={mainImage?.url} alt={restaurant.name} photoCount={gallery.length} viewLabel={`View photos of ${restaurant.name}`}
                        onView={(event) => restaurantLightbox.triggerProps(0).onClick(event)} onPhotoError={() => mainImage && void refreshExpiredMedia(mainImage.media_id)}
                        fallback={<div className="customer-detail-placeholder restaurant-visual booking-room-preview-fallback" aria-hidden="true">R</div>}
                        title={selectedTable ? `Table ${selectedTable.table_number}` : "Table reservation"}
                        lines={[selectedTable ? `Seats ${selectedTable.capacity}` : "Choose a table for your visit."]}
                        amount={`Deposit ₱${tableBookingAmount().toLocaleString("en-PH")}`} />}
                    {generalError && <p className="booking-error" role="alert">{generalError}</p>}
                    {availability.error && <p className="customer-form-note" role="status">Availability could not be checked. You can still submit; availability is checked again when booking.</p>}
                    <form className="booking-form" onSubmit={reserve}>
                        <BookingField label="Table" error={fieldError("table")} note={selectionMessage && <p className="booking-error" role="status">{selectionMessage}</p>}>
                            {(props) => <BookingResourceOptions {...props} kind="table" items={availableTables} unavailableIds={availability.unavailableTableIds} value={form.tableId} onChange={(tableId) => { setForm({ ...form, tableId }); setSelectionMessage(""); }} />}
                        </BookingField>
                        <div className="booking-form-row booking-form-row-3">
                            <BookingField label="Date" error={fieldError("date")}>{(props) => <input {...props} type="date" min={bookingBounds.today} required value={form.date} onChange={(event) => setForm({ ...form, date: event.target.value })} />}</BookingField>
                            <BookingField label="Start time" error={fieldError("startTime")}>{(props) => <input {...props} type="time" min={getStartTimeMin(form.date, bookingBounds.today, bookingBounds.currentTime)} required value={form.startTime} onChange={(event) => setForm({ ...form, startTime: event.target.value })} />}</BookingField>
                            <BookingField label="End time" error={fieldError("endTime")}>{(props) => <input {...props} type="time" min={getEndTimeMin(form.startTime)} required value={form.endTime} onChange={(event) => setForm({ ...form, endTime: event.target.value })} />}</BookingField>
                        </div>
                        <BookingField label="Special requests (optional)">{(props) => <textarea {...props} rows={3} value={form.specialRequest} onChange={(event) => setForm({ ...form, specialRequest: event.target.value })} placeholder="Seating preference or an occasion we should know about" />}</BookingField>
                        <button type="submit" className="booking-submit-button" disabled={!availableTables.length || availability.loading || !form.tableId}>Continue to payment</button>
                    </form>
                </>}
            </section>
        </div>}
    </div>;
}

/** Small photo above the table name; a navy tile with the table number when the table has no photo. */
function TableThumbnail({ table, photo, onPhotoError }: { table: RestaurantTable; photo?: string; onPhotoError: () => void }) {
    return <span className="venue-table-photo">
        {photo ? <img src={photo} alt="" onError={onPhotoError} /> : <span className="venue-table-photo-fallback" aria-hidden="true">{table.table_number}</span>}
    </span>;
}
