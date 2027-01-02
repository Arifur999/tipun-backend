import express, { Router } from "express";
import { AccountRoutes } from "../module/account/account.route.js";
import { AdminRoutes } from "../module/admin/admin.route.js";
import { ApiKeyRoutes } from "../module/apikey/apikey.route.js";
import { AreaRoutes } from "../module/area/area.route.js";
import { AuthRoutes } from "../module/auth/auth.route.js";
import { CampaignRoutes } from "../module/campaign/campaign.route.js";
import { ContactRoutes } from "../module/contacts/contacts.route.js";
import { HealthRoutes } from "../module/health/health.route.js";
import { KycRoutes } from "../module/kyc/kyc.route.js";
import { NewsRoutes } from "../module/news/news.route.js";
import { OverviewRoutes } from "../module/overview/overview.route.js";
import { ReplyRoutes } from "../module/reply/reply.route.js";
import { SafetyRoutes } from "../module/safety/safety.route.js";
import { SentRoutes } from "../module/sent/sent.route.js";
import { TeamRoutes } from "../module/team/team.route.js";
import { VoiceRoutes } from "../module/voice/voice.route.js";
import { WalletRoutes } from "../module/wallet/wallet.route.js";
import { WebhookRoutes } from "../module/webhook/webhook.route.js";

const router = Router();

const smallBody = express.json({ limit: "20kb" });

const moduleRoutes = [
  { path: "/health", route: HealthRoutes },
  { path: "/auth", route: AuthRoutes },
  { path: "/account", route: AccountRoutes },
  { path: "/safety", route: SafetyRoutes },
  { path: "/news", route: NewsRoutes },
  { path: "/team", route: TeamRoutes },
  { path: "/overview", route: OverviewRoutes },
  { path: "/wallet", route: WalletRoutes },
  { path: "/campaigns", route: CampaignRoutes },
  { path: "/sent", route: SentRoutes },
  { path: "/areas", route: AreaRoutes },
  { path: "/replies", route: ReplyRoutes },
  { path: "/api-keys", route: ApiKeyRoutes },
  { path: "/webhook", route: WebhookRoutes },
  { path: "/admin", route: AdminRoutes },
];

moduleRoutes.forEach(({ path, route }) => router.use(path, smallBody, route));
// These take uploads, so they read larger bodies themselves
router.use("/contacts", ContactRoutes);
router.use("/kyc", KycRoutes);
router.use("/voices", VoiceRoutes);

export const indexRoute = router;
