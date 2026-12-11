import { supabase } from "../config/supabase.js";
import { createReservationNotification } from "./notification.service.js";
import { randomBytes } from "node:crypto";
import { STANDARD_CHECK_IN_TIME, STANDARD_CHECK_OUT_TIME } from "../constants/check-times.js";
import { hotelBookingAmounts, PROTECTED_AMOUNT_FIELDS, roomPricing, tableBookingAmounts, type StoredBookingAmounts } from "./booking-pricing.js";

const BLOCKING_STATUSES = ["Pending", "Confirmed"];

export class ReservationError extends Error {
    constructor(message: string, public readonly statusCode = 400) {
        super(message);
        this.name = "ReservationError";
    }
}

export class ReservationPaymentError extends ReservationError {
    constructor(message: string, statusCode: number) {
        super(message, statusCode);
        this.name = "ReservationPaymentError";
    }
}

export type ReservationInput = {
    user_id: string;
    reservation_type: string;
    room_id?: number | null;
    table_id?: number | null;
    check_in_date?: string | null;
    check_out_date?: string | null;
    reservation_date?: string | null;
    start_time?: string | null;
    end_time?: string | null;
    /** H119 HOTEL only: "HH:MM" or "HH:MM:SS"; the standard 14:00 / 12:00 is stored when omitted. */
    check_in_time?: string | null;
    check_out_time?: string | null;
    status?: string;
    special_request?: string | null;
    combined_booking_id?: number | null;
    mock_payment?: unknown;
    senior_pwd_discount?: unknown;
};

type ReservationRecord = ReservationInput & { reservation_id: number; created_at?: string; updated_at?: string };

export const isSupportedStatusTransition = (from: string, to: string) => {
    if (from === to) return false;
    return (from === "Pending" && (to === "Confirmed" || to === "Rejected" || to === "Cancelled")) ||
        (from === "Confirmed" && (to === "Completed" || to === "Cancelled"));
};

export const mapStatusHistoryRpcError = (error: unknown, missingMessage: string, transitionMessage: string) => {
    const code = error && typeof error === "object" && "code" in error && typeof error.code === "string"
        ? error.code
        : "";
    if (code === "42501") return new ReservationError("Not authenticated", 401);
    if (code === "P0001" && error && typeof error === "object" && "message" in error && typeof error.message === "string" && error.message.startsWith("FORBIDDEN:")) {
        return new ReservationError("Forbidden", 403);
    }
    if (code === "P0002") return new ReservationError(missingMessage, 404);
    if (code === "22023") return new ReservationError(transitionMessage, 400);
    if (code === "23P01") return new ReservationError("This room or table is already booked for that time.", 409);
    return error;
};

const isDate = (value: string) => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
    const parsed = new Date(`${value}T00:00:00Z`);
    return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
};
const isTime = (value: string) => /^\d{2}:\d{2}(:\d{2})?$/.test(value) && Number(value.slice(0, 2)) < 24 && Number(value.slice(3, 5)) < 60 &&
    (value.length === 5 || Number(value.slice(6, 8)) < 60);
const hasCheckTime = (value: unknown) => value !== null && value !== undefined;
const assertCheckTimes = (reservation: Pick<ReservationInput, "check_in_time" | "check_out_time">) => {
    for (const value of [reservation.check_in_time, reservation.check_out_time] as unknown[]) {
        if (hasCheckTime(value) && (typeof value !== "string" || !isTime(value))) throw new ReservationError("Check-in or check-out time is invalid");
    }
};
const timeValue = (value: string) => value.length === 5 ? `${value}:00` : value;
const manilaDateTimeFormatter = new Intl.DateTimeFormat("en-US", {
    timeZone: "Asia/Manila",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23"
});
const manilaDateTimeParts = (date: Date) => {
    const parts = manilaDateTimeFormatter.formatToParts(date);
    const part = (type: string) => parts.find((entry) => entry.type === type)?.value ?? "00";
    return {
        date: `${part("year")}-${part("month")}-${part("day")}`,
        time: `${part("hour")}:${part("minute")}:${part("second")}`
    };
};
const assertReservationStartIsFuture = (date: string, time?: string) => {
    const current = manilaDateTimeParts(new Date());
    const currentTime = `${current.time.slice(0, 5)}:00`;
    if (date < current.date || (date === current.date && time !== undefined && timeValue(time) <= currentTime)) {
        throw new ReservationError("Reservation must start in the future");
    }
};

