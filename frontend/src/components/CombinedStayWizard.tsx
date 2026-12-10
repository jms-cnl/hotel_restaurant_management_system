import { useEffect, useRef, useState, type FormEvent } from "react";
import { apiGet, apiPost } from "../api";
import { canCreateReservations } from "../appAccess";
import { buildCombinedBookingPayload } from "../customerData";
import { shouldSubmitCombinedBooking } from "../combinedWizardSteps";
import { getBookingDateTimeBounds, getCheckOutMin, getDiningDateBounds, getEndTimeMin, getStartTimeMin, validateCombinedBookingDates, validateHotelBookingDates } from "../reservationStats";
import type { RestaurantTable, Room, User } from "../types";
import { createAvailabilityChecker, emptyAvailability, resolveAvailability, type AvailabilityResult, type AvailabilityState } from "../combinedAvailability";
import { useDirtyForm } from "../dirtyForm";
import { LoadingIndicator } from "./LoadingIndicator";
import { SuccessMessage } from "./SuccessMessage";

type WizardForm = {
    room_id: string;
    check_in_date: string;
    check_out_date: string;
    table_id: string;
    reservation_date: string;
    start_time: string;
    end_time: string;
};
const initialWizardForm: WizardForm = { room_id: "", check_in_date: "", check_out_date: "", table_id: "", reservation_date: "", start_time: "", end_time: "" };

type CombinedStayDiningStepProps = {
    restaurantIds: number[];
    tables: RestaurantTable[];
    selectedRestaurantId: string;
    form: WizardForm;
    bookingBounds: ReturnType<typeof getBookingDateTimeBounds>;
    diningDateBounds: ReturnType<typeof getDiningDateBounds>;
    onFormChange: (form: WizardForm) => void;
    onRestaurantChange: (restaurantId: string) => void;
};

export function CombinedStayDiningStep({ restaurantIds, tables, selectedRestaurantId, form, bookingBounds, diningDateBounds, onFormChange, onRestaurantChange, unavailableTableIds = [] }: CombinedStayDiningStepProps & { unavailableTableIds?: number[] }) {
    const restaurantTables = tables.filter(table => String(table.restaurant_id) === selectedRestaurantId);
    return <>
        <p className="eyebrow">CHOOSE YOUR RESTAURANT</p>
        <div className={`combined-hotel-grid${restaurantIds.length === 1 ? " single-choice" : ""}`}>{restaurantIds.map(restaurantId => { const restaurant = tables.find(table => table.restaurant_id === restaurantId)?.restaurant; return <button type="button" key={restaurantId} className={`combined-hotel-card ${selectedRestaurantId === String(restaurantId) ? "selected" : ""}`} onClick={() => onRestaurantChange(String(restaurantId))} aria-pressed={selectedRestaurantId === String(restaurantId)}><span className="combined-card-copy"><strong>{restaurant?.name ?? `Restaurant #${restaurantId}`}</strong><small>{restaurant?.address ?? ""}</small></span></button>; })}</div>
        <p className="eyebrow combined-section-label">SELECT A TABLE</p>
        <div className="combined-room-list">{restaurantTables.map(table => { const unavailable = unavailableTableIds.includes(table.table_id); return <label key={table.table_id} className={`combined-room-option combined-table-option ${form.table_id === String(table.table_id) ? "selected" : ""}`}><input type="radio" name="table" value={table.table_id} checked={form.table_id === String(table.table_id)} disabled={unavailable} onChange={() => onFormChange({ ...form, table_id: String(table.table_id) })} /><span className="combined-room-copy"><strong>Table {table.table_number}</strong><small>{unavailable ? "Booked for this time" : `${table.status} · Capacity ${table.capacity}`}</small></span></label>; })}</div>
        <div className="combined-fields"><p className="eyebrow">DINING DETAILS</p><div className="combined-field-grid dining-field-grid"><label>Dining date<input type="date" min={diningDateBounds.min} max={diningDateBounds.max} value={form.reservation_date} onChange={event => onFormChange({ ...form, reservation_date: event.target.value })} required /></label><div className="combined-staff-time-fields"><label>Preferred time<input type="time" min={getStartTimeMin(form.reservation_date, bookingBounds.today, bookingBounds.currentTime)} value={form.start_time} onChange={event => onFormChange({ ...form, start_time: event.target.value })} required /></label><label>End time<input type="time" min={getEndTimeMin(form.start_time)} value={form.end_time} onChange={event => onFormChange({ ...form, end_time: event.target.value })} required /></label></div></div></div>
    </>;
}

