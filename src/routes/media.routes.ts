import { Router } from "express";
import type { NextFunction, Request, Response } from "express";
import multer from "multer";
import { authenticate, optionalAuthenticate, requireRole } from "../middleware/auth.middleware.js";
import {
    requireRestaurantAccess,
    restaurantIdFromMediaEntityParam,
    restaurantIdsFromMediaRecord
} from "../middleware/restaurant-access.middleware.js";
import {
    deleteMediaController,
    getMediaController,
    replaceMediaController,
    setPrimaryMediaController,
    updateMediaOrderController,
    uploadMediaController
} from "../controllers/media.controller.js";

const router = Router();
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 5 * 1024 * 1024, files: 1 } });
const parseUpload = (req: Request, res: Response, next: NextFunction) => {
    upload.single("file")(req, res, (error: unknown) => {
        if (!error) { next(); return; }
        if (error instanceof multer.MulterError && error.code === "LIMIT_FILE_SIZE") {
            res.status(413).json({ message: "Image must be 5 MB or smaller" });
            return;
        }
        res.status(400).json({ message: "Invalid image upload" });
    });
};

router.get("/:entityType/:entityId", optionalAuthenticate, getMediaController);
router.post("/:entityType/:entityId", authenticate, requireRole("Admin"), requireRestaurantAccess(restaurantIdFromMediaEntityParam), parseUpload, uploadMediaController);
router.put("/:id/file", authenticate, requireRole("Admin"), requireRestaurantAccess(restaurantIdsFromMediaRecord), parseUpload, replaceMediaController);
router.patch("/:id/primary", authenticate, requireRole("Admin"), requireRestaurantAccess(restaurantIdsFromMediaRecord), setPrimaryMediaController);
router.patch("/:id/order", authenticate, requireRole("Admin"), requireRestaurantAccess(restaurantIdsFromMediaRecord), updateMediaOrderController);
router.delete("/:id", authenticate, requireRole("Admin"), requireRestaurantAccess(restaurantIdsFromMediaRecord), deleteMediaController);

export default router;
