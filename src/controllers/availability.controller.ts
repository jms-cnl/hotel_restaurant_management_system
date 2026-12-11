import type { Request, Response } from "express";
import { RestaurantAccessError } from "../middleware/restaurant-access.middleware.js";
import { ReservationError } from "../services/reservation.service.js";
import { getRoomCalendar, getUnavailableResources } from "../services/availability.service.js";

export const getAvailabilityController = async (req: Request, res: Response) => {
    try {
        res.json(await getUnavailableResources(req.query as Record<string, unknown>, req));
    } catch (error) {
        if (error instanceof ReservationError || error instanceof RestaurantAccessError) {
            res.status(error.statusCode).json({ message: error.message });
            return;
        }
        console.error(error);
        res.status(500).json({ message: "Failed to check availability" });
    }
};

export const getRoomCalendarController = async (req: Request, res: Response) => {
    try {
        res.json(await getRoomCalendar(req.query as Record<string, unknown>, req));
    } catch (error) {
        if (error instanceof ReservationError) {
            res.status(error.statusCode).json({ message: error.message });
            return;
        }
        console.error(error);
        res.status(500).json({ message: "Failed to load the room calendar" });
    }
};
