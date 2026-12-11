import { useEffect, useRef, useState, type FormEvent } from "react";
import { apiGet, apiPost } from "../api";
import { canCreateReservations } from "../appAccess";
import { buildCombinedBookingPayload } from "../customerData";
import { shouldSubmitCombinedBooking } from "../combinedWizardSteps";
import { getBookingDateTimeBounds, getCheckOutMin, getDiningDateBounds, getEndTimeMin, getStartTimeMin, validateCombinedBookingDates, validateHotelBookingDates, validateHotelCheckTimes } from "../reservationStats";
import { STANDARD_CHECK_IN_TIME, STANDARD_CHECK_OUT_TIME, withCheckTime } from "../bookingTime";
import type { RestaurantTable, Room, User } from "../types";
import { SENIOR_PWD_CHECKBOX_LABEL } from "../mockPayment";
import { createAvailabilityChecker, emptyAvailability, resolveAvailability, type AvailabilityResult, type AvailabilityState } from "../combinedAvailability";
import { useDirtyForm } from "../dirtyForm";
import { LoadingIndicator } from "./LoadingIndicator";
import { BookingModal } from "./BookingModalParts";

type Guest = { id: string; full_name: string; email: string };

const GuestCheck = () => <svg className="guest-card-check" viewBox="0 0 20 20" width="20" height="20" aria-hidden="true" focusable="false"><circle cx="10" cy="10" r="9" fill="currentColor" /><path d="m6 10.4 2.6 2.6L14 7.6" fill="none" stroke="var(--guest-check-mark, #111827)" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" /></svg>;

/** A guest as a selectable card: name and email; the chosen one gets a check and a gold border. */
function GuestCard({ guest, selected, onSelect }: { guest: Guest; selected: boolean; onSelect?: () => void }) {
    const content = <><span className="guest-card-text"><strong>{guest.full_name || guest.email}</strong><small>{guest.email}</small></span>{selected && <GuestCheck />}</>;
    return onSelect ? <button type="button" className={`guest-card${selected ? " selected" : ""}`} aria-pressed={selected} onClick={onSelect}>{content}</button>
        : <div className={`guest-card${selected ? " selected" : ""}`}>{content}</div>;
}

type WizardForm = {
    room_id: string;
    check_in_date: string;
    check_out_date: string;
    /** H119 room time in / time out, prefilled 14:00 / 12:00. */
    check_in_time: string;
    check_out_time: string;
    table_id: string;
    reservation_date: string;
    start_time: string;
    end_time: string;
};
const initialWizardForm: WizardForm = { room_id: "", check_in_date: "", check_out_date: "", check_in_time: STANDARD_CHECK_IN_TIME, check_out_time: STANDARD_CHECK_OUT_TIME, table_id: "", reservation_date: "", start_time: "", end_time: "" };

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
        <h3 className="wizard-section-title">Choose your restaurant</h3>
        <div className={`combined-hotel-grid${restaurantIds.length === 1 ? " single-choice" : ""}`}>{restaurantIds.map(restaurantId => { const restaurant = tables.find(table => table.restaurant_id === restaurantId)?.restaurant; return <button type="button" key={restaurantId} className={`combined-hotel-card ${selectedRestaurantId === String(restaurantId) ? "selected" : ""}`} onClick={() => onRestaurantChange(String(restaurantId))} aria-pressed={selectedRestaurantId === String(restaurantId)}><span className="combined-card-copy"><strong>{restaurant?.name ?? `Restaurant #${restaurantId}`}</strong><small>{restaurant?.address ?? ""}</small></span></button>; })}</div>
        <h3 className="wizard-section-title combined-section-label">Select a table</h3>
        <div className="combined-room-list">{restaurantTables.map(table => { const unavailable = unavailableTableIds.includes(table.table_id); return <label key={table.table_id} className={`combined-room-option combined-table-option ${form.table_id === String(table.table_id) ? "selected" : ""}`}><input type="radio" name="table" value={table.table_id} checked={form.table_id === String(table.table_id)} disabled={unavailable} onChange={() => onFormChange({ ...form, table_id: String(table.table_id) })} /><span className="combined-room-copy"><strong>Table {table.table_number}</strong><small>{unavailable ? "Booked for this time" : `${table.status}, seats ${table.capacity}`}</small></span></label>; })}</div>
        <div className="combined-fields"><h3 className="wizard-section-title">Dining details</h3><div className="combined-field-grid dining-field-grid"><label>Dining date<input type="date" min={diningDateBounds.min} max={diningDateBounds.max} value={form.reservation_date} onChange={event => onFormChange({ ...form, reservation_date: event.target.value })} required /></label><div className="combined-staff-time-fields"><label>Preferred time<input type="time" min={getStartTimeMin(form.reservation_date, bookingBounds.today, bookingBounds.currentTime)} value={form.start_time} onChange={event => onFormChange({ ...form, start_time: event.target.value })} required /></label><label>End time<input type="time" min={getEndTimeMin(form.start_time)} value={form.end_time} onChange={event => onFormChange({ ...form, end_time: event.target.value })} required /></label></div></div></div>
    </>;
}

