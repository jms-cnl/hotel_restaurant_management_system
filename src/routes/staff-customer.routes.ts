import { Router } from "express";
import { getStaffCustomersController } from "../controllers/staff-customer.controller.js";
import { authenticate, requireRole } from "../middleware/auth.middleware.js";

const router = Router();
router.use(authenticate);
router.get("/", requireRole("Staff", "Admin"), getStaffCustomersController);

export default router;