export const getWizardStepError = (step: number, form: WizardForm, requiresGuest = false, guestId?: string, now = new Date()) => {
    if (requiresGuest && step === 1 && !guestId) return "Choose a guest before continuing.";
    const formStep = step - Number(requiresGuest);
    if (formStep === 1) {
        if (!form.room_id) return "Choose a room.";
        return validateHotelBookingDates(form.check_in_date, form.check_out_date, now);
    }
    if (formStep === 2) {
        if (!form.table_id) return "Choose a table.";
        return validateCombinedBookingDates(form.check_in_date, form.check_out_date, form.reservation_date, form.start_time, form.end_time, now);
    }
    return "";
};

export const buildCombinedWizardBookingPayload = (form: WizardForm, guestId?: string) => buildCombinedBookingPayload({
    ...(guestId ? { userId: guestId } : {}), roomId: Number(form.room_id), checkIn: form.check_in_date, checkOut: form.check_out_date,
    tableId: Number(form.table_id), date: form.reservation_date, startTime: form.start_time, endTime: form.end_time,
});

export function CombinedStayReview({ hotelName, roomType, roomNumber, checkIn, checkOut, pricePerNight, restaurantName, tableNumber, diningDate, startTime, endTime, guestName, guestEmail }: {
    hotelName: string;
    roomType?: string;
    roomNumber?: string;
    checkIn: string;
    checkOut: string;
    pricePerNight?: number;
    restaurantName: string;
    tableNumber?: string;
    diningDate: string;
    startTime: string;
    endTime: string;
    guestName?: string;
    guestEmail?: string;
}) {
    const nights = Math.max(0, (Date.parse(`${checkOut}T00:00:00Z`) - Date.parse(`${checkIn}T00:00:00Z`)) / 86_400_000);
    const rate = pricePerNight === undefined ? undefined : Number(pricePerNight);
    return <><p className="eyebrow">CHECK YOUR SELECTIONS</p><h2 className="combined-review-title">Review Your Complete Stay</h2>{guestName && <div className="combined-review-card"><h3>Guest</h3><p>{guestName}</p>{guestEmail && <p>{guestEmail}</p>}</div>}<div className="combined-review-card"><h3>Hotel &amp; Room</h3><p>{hotelName}</p><p>{roomType} · Room {roomNumber}</p><p>{checkIn} → {checkOut}</p>{rate !== undefined && <><p>{nights} {nights === 1 ? "night" : "nights"} × ₱{rate.toLocaleString("en-PH")}/night</p><strong>₱{(nights * rate).toLocaleString("en-PH")} total</strong></>}</div><div className="combined-review-card"><h3>Dining Reservation</h3><p>{restaurantName}</p><p>Table {tableNumber}</p><p>{diningDate} · {startTime}–{endTime}</p></div></>;
}

