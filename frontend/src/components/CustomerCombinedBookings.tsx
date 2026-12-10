import { useEffect, useReducer, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { apiGet, apiPost } from "../api";
import { isVenueBookable } from "../customerData";
import { createCombinedWizardSteps, getCombinedWizardStepError, type CombinedWizardForm, type WizardStep } from "../combinedWizardSteps";
import { validateCombinedBookingDates } from "../reservationStats";
import { formatReservationTime } from "../bookingTime";
import { MockPaymentStep } from "./MockPaymentStep";
import { combinedBookingAmount, emptyMockPayment, type MockPaymentResult, type MockPaymentValue } from "../mockPayment";
import { buildCustomerCombinedPaymentPayload, customerCombinedPaymentFlow, initialCustomerCombinedPaymentFlow } from "../customerCombinedPayment";
import { PaymentPill } from "./PaymentPill";
import { useDirtyForm } from "../dirtyForm";
import { canContinue, createAvailabilityChecker, emptyAvailability, resolveAvailability, type AvailabilityState, type AvailabilityResult } from "../combinedAvailability";
import type { CombinedBooking, RestaurantTable, Room, User } from "../types";
import { LoadingIndicator } from "./LoadingIndicator";
import { SuccessMessage } from "./SuccessMessage";

const initialForm: CombinedWizardForm = { roomId: "", checkIn: "", checkOut: "", tableId: "", date: "", startTime: "", endTime: "" };

export function CombinedBookingDiningTime({ date, startTime, endTime }: { date?: string | null; startTime?: string | null; endTime?: string | null }) {
    return <strong>{date ?? ""} · {formatReservationTime(startTime)}–{formatReservationTime(endTime)}</strong>;
}

export function CustomerCombinedBookings({ user }: { user: User | null }) {
    const [items, setItems] = useState<CombinedBooking[]>([]);
    const [rooms, setRooms] = useState<Room[]>([]);
    const [tables, setTables] = useState<RestaurantTable[]>([]);
    const [form, setForm] = useState(initialForm);
    const [activeStep, setActiveStep] = useState<WizardStep>(() => createCombinedWizardSteps());
    const [paymentFlow, dispatchPaymentFlow] = useReducer(customerCombinedPaymentFlow, initialCustomerCombinedPaymentFlow);
    const [paymentValue, setPaymentValue] = useState<MockPaymentValue>(emptyMockPayment);
    const bookingDirty = useDirtyForm({ ...form, paymentStarted: Object.values(paymentValue).some(Boolean) });
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState("");
    const [optionsError, setOptionsError] = useState("");
    const [message, setMessage] = useState("");
    const checker = useRef(createAvailabilityChecker(apiGet<AvailabilityResult>));
    const [availability, setAvailability] = useState<AvailabilityState>(emptyAvailability);
    const [selectionMessage, setSelectionMessage] = useState("");

    const load = () => {
        setLoading(true);
        setError("");
        setOptionsError("");
        const bookings = apiGet<CombinedBooking[]>("/combined-bookings")
            .then(setItems)
            .catch((caught: unknown) => setError(caught instanceof Error ? caught.message : "Unable to load combined bookings"));
        const options = Promise.all([apiGet<Room[]>("/rooms"), apiGet<RestaurantTable[]>("/tables")])
            .then(([roomRows, tableRows]) => { setRooms(roomRows); setTables(tableRows); })
            .catch((caught: unknown) => setOptionsError(caught instanceof Error ? caught.message : "Booking options are unavailable"));
        return Promise.all([bookings, options]).finally(() => setLoading(false));
    };
    useEffect(() => { void load(); }, []);
    useEffect(() => {
        let current = true;
        setAvailability(state => ({ ...state, loading: !!(form.checkIn && form.checkOut || form.date && form.startTime && form.endTime), error: "" }));
        checker.current.check({ check_in_date: form.checkIn, check_out_date: form.checkOut, reservation_date: form.date, start_time: form.startTime, end_time: form.endTime }).then(result => {
            if (!current) return;
            setAvailability(result);
            const room = resolveAvailability({ selectedId: form.roomId, kind: "room", result });
            const table = resolveAvailability({ selectedId: form.tableId, kind: "table", result });
            if (room.selectionMessage || table.selectionMessage) {
                setForm(value => ({ ...value, roomId: room.selectedId, tableId: table.selectedId }));
                setSelectionMessage(room.selectionMessage || table.selectionMessage);
            }
        });
        return () => { current = false; };
    }, [form.checkIn, form.checkOut, form.date, form.startTime, form.endTime]);

    const availableRooms = rooms.filter((room) => room.status.toLowerCase() === "available" && isVenueBookable(room.hotel?.status));
    const availableTables = tables.filter((table) => table.status.toLowerCase() === "available" && isVenueBookable(table.restaurant?.status));
    const wizardContext = {
        form,
        rooms: availableRooms,
        tables: availableTables,
        user,
        update: (field: keyof CombinedWizardForm, value: string) => setForm((current) => ({ ...current, [field]: value })),
        availability,
    };
    const advance = () => {
        if (activeStep.id === "review") {
            const validationError = validateCombinedBookingDates(form.checkIn, form.checkOut, form.date, form.startTime, form.endTime);
            if (validationError) { setError(validationError); return; }
            dispatchPaymentFlow({ type: "continue" });
            setError("");
            return;
        }
        const validationError = getCombinedWizardStepError(activeStep.id, form);
        if (validationError) { setError(validationError); return; }
        if (!canContinue(true, availability)) return;
        const next = activeStep.next();
        if (next) { setActiveStep(next); setError(""); }
    };
    const goBack = () => {
        if (paymentFlow.step === "payment") { dispatchPaymentFlow({ type: "back" }); setError(""); return; }
        const previous = activeStep.previous();
        if (previous) { setActiveStep(previous); setError(""); }
    };

    const pay = async (result: MockPaymentResult) => {
        setMessage("");
        const validationError = validateCombinedBookingDates(form.checkIn, form.checkOut, form.date, form.startTime, form.endTime);
        if (validationError) { setError(validationError); return; }
        try {
            await apiPost("/combined-bookings/hotel-restaurant", buildCustomerCombinedPaymentPayload({
                roomId: Number(form.roomId), checkIn: form.checkIn, checkOut: form.checkOut,
                tableId: Number(form.tableId), date: form.date, startTime: form.startTime, endTime: form.endTime,
            }, result));
            setMessage("Payment successful (mock). Booking pending approval.");
            setForm(initialForm);
            bookingDirty.reset({ ...initialForm, paymentStarted: false });
            setActiveStep(createCombinedWizardSteps());
            dispatchPaymentFlow({ type: "success" });
            setPaymentValue(emptyMockPayment);
            await load();
        } catch (caught) {
            const message = caught instanceof Error && (caught.message === "Payment failed" || (caught as { status?: number }).status === 402)
                ? "Payment failed. Try another card."
                : caught instanceof Error ? caught.message : "Unable to create combined booking";
            dispatchPaymentFlow({ type: "failure", error: message });
        }
    };

    return <section className="customer-combined-bookings">
        <div className="reservations-heading"><div><p className="eyebrow">STAY AND DINE</p><h1>Combined bookings</h1><p>Request one room and one restaurant table together.</p></div><Link to="/hotels" className="combined-stay-button">Browse Maison Valment</Link></div>
        {error && <div className="alert error customer-alert" role="alert">{error}</div>}
        {availability.loading && <p role="status">Checking availability…</p>}{availability.error && <p className="customer-form-note" role="status">{availability.error}</p>}{selectionMessage && <p className="customer-form-note" role="status">{selectionMessage}</p>}
        {optionsError && <div className="alert error customer-alert" role="alert">{optionsError}. Your existing combined bookings are still shown.</div>}
        {message && <SuccessMessage className="customer-alert">{message}</SuccessMessage>}
        <div className="combined-booking-list">
            {loading ? <div className="customer-empty-state"><LoadingIndicator label="Loading combined bookings…" /></div> : items.length ? items.map((item) => <article className="booking-item combined-booking-card" key={item.combined_booking_id}>
                <p className="eyebrow">COMBINED BOOKING · #{item.combined_booking_id}</p><h2>{item.reservation?.length ?? 0} reservation items</h2><p>Status: <strong>{item.status}</strong></p><small>Requested {item.created_at ? new Date(item.created_at).toLocaleString() : ""}</small>
                <PaymentPill status={item.payment_status} reference={item.payment_reference} showReference />
                {item.reservation?.map((reservation) => <div className="combined-booking-child" key={reservation.reservation_id}><span>{reservation.reservation_type === "HOTEL" ? "Hotel stay" : "Restaurant table"}</span>{reservation.reservation_type === "HOTEL" ? <strong>{`${reservation.check_in_date ?? ""} – ${reservation.check_out_date ?? ""}`}</strong> : <CombinedBookingDiningTime date={reservation.reservation_date} startTime={reservation.start_time} endTime={reservation.end_time} />}<span className={`reservation-status ${reservation.status.toLowerCase()}`}>{reservation.status}</span></div>)}
            </article>) : <div className="customer-empty-state"><h2>No combined bookings yet</h2><p>Your requests for a stay and table together will appear here.</p></div>}
        </div>
        <form className="customer-booking-form combined-customer-form combined-wizard" onSubmit={(event) => event.preventDefault()}>
            <p className="eyebrow">MAKE A REQUEST</p><h2>Plan a stay and a meal</h2>
            <div className="combined-wizard-progress"><span>STEP {paymentFlow.step === "payment" ? 4 : activeStep.position} OF 4 · PAYMENT</span><strong>{paymentFlow.step === "payment" ? "Payment" : activeStep.title}</strong><progress max={4} value={paymentFlow.step === "payment" ? 4 : activeStep.position} aria-label="Combined booking progress" /></div>
            {paymentFlow.step === "payment" ? <MockPaymentStep amount={combinedBookingAmount(form.checkIn, form.checkOut, availableRooms.find((room) => String(room.room_id) === form.roomId)?.price_per_night ?? 0)} value={paymentValue} error={paymentFlow.error} onChange={setPaymentValue} onPay={pay} /> : activeStep.render(wizardContext)}
                {paymentFlow.step !== "payment" && (!availableRooms.length || !availableTables.length) && <p className="customer-form-note">The system needs an available room and table before a combined request can be submitted.</p>}
            <div className="combined-wizard-actions">
                {(paymentFlow.step === "payment" || activeStep.previous()) && <button className="combined-secondary-button" type="button" onClick={goBack}>Back</button>}
                {paymentFlow.step !== "payment" && <button key="continue" className="combined-primary-button" type="button" disabled={!availableRooms.length || !availableTables.length || availability.loading || !!(activeStep.id === "room" && availability.unavailableRoomIds.includes(Number(form.roomId))) || !!(activeStep.id === "table" && availability.unavailableTableIds.includes(Number(form.tableId)))} onClick={advance}>{activeStep.id === "review" ? "Continue to Payment" : "Continue"}</button>}
            </div>
        </form>
    </section>;
}
