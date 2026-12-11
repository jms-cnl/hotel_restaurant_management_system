import { supabase } from "../config/supabase.js";
import {
    bookingAmountsFor,
    parseSeniorPwdDiscount,
    rejectBookingAmountFields,
    mapStatusHistoryRpcError,
    mockPaymentFields,
    requireCustomerMockPayment,
    rejectDirectPaymentFields,
    ReservationError,
    ReservationPaymentError,
    findNamedAvailabilityConflict,
    hasReservationEnded,
    validateReservation,
    withStandardCheckTimes,
    type ReservationInput
} from "./reservation.service.js";
import { createReservationNotification } from "./notification.service.js";

type CombinedReservationInput = Omit<ReservationInput, "user_id"> & { user_id?: string };

const validateStaffCustomerTarget = async (userId: string, actorRole: string) => {
    if (!["staff", "admin"].includes(actorRole.toLowerCase())) return;
    if (!userId) throw new ReservationError("user_id must identify an existing Customer user");
    const { data, error } = await supabase.from("user")
        .select("user_id,role!inner(role_name)")
        .eq("user_id", userId)
        .eq("role.role_name", "Customer")
        .maybeSingle();
    if (error && error.code !== "PGRST116") throw error;
    if (!data) throw new ReservationError("user_id must identify an existing Customer user");
};

export const getCombinedBookings = async (filters: { status?: string | undefined; user_id?: string | undefined }) => {
    let query = supabase.from("combined_booking").select("*, user(*), reservation(*, restaurant_table(restaurant_id))").order("created_at", { ascending: false });
    if (filters.status) query = query.eq("status", filters.status);
    if (filters.user_id) query = query.eq("user_id", filters.user_id);
    const { data, error } = await query;
    if (error) throw error;
    return data;
};

export const getCombinedBookingById = async (id: number) => {
    const { data, error } = await supabase.from("combined_booking").select("*, user(*), reservation(*)").eq("combined_booking_id", id).single();
    if (error) throw error;
    return data;
};

export const getCombinedBookingReservations = async (id: number) => {
    const { data, error } = await supabase.from("reservation").select("*, room(*), restaurant_table(*)").eq("combined_booking_id", id).order("created_at", { ascending: true });
    if (error) throw error;
    return data;
};

const validateCombinedChildren = async (userId: string, children: unknown) => {
    if (!Array.isArray(children) || children.length !== 2) {
        throw new ReservationError("A combined booking must contain exactly one HOTEL and one RESTAURANT reservation");
    }
    const childTypes = children.map((reservation: unknown) =>
        reservation && typeof reservation === "object" && "reservation_type" in reservation && typeof reservation.reservation_type === "string"
            ? reservation.reservation_type.toUpperCase()
            : ""
    );
    if (childTypes.filter((type: string) => type === "HOTEL").length !== 1 ||
        childTypes.filter((type: string) => type === "RESTAURANT").length !== 1) {
        throw new ReservationError("A combined booking must contain exactly one HOTEL and one RESTAURANT reservation");
    }
    if (!userId) throw new ReservationError("user_id is required");
    for (const reservation of children) rejectBookingAmountFields(reservation);

    const normalized = (children as CombinedReservationInput[]).map((reservation) => ({
        ...reservation,
        user_id: reservation.user_id ?? userId,
        reservation_type: reservation.reservation_type.toUpperCase(),
        status: "Pending"
    })) as ReservationInput[];

    for (const reservation of normalized) {
        await validateReservation(reservation);
        parseSeniorPwdDiscount(reservation.senior_pwd_discount, reservation.reservation_type);
    }

    const hotelReservation = normalized.find((reservation) => reservation.reservation_type === "HOTEL");
    const restaurantReservation = normalized.find((reservation) => reservation.reservation_type === "RESTAURANT");
    const mismatchMessage = "Room and table must belong to the same hotel";
    if (!hotelReservation?.room_id || !restaurantReservation?.table_id) throw new ReservationError(mismatchMessage);
    if (!hotelReservation.check_in_date || !hotelReservation.check_out_date || !restaurantReservation.reservation_date ||
        restaurantReservation.reservation_date < hotelReservation.check_in_date || restaurantReservation.reservation_date > hotelReservation.check_out_date) {
        throw new ReservationError("Dining date must be within the hotel stay", 400);
    }

    const { data: rooms, error: roomError } = await supabase.from("room").select("hotel_id").eq("room_id", hotelReservation.room_id);
    if (roomError) throw roomError;
    const { data: tables, error: tableError } = await supabase.from("restaurant_table").select("restaurant_id").eq("table_id", restaurantReservation.table_id);
    if (tableError) throw tableError;
    const restaurantId = tables?.[0]?.restaurant_id;
    const { data: restaurants, error: restaurantError } = restaurantId
        ? await supabase.from("restaurant").select("hotel_id").eq("restaurant_id", restaurantId)
        : { data: null, error: null };
    if (restaurantError) throw restaurantError;
    const roomHotelId = rooms?.[0]?.hotel_id;
    const restaurantHotelId = restaurants?.[0]?.hotel_id;
    if (roomHotelId === null || roomHotelId === undefined || restaurantHotelId === null || restaurantHotelId === undefined || roomHotelId !== restaurantHotelId) {
        throw new ReservationError(mismatchMessage);
    }

    for (let index = 0; index < normalized.length; index += 1) {
        for (let otherIndex = index + 1; otherIndex < normalized.length; otherIndex += 1) {
            const left = normalized[index];
            const right = normalized[otherIndex];
            if (!left || !right) continue;
            const sameRoom = left.room_id !== null && left.room_id !== undefined && left.room_id === right.room_id;
            const sameTable = left.table_id !== null && left.table_id !== undefined && left.table_id === right.table_id;
            const hotelConflict = sameRoom && left.check_in_date && left.check_out_date && right.check_in_date && right.check_out_date && left.check_in_date < right.check_out_date && left.check_out_date > right.check_in_date;
            const restaurantConflict = sameTable && left.reservation_date === right.reservation_date && left.start_time && left.end_time && right.start_time && right.end_time && left.start_time < right.end_time && left.end_time > right.start_time;
            if (hotelConflict || restaurantConflict) throw new ReservationError("Combined booking contains overlapping reservations", 409);
        }
    }
    return normalized.map(withStandardCheckTimes);
};