export const hasReservationEnded = (reservation: Pick<ReservationInput, "reservation_type" | "check_out_date" | "reservation_date" | "end_time">, now = new Date()) => {
    const current = manilaDateTimeParts(now);
    if (reservation.reservation_type.toUpperCase() === "HOTEL") return Boolean(reservation.check_out_date && current.date >= reservation.check_out_date.slice(0, 10));
    if (reservation.reservation_type.toUpperCase() === "RESTAURANT" && reservation.reservation_date && reservation.end_time) {
        return current.date > reservation.reservation_date.slice(0, 10) ||
            (current.date === reservation.reservation_date.slice(0, 10) && current.time >= timeValue(reservation.end_time));
    }
    return false;
};

const assertDateAndTimeRules = (reservation: ReservationInput, checkFutureStart = true) => {
    if (typeof reservation.reservation_type !== "string") throw new ReservationError("reservation_type is required");
    const type = reservation.reservation_type.toUpperCase();
    const hasRoom = reservation.room_id !== null && reservation.room_id !== undefined;
    const hasTable = reservation.table_id !== null && reservation.table_id !== undefined;

    if (type !== "HOTEL" && type !== "RESTAURANT") throw new ReservationError("reservation_type must be HOTEL or RESTAURANT");
    if (hasRoom === hasTable) throw new ReservationError("A reservation must reference exactly one room or table");
    if (type !== "HOTEL" && (hasCheckTime(reservation.check_in_time) || hasCheckTime(reservation.check_out_time))) {
        throw new ReservationError("Check-in and check-out times apply only to hotel room bookings");
    }

    if (type === "HOTEL") {
        if (!hasRoom || !reservation.check_in_date || !reservation.check_out_date) {
            throw new ReservationError("Hotel reservations require room_id, check_in_date, and check_out_date");
        }
        if (!isDate(reservation.check_in_date) || !isDate(reservation.check_out_date) || reservation.check_in_date >= reservation.check_out_date) {
            throw new ReservationError("Hotel check-in and check-out dates are invalid or out of order");
        }
        assertCheckTimes(reservation);
        // A given time in on today's date must still be ahead; times never change availability, nights or pricing.
        if (checkFutureStart) assertReservationStartIsFuture(reservation.check_in_date, reservation.check_in_time ?? undefined);
        return;
    }

    if (!hasTable || !reservation.reservation_date || !reservation.start_time || !reservation.end_time) {
        throw new ReservationError("Restaurant reservations require table_id, reservation_date, start_time, and end_time");
    }
    if (!isDate(reservation.reservation_date) || !isTime(reservation.start_time) || !isTime(reservation.end_time) || timeValue(reservation.start_time) >= timeValue(reservation.end_time)) {
        throw new ReservationError("Restaurant reservation date or time range is invalid");
    }
    if (checkFutureStart) assertReservationStartIsFuture(reservation.reservation_date, reservation.start_time);
};

export type AvailabilityDateFilters = {
    check_in: string | null;
    check_out: string | null;
    reservation_date: string | null;
    start_time: string | null;
    end_time: string | null;
};

