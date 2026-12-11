import { useEffect, useReducer, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { apiGet, apiPost } from "../api";
import { isVenueBookable } from "../customerData";
import { createCombinedWizardSteps, getCombinedWizardStepError, initialCombinedWizardForm, type CombinedWizardForm, type WizardStep } from "../combinedWizardSteps";
import { validateCombinedBookingDates, validateHotelCheckTimes } from "../reservationStats";
import { formatReservationTime, withCheckTime } from "../bookingTime";
import { MockPaymentStep } from "./MockPaymentStep";
import { combinedPaymentBreakdown, emptyMockPayment, type MockPaymentResult, type MockPaymentValue } from "../mockPayment";
import { invalidateRoomCalendar } from "./AvailabilityCalendar";
import { paidConfirmationBody } from "./BookingAmounts";
import { buildCustomerCombinedPaymentPayload, customerCombinedPaymentFlow, initialCustomerCombinedPaymentFlow } from "../customerCombinedPayment";
import { PaymentPill } from "./PaymentPill";
import { useDirtyForm } from "../dirtyForm";
import { canContinue, createAvailabilityChecker, emptyAvailability, resolveAvailability, type AvailabilityState, type AvailabilityResult } from "../combinedAvailability";
import type { CombinedBooking, Reservation, RestaurantTable, Room, User } from "../types";
import { LoadingIndicator } from "./LoadingIndicator";
import { useConfirmation } from "./ConfirmationDialog";
import { BookingDateBlock, BookingDetails, formatBookingDate } from "./BookingDateBlock";
import { getCombinedBookingNavigationState } from "../customerReservationNavigation";

const initialForm: CombinedWizardForm = initialCombinedWizardForm;

export function CombinedBookingDiningTime({ date, startTime, endTime }: { date?: string | null; startTime?: string | null; endTime?: string | null }) {
    return <strong>{formatBookingDate(date)}, {formatReservationTime(startTime)}–{formatReservationTime(endTime)}</strong>;
}

export function CustomerCombinedBookings({ user }: { user: User | null }) {
    const [items, setItems] = useState<CombinedBooking[]>([]);
    const [rooms, setRooms] = useState<Room[]>([]);
    const [tables, setTables] = useState<RestaurantTable[]>([]);
    const [form, setForm] = useState(initialForm);
    const [activeStep, setActiveStep] = useState<WizardStep>(() => createCombinedWizardSteps());
    const [paymentFlow, dispatchPaymentFlow] = useReducer(customerCombinedPaymentFlow, initialCustomerCombinedPaymentFlow);
    const [paymentValue, setPaymentValue] = useState<MockPaymentValue>(emptyMockPayment);
    const [seniorPwd, setSeniorPwd] = useState(false);
    const bookingDirty = useDirtyForm({ ...form, seniorPwd, paymentStarted: Object.values(paymentValue).some(Boolean) });
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState("");
    const [optionsError, setOptionsError] = useState("");
    const confirmation = useConfirmation();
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
        seniorPwd,
        setSeniorPwd,
    };
    const advance = () => {
        if (activeStep.id === "review") {
            const validationError = validateCombinedBookingDates(form.checkIn, form.checkOut, form.date, form.startTime, form.endTime) || validateHotelCheckTimes(form.checkIn, form.checkInTime, form.checkOutTime);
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
        const validationError = validateCombinedBookingDates(form.checkIn, form.checkOut, form.date, form.startTime, form.endTime) || validateHotelCheckTimes(form.checkIn, form.checkInTime, form.checkOutTime);
        if (validationError) { setError(validationError); return; }
        try {
            const created = await apiPost<(Partial<CombinedBooking> & { reservations?: Reservation[] }) | null>("/combined-bookings/hotel-restaurant", buildCustomerCombinedPaymentPayload({
                roomId: Number(form.roomId), checkIn: form.checkIn, checkOut: form.checkOut, checkInTime: form.checkInTime, checkOutTime: form.checkOutTime,
                tableId: Number(form.tableId), date: form.date, startTime: form.startTime, endTime: form.endTime, seniorPwd,
            }, result));
            invalidateRoomCalendar(Number(form.roomId));
            const createdId = Number(created?.combined_booking_id);
            confirmation.show({
                title: "Booking requested",
                body: paidConfirmationBody(created?.reservations ?? []),
                link: Number.isInteger(createdId) && createdId > 0
                    ? { label: "View combined booking", to: "/reservations", state: getCombinedBookingNavigationState(createdId) }
                    : { label: "View my reservations", to: "/reservations" },
            });
            setForm(initialForm);
            setSeniorPwd(false);
            bookingDirty.reset({ ...initialForm, seniorPwd: false, paymentStarted: false });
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

    const plannerSteps = ["Room", "Table", "Review", "Payment"];
    const currentPosition = paymentFlow.step === "payment" ? 4 : activeStep.position;

    return <section className="customer-combined-bookings">
        <div className="reservations-heading"><div><h1>Combined bookings</h1><p>Request one room and one restaurant table together.</p></div><Link to="/hotels" className="combined-stay-button">Browse Maison Valment</Link></div>
        {error && <div className="alert error customer-alert" role="alert">{error}</div>}
        {availability.loading && <p role="status">Checking availability…</p>}{availability.error && <p className="customer-form-note" role="status">{availability.error}</p>}{selectionMessage && <p className="customer-form-note" role="status">{selectionMessage}</p>}
        {optionsError && <div className="alert error customer-alert" role="alert">{optionsError}. Your existing combined bookings are still shown.</div>}
        {confirmation.dialog}
        <div className="combined-booking-list reservation-list">
            {loading ? <div className="customer-empty-state"><LoadingIndicator label="Loading combined bookings…" /></div> : items.length ? items.map((item) => {
                const stay = item.reservation?.find((reservation) => reservation.reservation_type === "HOTEL");
                const dining = item.reservation?.find((reservation) => reservation.reservation_type === "RESTAURANT");
                return <article className="reservation-card booking-row" key={item.combined_booking_id}>
                    <BookingDateBlock date={stay?.check_in_date ?? dining?.reservation_date} />
                    <div className="reservation-details">
                        <div className="reservation-card-heading"><div><h2>Stay and dinner</h2><p>{item.reservation?.length ?? 0} {item.reservation?.length === 1 ? "reservation" : "reservations"}{item.created_at ? `, requested ${formatBookingDate(item.created_at)}` : ""}</p></div><div className="reservation-card-pills"><span className={`reservation-status ${item.status.toLowerCase()}`}>{item.status}</span><PaymentPill status={item.payment_status} reference={item.payment_reference} showReference /></div></div>
                        <BookingDetails items={[
                            ["Check-in", withCheckTime(formatBookingDate(stay?.check_in_date), stay?.check_in_time)],
                            ["Check-out", withCheckTime(formatBookingDate(stay?.check_out_date), stay?.check_out_time)],
                            ["Dining date", formatBookingDate(dining?.reservation_date)],
                            ["Time", dining ? `${formatReservationTime(dining.start_time)}–${formatReservationTime(dining.end_time)}` : "—"],
                        ]} />
                        <div className="reservation-card-footer"><small>Combined booking #{item.combined_booking_id}</small></div>
                    </div>
                </article>;
            }) : <div className="reservations-empty-state"><h2>No combined bookings yet</h2><p>Use the planner below to request a room and a table together.</p></div>}
        </div>
        <form className="customer-booking-form combined-customer-form combined-wizard" onSubmit={(event) => event.preventDefault()}>
            <h2>Plan a stay and a meal</h2>
            <ol className="planner-steps" aria-label="Planner steps">
                {plannerSteps.map((label, index) => <li key={label} className={index + 1 === currentPosition ? "active" : index + 1 < currentPosition ? "completed" : ""} aria-current={index + 1 === currentPosition ? "step" : undefined}><span>{index + 1}</span>{label}</li>)}
            </ol>
            <div className="combined-wizard-progress"><strong>{paymentFlow.step === "payment" ? "Payment" : activeStep.title}</strong><progress max={4} value={currentPosition} aria-label="Combined booking progress" /></div>
            {paymentFlow.step === "payment" ? <MockPaymentStep breakdown={combinedPaymentBreakdown(form.checkIn, form.checkOut, availableRooms.find((room) => String(room.room_id) === form.roomId)?.price_per_night ?? 0, seniorPwd)} value={paymentValue} error={paymentFlow.error} onChange={setPaymentValue} onPay={pay} /> : activeStep.render(wizardContext)}
                {paymentFlow.step !== "payment" && (!availableRooms.length || !availableTables.length) && <p className="customer-form-note">The system needs an available room and table before a combined request can be submitted.</p>}
            <div className="combined-wizard-actions">
                {(paymentFlow.step === "payment" || activeStep.previous()) && <button className="combined-secondary-button" type="button" onClick={goBack}>Back</button>}
                {paymentFlow.step !== "payment" && <button key="continue" className="combined-primary-button" type="button" disabled={!availableRooms.length || !availableTables.length || availability.loading || !!(activeStep.id === "room" && availability.unavailableRoomIds.includes(Number(form.roomId))) || !!(activeStep.id === "table" && availability.unavailableTableIds.includes(Number(form.tableId)))} onClick={advance}>{activeStep.id === "review" ? "Continue to payment" : "Continue"}</button>}
            </div>
        </form>
    </section>;
}
