import { Router } from "express";
import { getAvailabilityController, getRoomCalendarController } from "../controllers/availability.controller.js";
import { authenticate, requireRole } from "../middleware/auth.middleware.js";

const router = Router();

router.use(authenticate);
router.get("/", requireRole("Customer", "Staff", "Admin"), getAvailabilityController);
router.get("/calendar", requireRole("Customer", "Staff", "Admin"), getRoomCalendarController);

export default router;