export const validateAvailabilityDateFilters = (query: Record<string, unknown>): AvailabilityDateFilters => {
    const read = (field: keyof AvailabilityDateFilters) => {
        const value = query[field];
        if (value === undefined) return null;
        if (typeof value !== "string") throw new ReservationError(`${field} must be a single value`);
        return value;
    };
    const filters = {
        check_in: read("check_in"),
        check_out: read("check_out"),
        reservation_date: read("reservation_date"),
        start_time: read("start_time"),
        end_time: read("end_time")
    };
    const hasRoomInputs = filters.check_in !== null || filters.check_out !== null;
    const hasDiningInputs = filters.reservation_date !== null || filters.start_time !== null || filters.end_time !== null;
    if (!hasRoomInputs && !hasDiningInputs) throw new ReservationError("Provide hotel dates or dining date and times");

    if (hasRoomInputs) {
        assertDateAndTimeRules({
            user_id: "", reservation_type: "HOTEL", room_id: 1,
            check_in_date: filters.check_in,
            check_out_date: filters.check_out
        });
    }
    if (hasDiningInputs) {
        assertDateAndTimeRules({ user_id: "", reservation_type: "RESTAURANT", table_id: 1,
            reservation_date: filters.reservation_date, start_time: filters.start_time, end_time: filters.end_time });
    }
    if (hasRoomInputs && hasDiningInputs && filters.reservation_date! >= filters.check_in! && filters.reservation_date! <= filters.check_out!) {
        return filters;
    }
    if (hasRoomInputs && hasDiningInputs) throw new ReservationError("Dining date must be within the hotel stay");
    return filters;
};

export const findNamedAvailabilityConflict = async (reservations: Array<Pick<ReservationInput,
    "reservation_type" | "room_id" | "table_id" | "check_in_date" | "check_out_date" | "reservation_date" | "start_time" | "end_time">>) => {
    const hotel = reservations.find((reservation) => reservation.reservation_type.toUpperCase() === "HOTEL" && reservation.room_id != null);
    const dining = reservations.find((reservation) => reservation.reservation_type.toUpperCase() === "RESTAURANT" && reservation.table_id != null);
    try {
        const { data, error } = await supabase.rpc("get_unavailable_resources", {
            p_check_in: hotel?.check_in_date ?? null,
            p_check_out: hotel?.check_out_date ?? null,
            p_reservation_date: dining?.reservation_date ?? null,
            p_start_time: dining?.start_time ?? null,
            p_end_time: dining?.end_time ?? null
        });
        if (error || !Array.isArray(data)) return null;
        for (const unavailable of data as Array<{ resource_type?: string; resource_id?: number | string }>) {
            const id = Number(unavailable.resource_id);
            if (unavailable.resource_type === "room" && hotel && id === Number(hotel.room_id)) {
                const { data: room, error: roomError } = await supabase.from("room").select("room_number").eq("room_id", id).maybeSingle();
                if (!roomError && room?.room_number) return `Room ${room.room_number} is already booked for those dates.`;
            }
            if (unavailable.resource_type === "table" && dining && id === Number(dining.table_id)) {
                const { data: table, error: tableError } = await supabase.from("restaurant_table")
                    .select("table_number, restaurant:restaurant(name)").eq("table_id", id).maybeSingle();
                const restaurant = Array.isArray(table?.restaurant) ? table.restaurant[0] : table?.restaurant;
                if (!tableError && table?.table_number && restaurant?.name) {
                    return `Table ${table.table_number} at ${restaurant.name} is already booked for that time.`;
                }
            }
        }
    } catch {
        return null;
    }
    return null;
};

const assertAvailability = async (reservation: ReservationInput, excludeId?: number) => {
    const type = reservation.reservation_type.toUpperCase();
    const resourceColumn = type === "HOTEL" ? "room_id" : "table_id";
    const resourceId = type === "HOTEL" ? reservation.room_id : reservation.table_id;
    let query = supabase.from("reservation")
        .select("reservation_id, check_in_date, check_out_date, reservation_date, start_time, end_time, status")
        .eq(resourceColumn, resourceId as number)
        .in("status", BLOCKING_STATUSES);

    if (excludeId !== undefined) query = query.neq("reservation_id", excludeId);
    const { data, error } = await query;
    if (error) throw error;

    const conflict = (data ?? []).some((existing) => type === "HOTEL"
        ? Boolean(reservation.check_in_date && reservation.check_out_date && existing.check_in_date && existing.check_out_date && reservation.check_in_date < existing.check_out_date && reservation.check_out_date > existing.check_in_date)
        : Boolean(reservation.reservation_date === existing.reservation_date && reservation.start_time && reservation.end_time && existing.start_time && existing.end_time && timeValue(reservation.start_time) < timeValue(existing.end_time) && timeValue(reservation.end_time) > timeValue(existing.start_time)));

    if (conflict) {
        const namedConflict = await findNamedAvailabilityConflict([reservation]);
        throw new ReservationError(namedConflict ?? "The requested room or table is not available", 409);
    }
};

