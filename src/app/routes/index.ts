import express, { Router } from "express";
import { AuthRoutes } from "../module/auth/auth.route.js";
import { ContactRoutes } from "../module/contacts/contacts.route.js";
import { HealthRoutes } from "../module/health/health.route.js";
import { WalletRoutes } from "../module/wallet/wallet.route.js";

const router = Router();

const smallBody = express.json({ limit: "20kb" });

const moduleRoutes = [
  { path: "/health", route: HealthRoutes },
  { path: "/auth", route: AuthRoutes },
  { path: "/wallet", route: WalletRoutes },
];

moduleRoutes.forEach(({ path, route }) => router.use(path, smallBody, route));
// Takes uploads, so it reads larger bodies itself
router.use("/contacts", ContactRoutes);

export const indexRoute = router;