export function CombinedStayWizard({ user, onCreated }: { user: User | null; onCreated: () => void }) {
    const isStaff = user?.role?.role_name === "Staff";
    const [rooms, setRooms] = useState<Room[]>([]); const [tables, setTables] = useState<RestaurantTable[]>([]); const [error, setError] = useState(""); const [message, setMessage] = useState(""); const [step, setStep] = useState(1); const [inventoryLoading, setInventoryLoading] = useState(true); const [selectedHotelId, setSelectedHotelId] = useState(""); const [selectedRestaurantId, setSelectedRestaurantId] = useState(""); const [form, setForm] = useState({ room_id: "", check_in_date: "", check_out_date: "", table_id: "", reservation_date: "", start_time: "", end_time: "" });
    const [guestQuery, setGuestQuery] = useState(""); const [guests, setGuests] = useState<Array<{ id: string; full_name: string; email: string }>>([]); const [selectedGuest, setSelectedGuest] = useState<{ id: string; full_name: string; email: string } | null>(null);
    const dirtyValues = { form, selectedHotelId, selectedRestaurantId, guestQuery, guestId: selectedGuest?.id ?? "" };
    const bookingDirty = useDirtyForm(dirtyValues);
    const checker = useRef(createAvailabilityChecker(apiGet<AvailabilityResult>)); const [availability, setAvailability] = useState<AvailabilityState>(emptyAvailability); const [selectionMessage, setSelectionMessage] = useState("");
    useEffect(() => { Promise.all([apiGet<Room[]>("/rooms"), apiGet<RestaurantTable[]>("/tables")]).then(([roomData, tableData]) => { setRooms(roomData); setTables(tableData); if (roomData[0]) setSelectedHotelId(String(roomData[0].hotel_id)); if (tableData[0]) setSelectedRestaurantId(String(tableData[0].restaurant_id)); }).catch(e => setError(e instanceof Error ? e.message : "Unable to load rooms and tables")).finally(() => setInventoryLoading(false)); }, []);
    useEffect(() => { if (!inventoryLoading) bookingDirty.reset({ form: initialWizardForm, selectedHotelId, selectedRestaurantId, guestQuery: "", guestId: "" }); }, [inventoryLoading]);
    useEffect(() => {
        if (!isStaff) return;
        let current = true;
        apiGet<Array<{ id: string; full_name: string; email: string }>>(`/staff/customers?q=${encodeURIComponent(guestQuery)}`)
            .then(results => { if (current) setGuests(results); })
            .catch(e => { if (current) setError(e instanceof Error ? e.message : "Unable to search customers"); });
        return () => { current = false; };
    }, [isStaff, guestQuery]);
    useEffect(() => {
        let current = true;
        setAvailability(state => ({ ...state, loading: !!(form.check_in_date && form.check_out_date || form.reservation_date && form.start_time && form.end_time), error: "" }));
        checker.current.check(form).then(result => {
            if (!current) return;
            setAvailability(result);
            const room = resolveAvailability({ selectedId: form.room_id, kind: "room", result }); const table = resolveAvailability({ selectedId: form.table_id, kind: "table", result });
            if (room.selectionMessage || table.selectionMessage) { setForm(value => ({ ...value, room_id: room.selectedId, table_id: table.selectedId })); setSelectionMessage(room.selectionMessage || table.selectionMessage); }
        });
        return () => { current = false; };
    }, [form.check_in_date, form.check_out_date, form.reservation_date, form.start_time, form.end_time]);
    const roomStep = Number(isStaff) + 1; const restaurantStep = roomStep + 1; const reviewStep = restaurantStep + 1; const lastStep = isStaff ? reviewStep : 3;
    const bookingBounds = getBookingDateTimeBounds();
    const diningDateBounds = getDiningDateBounds(form.check_in_date, form.check_out_date, bookingBounds.today);
    const submit = async (event: FormEvent) => {
        event.preventDefault(); if (!shouldSubmitCombinedBooking("submit", String(step), String(reviewStep)) || (isStaff && !selectedGuest)) return; setError(""); setMessage("");
        const validationError = validateCombinedBookingDates(form.check_in_date, form.check_out_date, form.reservation_date, form.start_time, form.end_time);
        if (validationError) { setError(validationError); return; }
        try { await apiPost("/combined-bookings/hotel-restaurant", buildCombinedWizardBookingPayload(form, isStaff ? selectedGuest?.id : undefined)); setMessage("Combined booking created"); bookingDirty.reset(dirtyValues); onCreated(); setStep(1); } catch (e) { setError(e instanceof Error ? e.message : "Combined booking failed"); }
    };
    const hotelIds = Array.from(new Set(rooms.map(room => room.hotel_id)));
    const restaurantIds = Array.from(new Set(tables.map(table => table.restaurant_id)));
    const hotelRooms = rooms.filter(room => String(room.hotel_id) === selectedHotelId);
    const selectedRoom = rooms.find(room => String(room.room_id) === form.room_id);
    const selectedTable = tables.find(table => String(table.table_id) === form.table_id);
    const selectedHotel = selectedRoom?.hotel;
    const selectedRestaurant = selectedTable?.restaurant;
    const advance = () => {
        setError("");
        const validationError = getWizardStepError(step, form, isStaff, selectedGuest?.id);
        if (validationError) { setError(validationError); return; }
        if (availability.loading || (step === roomStep && availability.unavailableRoomIds.includes(Number(form.room_id))) || (step === restaurantStep && availability.unavailableTableIds.includes(Number(form.table_id)))) return;
        setStep(value => Math.min(lastStep, value + 1));
    };
    return <section className={`combined-wizard${isStaff ? " staff-combined-wizard" : ""}`}>
        <div className="combined-wizard-container">
            <header className="combined-wizard-header"><p className="eyebrow">YOUR COMPLETE GETAWAY</p><h1>Plan Your Complete Stay</h1><p>Select a room, then choose a table and dining time.</p></header>
            {message && <SuccessMessage as="p">{message}</SuccessMessage>}{error && <p className="combined-error" role="alert">{error}</p>}
            {availability.loading && <p role="status">Checking availability…</p>}{availability.error && <p className="customer-form-note" role="status">{availability.error}</p>}{selectionMessage && <p className="customer-form-note" role="status">{selectionMessage}</p>}
            {inventoryLoading && <LoadingIndicator label="Loading rooms and tables…" />}
            <div className={`combined-steps${isStaff ? " four-step" : ""}`}>{[...(isStaff ? [{ number: 1, label: "Guest" }] : []), { number: roomStep, label: "Hotel & Room" }, { number: restaurantStep, label: "Restaurant" }, { number: reviewStep, label: "Review" }].map(item => <div key={item.number} className={`combined-step ${step === item.number ? "active" : ""} ${step > item.number ? "completed" : ""}`}><span>{step > item.number ? "✓" : item.number}</span><small>{item.label}</small></div>)}</div>
            <form className="combined-wizard-form" onSubmit={submit}>
                {isStaff && step === 1 && <section className="combined-fields"><p className="eyebrow">CHOOSE A GUEST</p><label>Guest<input type="search" value={guestQuery} onChange={event => setGuestQuery(event.target.value)} placeholder="Search customers by name or email" required={!selectedGuest} /></label>{selectedGuest && <p>Selected: {selectedGuest.full_name} · {selectedGuest.email}</p>}<div className="combined-room-list">{guests.map(guest => <button type="button" key={guest.id} className="combined-room-option" aria-pressed={selectedGuest?.id === guest.id} onClick={() => setSelectedGuest(guest)}><strong>{guest.full_name}</strong><small>{guest.email}</small></button>)}</div></section>}
                {step === roomStep && <>
                    <p className="eyebrow">CHOOSE YOUR HOTEL</p>
                    <div className={`combined-hotel-grid${hotelIds.length === 1 ? " single-choice" : ""}`}>{hotelIds.map(hotelId => { const hotel = rooms.find(room => room.hotel_id === hotelId)?.hotel; return <button type="button" key={hotelId} className={`combined-hotel-card ${selectedHotelId === String(hotelId) ? "selected" : ""}`} onClick={() => { setSelectedHotelId(String(hotelId)); setForm({ ...form, room_id: "" }); }} aria-pressed={selectedHotelId === String(hotelId)}><span className="combined-card-copy"><strong>{hotel?.name ?? `Hotel #${hotelId}`}</strong><small>{hotel?.address ?? ""}</small></span></button>; })}</div>
                    <p className="eyebrow combined-section-label">SELECT A ROOM</p>
                    <div className="combined-room-list">{hotelRooms.map(room => { const unavailable = availability.unavailableRoomIds.includes(room.room_id); return <label key={room.room_id} className={`combined-room-option ${form.room_id === String(room.room_id) ? "selected" : ""}`}><input type="radio" name="room" value={room.room_id} checked={form.room_id === String(room.room_id)} disabled={unavailable} onChange={() => setForm({ ...form, room_id: String(room.room_id) })} /><span className="combined-room-copy"><strong>{room.room_type} · Room {room.room_number}</strong><small>{unavailable ? "Booked for these dates" : `${room.status} · Capacity ${room.capacity}`}</small></span><strong className="combined-room-price">₱{Number(room.price_per_night).toLocaleString("en-PH")}<small>/ night</small></strong></label>; })}</div>
                    <div className="combined-fields"><p className="eyebrow">DATES</p><div className="combined-field-grid"><label>Check-in<input type="date" min={bookingBounds.today} value={form.check_in_date} onChange={event => setForm({ ...form, check_in_date: event.target.value })} required /></label><label>Check-out<input type="date" min={getCheckOutMin(form.check_in_date, bookingBounds.today)} value={form.check_out_date} onChange={event => setForm({ ...form, check_out_date: event.target.value })} required /></label></div></div>
                </>}
                {step === restaurantStep && <CombinedStayDiningStep restaurantIds={restaurantIds} tables={tables} selectedRestaurantId={selectedRestaurantId} form={form} bookingBounds={bookingBounds} diningDateBounds={diningDateBounds} unavailableTableIds={availability.unavailableTableIds} onFormChange={setForm} onRestaurantChange={restaurantId => { setSelectedRestaurantId(restaurantId); setForm({ ...form, table_id: "" }); }} />}
                {step === reviewStep && <CombinedStayReview hotelName={selectedHotel?.name ?? (selectedRoom ? `Hotel #${selectedRoom.hotel_id}` : "—")} roomType={selectedRoom?.room_type} roomNumber={selectedRoom?.room_number} checkIn={form.check_in_date} checkOut={form.check_out_date} pricePerNight={selectedRoom?.price_per_night} restaurantName={selectedRestaurant?.name ?? (selectedTable ? `Restaurant #${selectedTable.restaurant_id}` : "—")} tableNumber={selectedTable?.table_number} diningDate={form.reservation_date} startTime={form.start_time} endTime={form.end_time} guestName={selectedGuest?.full_name} guestEmail={selectedGuest?.email} />}
                <div className="combined-form-actions">{step > 1 && <button type="button" className="combined-secondary-button" onClick={() => { setError(""); setStep(value => value - 1); }}>Back</button>}{step < lastStep ? <button key="continue" type="button" className="combined-primary-button" disabled={availability.loading && (step === roomStep || step === restaurantStep)} onClick={advance}>Continue</button> : <button key="submit" type="submit" className="combined-primary-button" disabled={!canCreateReservations(user) || (isStaff && !selectedGuest)}>Create Combined Booking</button>}</div>
            </form>
        </div>
    </section>;
}