/** HOTEL rows get the standard time in / time out when the booking left them out; other rows are returned unchanged. */
export const withStandardCheckTimes = <T extends ReservationInput>(reservation: T): T => reservation.reservation_type.toUpperCase() !== "HOTEL" ? reservation : {
    ...reservation,
    check_in_time: reservation.check_in_time ?? STANDARD_CHECK_IN_TIME,
    check_out_time: reservation.check_out_time ?? STANDARD_CHECK_OUT_TIME
};

export const validateReservation = async (reservation: ReservationInput, excludeId?: number, allowExistingStatus = false, checkFutureStart = true) => {
    if (!reservation.user_id) throw new ReservationError("user_id is required");
    assertDateAndTimeRules(reservation, checkFutureStart);
    if (!allowExistingStatus && reservation.status && reservation.status !== "Pending") throw new ReservationError("New reservations must start with Pending status");
    await assertAvailability(reservation, excludeId);
};

const containsCardData = (value: unknown): boolean => {
    if (!value || typeof value !== "object") return false;
    if (Array.isArray(value)) return value.some(containsCardData);
    return Object.entries(value).some(([key, nested]) => /card|cvv|cvc|security.?code|expir/i.test(key) || containsCardData(nested));
};

const createMockPaymentReference = () => {
    const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";
    let reference = "";
    while (reference.length < 8) {
        for (const byte of randomBytes(16)) {
            if (byte < 252) reference += alphabet[byte % alphabet.length];
            if (reference.length === 8) break;
        }
    }
    return `MOCK-${reference}`;
};

export const rejectDirectPaymentFields = (value: unknown) => {
    if (!value || typeof value !== "object" || Array.isArray(value)) return;
    if (Object.hasOwn(value, "payment_status") || Object.hasOwn(value, "payment_reference")) {
        throw new ReservationPaymentError("Payment fields cannot be set directly", 400);
    }
    const otherFields = Object.fromEntries(Object.entries(value).filter(([key]) => key !== "mock_payment"));
    if (containsCardData(otherFields)) throw new ReservationPaymentError("Card details are not accepted", 400);
};

/** Booking amounts are computed and stored by the server: a request that names one is refused, like the payment fields.
 * On update the Senior Citizen / PWD choice is protected too (it was priced in when the booking was made). */
export const rejectBookingAmountFields = (value: unknown, includeDiscountChoice = false) => {
    if (!value || typeof value !== "object" || Array.isArray(value)) return;
    const fields: readonly string[] = includeDiscountChoice ? [...PROTECTED_AMOUNT_FIELDS, "senior_pwd_discount"] : PROTECTED_AMOUNT_FIELDS;
    if (fields.some((field) => Object.hasOwn(value, field))) {
        throw new ReservationPaymentError(includeDiscountChoice ? "Booking amounts and the Senior Citizen / PWD discount cannot be changed" : "Booking amounts cannot be set directly", 400);
    }
};

/** Optional Senior Citizen / PWD choice: a boolean, and only on a HOTEL reservation. */
export const parseSeniorPwdDiscount = (value: unknown, reservationType: string) => {
    if (value === undefined) return false;
    if (typeof value !== "boolean") throw new ReservationError("senior_pwd_discount must be true or false");
    if (value && reservationType.toUpperCase() !== "HOTEL") throw new ReservationError("The Senior Citizen / PWD discount applies only to hotel room bookings");
    return value;
};

const roomRate = async (roomId: number) => {
    const { data, error } = await supabase.from("room").select("price_per_night").eq("room_id", roomId).limit(1);
    if (error) throw error;
    const room = data?.[0];
    if (!room) throw new ReservationError("Room not found", 404);
    const rate = Number(room.price_per_night);
    if (!Number.isFinite(rate) || rate < 0) throw new Error(`Room ${roomId} has no valid price_per_night`);
    return rate;
};