export const createCombinedBooking = async (payload: {
    user_id: string;
    status?: string;
    mock_payment?: unknown;
    reservations?: CombinedReservationInput[];
}, changedBy = payload.user_id, actorRole = "Customer") => {
    rejectDirectPaymentFields(payload);
    const payment = mockPaymentFields(payload.mock_payment);
    await validateStaffCustomerTarget(payload.user_id, actorRole);
    if (payload.status && payload.status !== "Pending") throw new ReservationError("New combined bookings must start with Pending status");
    const validatedReservations = await validateCombinedChildren(payload.user_id, payload.reservations ?? []);
    requireCustomerMockPayment(payload.mock_payment, actorRole);
    const paid = payment.payment_status === "paid";
    const amounts = await Promise.all(validatedReservations.map((reservation) =>
        bookingAmountsFor(reservation, parseSeniorPwdDiscount(reservation.senior_pwd_discount, reservation.reservation_type), paid)));
    const reservations = validatedReservations.map((reservation, index) => ({
        reservation_type: reservation.reservation_type,
        room_id: reservation.room_id ?? null,
        table_id: reservation.table_id ?? null,
        check_in_date: reservation.check_in_date ?? null,
        check_out_date: reservation.check_out_date ?? null,
        reservation_date: reservation.reservation_date ?? null,
        start_time: reservation.start_time ?? null,
        end_time: reservation.end_time ?? null,
        check_in_time: reservation.check_in_time ?? null,
        check_out_time: reservation.check_out_time ?? null,
        special_request: reservation.special_request ?? null,
        ...payment,
        ...amounts[index]
    }));
    const { data: combinedBooking, error } = await supabase.rpc("create_combined_booking", {
        p_reservations: reservations,
        p_user_id: payload.user_id
    });
    if (error) {
        if (error.code === "23P01") {
            const namedConflict = await findNamedAvailabilityConflict(validatedReservations);
            throw new ReservationError(namedConflict ?? "This room or table is already booked for that time.", 409);
        }
        if (error.code === "22023") throw new ReservationError(error.message, 400);
        if (error.code === "42501") throw new ReservationError(error.message, 403);
        throw error;
    }
    if (!combinedBooking || !Array.isArray(combinedBooking.reservations)) {
        throw new Error("Combined booking RPC returned an invalid result");
    }
    const createdReservations = combinedBooking.reservations as Array<{ user_id: string; reservation_id: number; reservation_type: string; room_id?: number | null }>;
    const roomReservation = createdReservations.find((reservation) => reservation.reservation_type.toUpperCase() === "HOTEL" && reservation.room_id != null);
    if (!roomReservation) throw new Error("Combined booking RPC did not return its room reservation");

    await createReservationNotification({
        userId: combinedBooking.user_id ?? payload.user_id,
        reservationId: roomReservation.reservation_id,
        type: "RESERVATION_CREATED",
        combinedBookingId: combinedBooking.combined_booking_id
    });

    return { ...combinedBooking, reservations: createdReservations };
};

