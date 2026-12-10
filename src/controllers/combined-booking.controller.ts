import type { Request, Response } from "express";
import {
    changeCombinedBookingStatus,
    createCombinedBooking,
    createHotelRestaurantCombinedBooking,
    deleteCombinedBooking,
    getCombinedBookingById,
    getCombinedBookingReservations,
    getCombinedBookings,
    updateCombinedBooking
} from "../services/combined-booking.service.js";
import { ReservationError, ReservationPaymentError } from "../services/reservation.service.js";
import { getAssignedRestaurantIds } from "../middleware/restaurant-access.middleware.js";

const statusForError = (error: unknown) => error instanceof ReservationError ? error.statusCode : 500;

export const getCombinedBookingsController = async (req: Request, res: Response) => {
    try {
        const combinedBookings = await getCombinedBookings({
            status: req.query.status?.toString(),
            user_id: req.query.user_id?.toString()
        });

        if (req.auth?.roleName.toLowerCase() === "staff") {
            const assignedRestaurantIds = new Set(await getAssignedRestaurantIds(req));
            const staffBookings = (combinedBookings ?? []).flatMap((booking) => {
                const reservations = booking.reservation ?? [];
                if (!reservations.some((reservation: { reservation_type: string }) => String(reservation.reservation_type).toUpperCase() === "HOTEL")) return [];
                const dining = reservations.find((reservation: { reservation_type: string }) => String(reservation.reservation_type).toUpperCase() === "RESTAURANT");
                if (!dining) return [{ ...booking, can_manage: false }];
                const reservation = dining as { restaurant_table?: { restaurant_id?: number } | Array<{ restaurant_id?: number }> | null };
                const table = Array.isArray(reservation.restaurant_table) ? reservation.restaurant_table[0] : reservation.restaurant_table;
                return [{ ...booking, can_manage: table?.restaurant_id !== undefined && assignedRestaurantIds.has(Number(table.restaurant_id)) }];
            });
            res.json(staffBookings);
            return;
        }

        res.json(combinedBookings);
    } catch (error) {
        console.error(error);

        res.status(statusForError(error)).json({
            message: "Failed to retrieve combined bookings"
        });
    }
};

export const getCombinedBookingByIdController = async (req: Request, res: Response) => {
    try {
        const combinedBooking = await getCombinedBookingById(Number(req.params.id));

        res.json(combinedBooking);
    } catch (error) {
        console.error(error);

        res.status(statusForError(error)).json({
            message: "Failed to retrieve combined booking"
        });
    }
};

export const getCombinedBookingReservationsController = async (req: Request, res: Response) => {
    try {
        const reservations = await getCombinedBookingReservations(Number(req.params.id));

        res.json(reservations);
    } catch (error) {
        console.error(error);

        res.status(statusForError(error)).json({
            message: "Failed to retrieve combined booking reservations"
        });
    }
};

export const createCombinedBookingController = async (req: Request, res: Response) => {
    try {
        const combinedBooking = await createCombinedBooking(req.body, req.auth?.user.id ?? "", req.auth?.roleName ?? "");

        res.status(201).json(combinedBooking);
    } catch (error) {
        console.error(error);

        if (error instanceof ReservationPaymentError) {
            res.status(error.statusCode).json({ error: error.message });
            return;
        }

        if (error instanceof ReservationError) {
            res.status(error.statusCode).json({ message: error.message });
            return;
        }

        res.status(500).json({ message: "Failed to create combined booking" });
    }
};

export const createHotelRestaurantCombinedBookingController = async (req: Request, res: Response) => {
    try {
        const combinedBooking = await createHotelRestaurantCombinedBooking(req.body, req.auth?.user.id ?? "", req.auth?.roleName ?? "");

        res.status(201).json(combinedBooking);
    } catch (error) {
        console.error(error);

        if (error instanceof ReservationPaymentError) {
            res.status(error.statusCode).json({ error: error.message });
            return;
        }

        if (error instanceof ReservationError) {
            res.status(error.statusCode).json({ message: error.message });
            return;
        }

        res.status(500).json({ message: "Failed to create combined booking" });
    }
};

export const updateCombinedBookingController = async (req: Request, res: Response) => {
    try {
        const combinedBooking = await updateCombinedBooking(Number(req.params.id), req.body, req.auth?.user.id ?? "");

        res.json(combinedBooking);
    } catch (error) {
        console.error(error);

        if (error instanceof ReservationPaymentError) {
            res.status(error.statusCode).json({ error: error.message });
            return;
        }

        res.status(statusForError(error)).json({
            message: "Failed to update combined booking"
        });
    }
};

export const deleteCombinedBookingController = async (req: Request, res: Response) => {
    try {
        await deleteCombinedBooking(Number(req.params.id), req.auth?.user.id ?? "");

        res.status(204).send();
    } catch (error) {
        console.error(error);

        if (error instanceof ReservationError && error.statusCode === 400) {
            res.status(400).json({ message: "Only Pending or Confirmed bookings can be cancelled" });
            return;
        }

        res.status(statusForError(error)).json({
            message: "Failed to delete combined booking"
        });
    }
};

export const changeCombinedBookingStatusController = async (req: Request, res: Response) => {
    try {
        const combinedBooking = await changeCombinedBookingStatus(Number(req.params.id), req.body, req.auth?.user.id ?? "");

        res.json(combinedBooking);
    } catch (error) {
        console.error(error);

        res.status(statusForError(error)).json({
            message: "Failed to change combined booking status"
        });
    }
};