/** The amounts stored on a new reservation row: HOTEL from the room's current rate, RESTAURANT the fixed table deposit. */
export const bookingAmountsFor = async (reservation: Pick<ReservationInput, "reservation_type" | "room_id" | "check_in_date" | "check_out_date">, seniorPwd: boolean, paid: boolean): Promise<StoredBookingAmounts> => {
    if (reservation.reservation_type.toUpperCase() !== "HOTEL") return tableBookingAmounts(paid);
    const rate = await roomRate(Number(reservation.room_id));
    return hotelBookingAmounts(roomPricing(reservation.check_in_date ?? "", reservation.check_out_date ?? "", rate, seniorPwd), seniorPwd, paid);
};

export const mockPaymentFields = (mockPayment: unknown): { payment_status: "unpaid" | "paid"; payment_reference: string | null } => {
    if (mockPayment === undefined) return { payment_status: "unpaid", payment_reference: null };
    if (!mockPayment || typeof mockPayment !== "object" || Array.isArray(mockPayment) ||
        Object.keys(mockPayment).length !== 1 || !Object.hasOwn(mockPayment, "result") ||
        !["success", "failed"].includes((mockPayment as { result?: unknown }).result as string)) {
        throw new ReservationPaymentError("Invalid mock payment", 400);
    }
    if ((mockPayment as { result: string }).result === "failed") throw new ReservationPaymentError("Payment failed", 402);
    return { payment_status: "paid", payment_reference: createMockPaymentReference() };
};

export const requireCustomerMockPayment = (mockPayment: unknown, actorRole: string) => {
    if (actorRole.toLowerCase() === "customer" && mockPayment === undefined) {
        throw new ReservationPaymentError("Payment required", 400);
    }
};

export const getReservations = async (filters: { status?: string | undefined; type?: string | undefined; combined_booking_id?: string | undefined; user_id?: string | undefined }) => {
    let query = supabase.from("reservation").select("*, user(*), room(*), restaurant_table(*), combined_booking(*)");
    if (filters.status) query = query.eq("status", filters.status);
    if (filters.type) query = query.eq("reservation_type", filters.type);
    if (filters.combined_booking_id) query = query.eq("combined_booking_id", filters.combined_booking_id);
    if (filters.user_id) query = query.eq("user_id", filters.user_id);
    const { data, error } = await query;
    if (error) throw error;
    return data;
};

export const getReservationById = async (id: number) => {
    const { data, error } = await supabase.from("reservation").select("*, user(*), room(*), restaurant_table(*), combined_booking(*)").eq("reservation_id", id).single();
    if (error) throw error;
    return data;
};

export const createReservation = async (reservation: ReservationInput, changedBy = reservation.user_id, actorRole = "Customer") => {
    rejectDirectPaymentFields(reservation);
    rejectBookingAmountFields(reservation);
    const payment = mockPaymentFields(reservation.mock_payment);
    if (reservation.combined_booking_id !== undefined && reservation.combined_booking_id !== null) {
        throw new ReservationError("Reservations cannot be attached directly to a combined booking");
    }
    const { mock_payment: _mockPayment, senior_pwd_discount: seniorPwdInput, ...reservationFields } = reservation;
    const normalized = { ...reservationFields, ...payment, reservation_type: reservation.reservation_type.toUpperCase(), status: "Pending" };
    await validateReservation(normalized);
    const seniorPwd = parseSeniorPwdDiscount(seniorPwdInput, normalized.reservation_type);
    requireCustomerMockPayment(reservation.mock_payment, actorRole);
    const amounts = await bookingAmountsFor(normalized, seniorPwd, payment.payment_status === "paid");
    const { data, error } = await supabase.from("reservation").insert({ ...withStandardCheckTimes(normalized), ...amounts }).select().single();
    if (error?.code === "23P01") {
        const namedConflict = await findNamedAvailabilityConflict([normalized]);
        throw new ReservationError(namedConflict ?? "This room or table is already booked for that time.", 409);
    }
    if (error) throw error;

    const { error: historyError } = await supabase.from("reservation_status_history").insert({
        reservation_id: data.reservation_id,
        changed_by: changedBy,
        status: "Pending",
        remarks: "Reservation created"
    });
    if (historyError) {
        await supabase.from("reservation").delete().eq("reservation_id", data.reservation_id);
        throw historyError;
    }
    await createReservationNotification({ userId: data.user_id, reservationId: data.reservation_id, type: "RESERVATION_CREATED" });
    return data;
};