export const getWizardStepError = (step: number, form: WizardForm, requiresGuest = false, guestId?: string, now = new Date()) => {
    if (requiresGuest && step === 1 && !guestId) return "Choose a guest before continuing.";
    const formStep = step - Number(requiresGuest);
    if (formStep === 1) {
        if (!form.room_id) return "Choose a room.";
        return validateHotelBookingDates(form.check_in_date, form.check_out_date, now) || validateHotelCheckTimes(form.check_in_date, form.check_in_time, form.check_out_time, now);
    }
    if (formStep === 2) {
        if (!form.table_id) return "Choose a table.";
        return validateCombinedBookingDates(form.check_in_date, form.check_out_date, form.reservation_date, form.start_time, form.end_time, now);
    }
    return "";
};

export const buildCombinedWizardBookingPayload = (form: WizardForm, guestId?: string, seniorPwd = false) => buildCombinedBookingPayload({
    ...(guestId ? { userId: guestId } : {}), roomId: Number(form.room_id), checkIn: form.check_in_date, checkOut: form.check_out_date,
    checkInTime: form.check_in_time, checkOutTime: form.check_out_time,
    tableId: Number(form.table_id), date: form.reservation_date, startTime: form.start_time, endTime: form.end_time, seniorPwd,
});

export function CombinedStayReview({ hotelName, roomType, roomNumber, checkIn, checkOut, checkInTime, checkOutTime, pricePerNight, restaurantName, tableNumber, diningDate, startTime, endTime, guestName, guestEmail }: {
    hotelName: string;
    roomType?: string;
    roomNumber?: string;
    checkIn: string;
    checkOut: string;
    checkInTime?: string | null;
    checkOutTime?: string | null;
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
    return <><h2 className="combined-review-title">Review your complete stay</h2>{guestName && <div className="combined-review-card"><h3>Guest</h3><p>{guestName}</p>{guestEmail && <p>{guestEmail}</p>}</div>}<div className="combined-review-card"><h3>Hotel and room</h3><p>{hotelName}</p><p>{roomType}, room {roomNumber}</p><p>{withCheckTime(checkIn, checkInTime)} → {withCheckTime(checkOut, checkOutTime)}</p>{rate !== undefined && <><p>{nights} {nights === 1 ? "night" : "nights"} × ₱{rate.toLocaleString("en-PH")}/night</p><strong>₱{(nights * rate).toLocaleString("en-PH")} total</strong></>}</div><div className="combined-review-card"><h3>Dining reservation</h3><p>{restaurantName}</p><p>Table {tableNumber}</p><p>{diningDate}, {startTime}–{endTime}</p></div></>;
}

/** Staff "Plan a combined stay" in the booking-modal look; closing with unsaved choices asks first. */
export function CombinedStayWizardModal({ user, onCreated, onClose }: { user: User | null; onCreated: () => void; onClose: () => void }) {
    return <CombinedStayWizard user={user} onCreated={onCreated} onClose={onClose} />;
}

export function CombinedStayWizard({ user, onCreated, onClose }: { user: User | null; onCreated: () => void; onClose?: () => void }) {
    const isStaff = user?.role?.role_name === "Staff";
    const [rooms, setRooms] = useState<Room[]>([]); const [tables, setTables] = useState<RestaurantTable[]>([]); const [error, setError] = useState(""); const [step, setStep] = useState(1); const [inventoryLoading, setInventoryLoading] = useState(true); const [selectedHotelId, setSelectedHotelId] = useState(""); const [selectedRestaurantId, setSelectedRestaurantId] = useState(""); const [form, setForm] = useState<WizardForm>(initialWizardForm);
    const [seniorPwd, setSeniorPwd] = useState(false);
    const [guestQuery, setGuestQuery] = useState(""); const [guests, setGuests] = useState<Guest[]>([]); const [selectedGuest, setSelectedGuest] = useState<Guest | null>(null);
    // The first hotel and restaurant are picked for the user once rooms and tables load: those defaults are not unsaved work.
    const defaultHotelId = rooms[0] ? String(rooms[0].hotel_id) : "";
    const defaultRestaurantId = tables[0] ? String(tables[0].restaurant_id) : "";
    const dirtyValues = { form, selectedHotelId: selectedHotelId === defaultHotelId ? "" : selectedHotelId, selectedRestaurantId: selectedRestaurantId === defaultRestaurantId ? "" : selectedRestaurantId, guestQuery, guestId: selectedGuest?.id ?? "", seniorPwd };
    const bookingDirty = useDirtyForm(dirtyValues);
    const checker = useRef(createAvailabilityChecker(apiGet<AvailabilityResult>)); const [availability, setAvailability] = useState<AvailabilityState>(emptyAvailability); const [selectionMessage, setSelectionMessage] = useState("");
    useEffect(() => { Promise.all([apiGet<Room[]>("/rooms"), apiGet<RestaurantTable[]>("/tables")]).then(([roomData, tableData]) => { setRooms(roomData); setTables(tableData); if (roomData[0]) setSelectedHotelId(String(roomData[0].hotel_id)); if (tableData[0]) setSelectedRestaurantId(String(tableData[0].restaurant_id)); }).catch(e => setError(e instanceof Error ? e.message : "Unable to load rooms and tables")).finally(() => setInventoryLoading(false)); }, []);
    useEffect(() => {
        if (!isStaff) return;
        let current = true;
        apiGet<Guest[]>(`/staff/customers?q=${encodeURIComponent(guestQuery)}`)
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
        event.preventDefault(); if (!shouldSubmitCombinedBooking("submit", String(step), String(reviewStep)) || (isStaff && !selectedGuest)) return; setError("");
        const validationError = validateCombinedBookingDates(form.check_in_date, form.check_out_date, form.reservation_date, form.start_time, form.end_time) || validateHotelCheckTimes(form.check_in_date, form.check_in_time, form.check_out_time);
        if (validationError) { setError(validationError); return; }
        try { await apiPost("/combined-bookings/hotel-restaurant", buildCombinedWizardBookingPayload(form, isStaff ? selectedGuest?.id : undefined, seniorPwd)); bookingDirty.reset(dirtyValues); onCreated(); setStep(1); } catch (e) { setError(e instanceof Error ? e.message : "Combined booking failed"); }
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
    const requestClose = async () => { if (onClose && await bookingDirty.confirmDiscard()) onClose(); };
    const body = <>
            {error && <p className="combined-error" role="alert">{error}</p>}
            {availability.loading && <p role="status">Checking availability…</p>}{availability.error && <p className="customer-form-note" role="status">{availability.error}</p>}{selectionMessage && <p className="customer-form-note" role="status">{selectionMessage}</p>}
            {inventoryLoading && <LoadingIndicator label="Loading rooms and tables…" />}
            <ol className={`combined-steps wizard-steps${isStaff ? " four-step" : ""}`} aria-label="Steps">{[...(isStaff ? [{ number: 1, label: "Guest" }] : []), { number: roomStep, label: "Room" }, { number: restaurantStep, label: "Table" }, { number: reviewStep, label: "Review" }].map(item => <li key={item.number} className={`combined-step ${step === item.number ? "active" : ""} ${step > item.number ? "completed" : ""}`} aria-current={step === item.number ? "step" : undefined}><span aria-hidden="true">{step > item.number ? "✓" : item.number}</span><small>{item.label}</small></li>)}</ol>
            <form className="combined-wizard-form" onSubmit={submit}>
                {isStaff && step === 1 && <section className="combined-fields guest-step" aria-labelledby="guest-step-title"><h3 className="wizard-section-title" id="guest-step-title">Choose a guest</h3>
                    {selectedGuest ? <div className="guest-selected"><GuestCard guest={selectedGuest} selected /><button type="button" className="booking-secondary-button guest-change-button" onClick={() => setSelectedGuest(null)}>Change guest</button></div> : <>
                        <div className="booking-field"><label htmlFor="guest-search">Search guests</label><input id="guest-search" type="search" value={guestQuery} onChange={event => setGuestQuery(event.target.value)} placeholder="Name or email" /></div>
                        {guests.length ? <div className="guest-results" role="group" aria-label="Matching guests">{guests.map(guest => <GuestCard key={guest.id} guest={guest} selected={false} onSelect={() => { setSelectedGuest(guest); setError(""); }} />)}</div> : <p className="customer-form-note">No guests match this search.</p>}
                    </>}
                </section>}
                {step === roomStep && <>
                    <h3 className="wizard-section-title">Choose your hotel</h3>
                    <div className={`combined-hotel-grid${hotelIds.length === 1 ? " single-choice" : ""}`}>{hotelIds.map(hotelId => { const hotel = rooms.find(room => room.hotel_id === hotelId)?.hotel; return <button type="button" key={hotelId} className={`combined-hotel-card ${selectedHotelId === String(hotelId) ? "selected" : ""}`} onClick={() => { setSelectedHotelId(String(hotelId)); setForm({ ...form, room_id: "" }); }} aria-pressed={selectedHotelId === String(hotelId)}><span className="combined-card-copy"><strong>{hotel?.name ?? `Hotel #${hotelId}`}</strong><small>{hotel?.address ?? ""}</small></span></button>; })}</div>
                    <h3 className="wizard-section-title combined-section-label">Select a room</h3>
                    <div className="combined-room-list">{hotelRooms.map(room => { const unavailable = availability.unavailableRoomIds.includes(room.room_id); return <label key={room.room_id} className={`combined-room-option ${form.room_id === String(room.room_id) ? "selected" : ""}`}><input type="radio" name="room" value={room.room_id} checked={form.room_id === String(room.room_id)} disabled={unavailable} onChange={() => setForm({ ...form, room_id: String(room.room_id) })} /><span className="combined-room-copy"><strong>{room.room_type}, room {room.room_number}</strong><small>{unavailable ? "Booked for these dates" : `${room.status}, sleeps ${room.capacity}`}</small></span><strong className="combined-room-price">₱{Number(room.price_per_night).toLocaleString("en-PH")}<small>/ night</small></strong></label>; })}</div>
                    <div className="combined-fields"><h3 className="wizard-section-title">Dates</h3><div className="combined-field-grid"><label>Check-in<input type="date" min={bookingBounds.today} value={form.check_in_date} onChange={event => setForm({ ...form, check_in_date: event.target.value })} required /></label><label>Time in<input type="time" min={getStartTimeMin(form.check_in_date, bookingBounds.today, bookingBounds.currentTime)} value={form.check_in_time} onChange={event => setForm({ ...form, check_in_time: event.target.value })} required /></label><label>Check-out<input type="date" min={getCheckOutMin(form.check_in_date, bookingBounds.today)} value={form.check_out_date} onChange={event => setForm({ ...form, check_out_date: event.target.value })} required /></label><label>Time out<input type="time" value={form.check_out_time} onChange={event => setForm({ ...form, check_out_time: event.target.value })} required /></label></div>
                        <label className="senior-pwd-option"><input type="checkbox" checked={seniorPwd} onChange={event => setSeniorPwd(event.target.checked)} /><span>{SENIOR_PWD_CHECKBOX_LABEL}</span></label></div>
                </>}
                {step === restaurantStep && <CombinedStayDiningStep restaurantIds={restaurantIds} tables={tables} selectedRestaurantId={selectedRestaurantId} form={form} bookingBounds={bookingBounds} diningDateBounds={diningDateBounds} unavailableTableIds={availability.unavailableTableIds} onFormChange={setForm} onRestaurantChange={restaurantId => { setSelectedRestaurantId(restaurantId); setForm({ ...form, table_id: "" }); }} />}
                {step === reviewStep && <CombinedStayReview hotelName={selectedHotel?.name ?? (selectedRoom ? `Hotel #${selectedRoom.hotel_id}` : "—")} roomType={selectedRoom?.room_type} roomNumber={selectedRoom?.room_number} checkIn={form.check_in_date} checkOut={form.check_out_date} checkInTime={form.check_in_time} checkOutTime={form.check_out_time} pricePerNight={selectedRoom?.price_per_night} restaurantName={selectedRestaurant?.name ?? (selectedTable ? `Restaurant #${selectedTable.restaurant_id}` : "—")} tableNumber={selectedTable?.table_number} diningDate={form.reservation_date} startTime={form.start_time} endTime={form.end_time} guestName={selectedGuest?.full_name} guestEmail={selectedGuest?.email} />}
                <div className="combined-form-actions booking-actions">{step > 1 && <button type="button" className="booking-secondary-button" onClick={() => { setError(""); setStep(value => value - 1); }}>Back</button>}{step < lastStep ? <button key="continue" type="button" className="booking-submit-button" disabled={availability.loading && (step === roomStep || step === restaurantStep)} onClick={advance}>Continue</button> : <button key="submit" type="submit" className="booking-submit-button" disabled={!canCreateReservations(user) || (isStaff && !selectedGuest)}>Create combined booking</button>}</div>
            </form>
    </>;
    if (onClose) return <BookingModal titleId="combined-stay-title" title="Plan a combined stay" venue={rooms[0]?.hotel?.name ?? "Room and table together"} className="combined-stay-modal" closeLabel="Close combined stay planner" onClose={() => void requestClose()}>
        <div className="combined-wizard staff-combined-wizard is-modal">{body}</div>
    </BookingModal>;
    return <section className={`combined-wizard${isStaff ? " staff-combined-wizard" : ""}`}>
        <div className="combined-wizard-container">
            <header className="combined-wizard-header"><h1>Plan your complete stay</h1><p>Select a room, then choose a table and dining time.</p></header>
            {body}
        </div>
    </section>;
}
