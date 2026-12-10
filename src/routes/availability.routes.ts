import { Router } from "express";
import { getAvailabilityController } from "../controllers/availability.controller.js";
import { authenticate, requireRole } from "../middleware/auth.middleware.js";

const router = Router();

router.use(authenticate);
router.get("/", requireRole("Customer", "Staff", "Admin"), getAvailabilityController);

export default router;