export const updateReservation = async (id: number, reservation: Partial<ReservationInput>) => {
    if (Object.hasOwn(reservation, "mock_payment")) {
        throw new ReservationPaymentError("Invalid mock payment", 400);
    }
    rejectDirectPaymentFields(reservation);
    rejectBookingAmountFields(reservation, true);
    const { data: current, error: currentError } = await supabase.from("reservation").select("*").eq("reservation_id", id).single();
    if (currentError || !current) throw currentError ?? new ReservationError("Reservation not found", 404);
    if (Object.hasOwn(reservation, "combined_booking_id") && reservation.combined_booking_id !== current.combined_booking_id) {
        throw new ReservationError("Reservations cannot be attached to or moved between combined bookings");
    }
    if (current.combined_booking_id !== null && current.combined_booking_id !== undefined &&
        typeof reservation.reservation_type === "string" &&
        reservation.reservation_type.toUpperCase() !== String(current.reservation_type).toUpperCase()) {
        throw new ReservationError("A combined booking reservation cannot change type");
    }
    if (reservation.status && reservation.status !== current.status) throw new ReservationError("Use the status endpoint to change reservation status");

    const merged = { ...current, ...reservation, status: current.status } as ReservationRecord;
    const dateTimeFields = ["check_in_date", "check_out_date", "check_in_time", "check_out_time", "reservation_date", "start_time", "end_time"] as const;
    const dateTimeChanged = dateTimeFields.some((field) => Object.hasOwn(reservation, field) && reservation[field] !== current[field]);
    await validateReservation(merged, id, true, dateTimeChanged);
    const { data, error } = await supabase.from("reservation").update({ ...reservation, reservation_type: merged.reservation_type.toUpperCase(), updated_at: new Date().toISOString() }).eq("reservation_id", id).select().single();
    if (error) throw error;
    return data;
};

export const deleteReservation = async (id: number, changedBy: string) => changeReservationStatus(id, { status: "Cancelled", remarks: "Reservation cancelled" }, changedBy);

export const changeReservationStatus = async (id: number, payload: { status: string; remarks?: string }, changedBy: string, now = new Date()) => {
    if (payload.status === "Completed") {
        const { data: current, error: currentError } = await supabase.from("reservation")
            .select("reservation_id, status, reservation_type, check_out_date, reservation_date, end_time")
            .eq("reservation_id", id).maybeSingle();
        if (currentError) throw currentError;
        if (current?.status === "Confirmed" && !hasReservationEnded(current, now)) {
            throw new ReservationError("Reservation can only be completed after it ends.");
        }
    }
    if (payload.status === "Cancelled") {
        const { data: current, error: currentError } = await supabase.from("reservation").select("status").eq("reservation_id", id).maybeSingle();
        if (currentError) throw currentError;
        if (!current) throw new ReservationError("Reservation not found", 404);
        if (current.status === "Completed" || current.status === "Cancelled") {
            throw new ReservationError(`A ${current.status.toLowerCase()} reservation cannot be cancelled`);
        }
    }

    const { data, error } = await supabase.rpc("change_reservation_status_with_history", {
        p_reservation_id: id,
        p_status: payload.status,
        p_remarks: payload.remarks ?? null,
        p_changed_by: changedBy
    });
    if (error) throw mapStatusHistoryRpcError(error, "Reservation not found", "Invalid reservation status transition");
    const notificationType = {
        Confirmed: "RESERVATION_CONFIRMED",
        Rejected: "RESERVATION_REJECTED",
        Cancelled: "RESERVATION_CANCELLED",
        Completed: "RESERVATION_COMPLETED"
    } as const;
    await createReservationNotification({
        userId: data.user_id,
        reservationId: data.reservation_id,
        type: notificationType[payload.status as keyof typeof notificationType]
    });
    return data;
};

export const getReservationHistory = async (id: number) => {
    const { data, error } = await supabase.from("reservation_status_history").select("*, user(*)").eq("reservation_id", id).order("changed_at", { ascending: false });
    if (error) throw error;
    return data;
};
