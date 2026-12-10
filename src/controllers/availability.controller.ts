import type { Request, Response } from "express";
import { RestaurantAccessError } from "../middleware/restaurant-access.middleware.js";
import { ReservationError } from "../services/reservation.service.js";
import { getUnavailableResources } from "../services/availability.service.js";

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
