import { Router } from "express";
import { checkSend, checkTeam } from "../../middleware/checkCustomer.js";
import { validateRequest } from "../../middleware/validateRequest.js";
import { webOnly } from "../../middleware/webOnly.js";
import { CampaignController } from "./campaign.controller.js";
import { CampaignValidation } from "./campaign.validation.js";

const router = Router();

router.use(webOnly, checkTeam);

router.get("/", CampaignController.campaigns);
router.post("/", validateRequest(CampaignValidation.campaign), CampaignController.create);
router.get("/:id", CampaignController.campaign);
router.put("/:id", validateRequest(CampaignValidation.campaign), CampaignController.change);
router.delete("/:id", CampaignController.remove);
router.post("/:id/test", checkSend, CampaignController.test);
router.post("/:id/start", checkSend, validateRequest(CampaignValidation.start), CampaignController.start);
router.post("/:id/move", validateRequest(CampaignValidation.move), CampaignController.move);
router.post("/:id/cancel", checkSend, CampaignController.cancel);
router.get("/:id/people", CampaignController.people);
router.get("/:id/everyone", CampaignController.everyone);

export const CampaignRoutes = router;
