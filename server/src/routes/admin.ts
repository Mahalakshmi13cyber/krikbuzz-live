import { Router } from "express";
import { Role } from "@prisma/client";
import { requireAuth, requireRole } from "../middleware/auth";

export const adminRouter = Router();

adminRouter.use(requireAuth, requireRole(Role.admin));

adminRouter.get("/ping", (req, res) => {
  res.status(200).json({ ok: true, role: req.user!.role });
});
