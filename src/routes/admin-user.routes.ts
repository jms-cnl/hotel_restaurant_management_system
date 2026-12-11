import { Router } from "express";
import { getAdminUserSummaryController, getAdminUsersController, lookupAdminUserController, updateAdminUserRoleController } from "../controllers/admin-user.controller.js";
import { authenticate, requireRole } from "../middleware/auth.middleware.js";

const router = Router();

router.use(authenticate);
router.get("/", requireRole("Admin"), getAdminUsersController);
router.get("/lookup", requireRole("Admin"), lookupAdminUserController);
router.get("/summary", requireRole("Admin"), getAdminUserSummaryController);
router.patch("/:userId/role", requireRole("Admin"), updateAdminUserRoleController);

export default router;