export const createHotelRestaurantCombinedBooking = async (payload: {
    user_id: string;
    status?: string;
    mock_payment?: unknown;
    hotel_reservation: Omit<CombinedReservationInput, "reservation_type" | "table_id" | "user_id" | "status">;
    restaurant_reservation: Omit<CombinedReservationInput, "reservation_type" | "room_id" | "user_id" | "status">;
}, changedBy = payload.user_id, actorRole = "Customer") => {
    return createCombinedBooking({
        user_id: payload.user_id,
        ...(payload.status ? { status: payload.status } : {}),
        ...(payload.mock_payment !== undefined ? { mock_payment: payload.mock_payment } : {}),
        reservations: [
            { ...payload.hotel_reservation, reservation_type: "HOTEL", table_id: null },
            { ...payload.restaurant_reservation, reservation_type: "RESTAURANT", room_id: null }
        ]
    }, changedBy, actorRole);
};

export const updateCombinedBooking = async (id: number, combinedBooking: { user_id?: string; status?: string }, changedBy: string) => {
    if (Object.hasOwn(combinedBooking, "mock_payment")) throw new ReservationPaymentError("Invalid mock payment", 400);
    rejectDirectPaymentFields(combinedBooking);
    if (Object.hasOwn(combinedBooking, "status")) {
        throw new ReservationError("Status must be changed using the dedicated status endpoint");
    }
    const update = { ...combinedBooking };
    if (Object.keys(update).length === 0) return getCombinedBookingById(id);

    const { data, error } = await supabase.from("combined_booking").update(update).eq("combined_booking_id", id).select().single();
    if (error) throw error;
    return data;
};

export const deleteCombinedBooking = async (id: number, changedBy: string) => changeCombinedBookingStatus(id, { status: "Cancelled", remarks: "Combined booking cancelled" }, changedBy);

export const changeCombinedBookingStatus = async (id: number, payload: { status: string; remarks?: string }, changedBy: string, now = new Date()) => {
    if (payload.status === "Completed") {
        const { data: current, error: currentError } = await supabase.from("combined_booking")
            .select("status, reservation(*)")
            .eq("combined_booking_id", id).maybeSingle();
        if (currentError) throw currentError;
        if (current?.status === "Confirmed") {
            const children = current.reservation ?? [];
            const hotel = children.find((reservation: ReservationInput) => reservation.reservation_type?.toUpperCase() === "HOTEL");
            const dining = children.find((reservation: ReservationInput) => reservation.reservation_type?.toUpperCase() === "RESTAURANT");
            if (!hotel || !dining || !hasReservationEnded(hotel, now) || !hasReservationEnded(dining, now)) {
                throw new ReservationError("Combined booking can only be completed after both reservations end.");
            }
        }
    }
    const { data, error } = await supabase.rpc("change_combined_booking_status_with_history", {
        p_combined_booking_id: id,
        p_status: payload.status,
        p_remarks: payload.remarks ?? null,
        p_changed_by: changedBy
    });
    if (error) throw mapStatusHistoryRpcError(error, "Combined booking not found", "Invalid combined booking status transition");

    const result = data as {
        combined_booking: Record<string, unknown>;
        reservations: Array<{ reservation_id: number; user_id: string }>;
    };
    if (result.reservations.length) {
        const { data: reservations, error: reservationsError } = await supabase.from("reservation")
            .select("reservation_id, reservation_type")
            .in("reservation_id", result.reservations.map((reservation) => reservation.reservation_id));
        if (reservationsError) throw reservationsError;
        const roomReservation = (reservations ?? []).find((reservation) => String(reservation.reservation_type).toUpperCase() === "HOTEL");
        if (!roomReservation) throw new Error("Combined booking room reservation was not found");
        const notificationType = {
            Confirmed: "RESERVATION_CONFIRMED",
            Rejected: "RESERVATION_REJECTED",
            Cancelled: "RESERVATION_CANCELLED",
            Completed: "RESERVATION_COMPLETED"
        } as const;
        const ownerId = typeof result.combined_booking.user_id === "string"
            ? result.combined_booking.user_id
            : result.reservations[0]?.user_id;
        if (!ownerId) throw new Error("Combined booking notification owner was not returned");
        await createReservationNotification({
            userId: ownerId,
            reservationId: roomReservation.reservation_id,
            type: notificationType[payload.status as keyof typeof notificationType],
            combinedBookingId: Number(result.combined_booking.combined_booking_id ?? id)
        });
    }

    return result.combined_booking;
};
