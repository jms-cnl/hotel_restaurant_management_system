import type { Request, Response } from "express";
import { getStaffCustomers } from "../services/staff-customer.service.js";

export const getStaffCustomersController = async (req: Request, res: Response) => {
    try {
        res.json(await getStaffCustomers(String(req.query.q ?? "")));
    } catch (error) {
        console.error(error);
        res.status(500).json({ message: "Failed to retrieve customers" });
    }
};
