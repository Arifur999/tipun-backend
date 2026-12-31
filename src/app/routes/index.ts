import { Router } from "express";
import { AuthRoutes } from "../module/auth/auth.route.js";
import { HealthRoutes } from "../module/health/health.route.js";
import { WalletRoutes } from "../module/wallet/wallet.route.js";

const router = Router();

const moduleRoutes = [
  { path: "/health", route: HealthRoutes },
  { path: "/auth", route: AuthRoutes },
  { path: "/wallet", route: WalletRoutes },
];

moduleRoutes.forEach(({ path, route }) => router.use(path, route));

export const indexRoute = router;
