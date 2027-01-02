import { Router } from "express";
import { checkAdmin } from "../../middleware/checkAdmin.js";
import { validateRequest } from "../../middleware/validateRequest.js";
import { webOnly } from "../../middleware/webOnly.js";
import { NewsValidation } from "../news/news.validation.js";
import { AdminController } from "./admin.controller.js";
import { AdminValidation } from "./admin.validation.js";

const router = Router();

router.use(webOnly, checkAdmin);

router.get("/today", AdminController.today);
router.post("/stop", AdminController.stopAll);
router.post("/allow", validateRequest(AdminValidation.password), AdminController.allowAll);

router.get("/kyc", AdminController.checks);
router.get("/kyc/:id", AdminController.check);
router.post("/kyc/:id/nid", AdminController.showNid);
router.get("/kyc/:id/files/:kind", AdminController.paper);
router.post("/kyc/:id/approve", validateRequest(AdminValidation.approvePapers), AdminController.approvePapers);
router.post("/kyc/:id/send-back", validateRequest(AdminValidation.sendBackPapers), AdminController.sendBackPapers);

router.get("/recharges", AdminController.recharges);
router.post("/recharges/:id/accept", validateRequest(AdminValidation.acceptRecharge), AdminController.acceptRecharge);
router.post("/recharges/:id/close", validateRequest(AdminValidation.reason), AdminController.closeRecharge);

router.get("/payouts", AdminController.payouts);
router.post("/payouts/:id/send", validateRequest(AdminValidation.sendPayout), AdminController.sendPayout);
router.post("/payouts/:id/refuse", validateRequest(AdminValidation.reason), AdminController.refusePayout);

router.get("/campaigns", AdminController.campaigns);
router.post("/campaigns/:id/release", AdminController.releaseCampaign);
router.post("/campaigns/:id/refuse", validateRequest(AdminValidation.refuse), AdminController.refuseCampaign);
router.get("/rules", AdminController.rules);
router.put("/rules", validateRequest(AdminValidation.rules), AdminController.setRules);

router.get("/voices", AdminController.voices);
router.get("/voices/:id/sound", AdminController.voiceSound);
router.post("/voices/:id/approve", AdminController.approveVoice);
router.post("/voices/:id/refuse", validateRequest(AdminValidation.refuse), AdminController.refuseVoice);

router.get("/areas", AdminController.areas);
router.post("/areas/:id/offer", validateRequest(AdminValidation.areaOffer), AdminController.offerArea);
router.post("/areas/:id/refuse", validateRequest(AdminValidation.refuse), AdminController.refuseArea);
router.post("/areas/:id/finish", validateRequest(AdminValidation.areaFinish), AdminController.finishArea);

router.get("/watch", AdminController.watched);
router.post("/watch/:id/fine", validateRequest(AdminValidation.fine), AdminController.watchFine);
router.post("/watch/:id/warn", validateRequest(AdminValidation.warn), AdminController.watchWarn);

router.get("/sent", AdminController.sentTo);

router.get("/customers", AdminController.customers);
router.get("/customers/:id", AdminController.customer);
router.get("/customers/:id/messages", AdminController.messages);
router.post("/customers/:id/suspend", validateRequest(AdminValidation.reason), AdminController.suspend);
router.post("/customers/:id/allow", validateRequest(AdminValidation.password), AdminController.allow);
router.post("/customers/:id/balance", validateRequest(AdminValidation.changeBalance), AdminController.changeBalance);
router.post("/customers/:id/payout", validateRequest(AdminValidation.payout), AdminController.askPayout);
router.post("/customers/:id/campaigns/cancel", AdminController.cancelCampaigns);
router.post("/customers/:id/links/forget", validateRequest(AdminValidation.forgetLink), AdminController.forgetLink);
router.post("/customers/:id/close", validateRequest(AdminValidation.closeAccount), AdminController.closeCustomer);
router.put("/customers/:id/phone", validateRequest(AdminValidation.phone), AdminController.changePhone);
router.put("/customers/:id/email", validateRequest(AdminValidation.email), AdminController.changeEmail);
router.put("/customers/:id/name", validateRequest(AdminValidation.name), AdminController.changeName);
router.put("/customers/:id/prices", validateRequest(AdminValidation.ownPrices), AdminController.setOwnPrices);
router.put("/customers/:id/sender", validateRequest(AdminValidation.sender), AdminController.setSender);
router.post("/customers/:id/app-off", validateRequest(AdminValidation.password), AdminController.turnOffApp);

router.get("/prices", AdminController.prices);
router.put("/prices", validateRequest(AdminValidation.prices), AdminController.savePrices);

router.get("/news", AdminController.news);
router.post("/news", validateRequest(NewsValidation.add), AdminController.addNews);
router.post("/news/:id/end", AdminController.endNews);

router.get("/log", AdminController.log);
router.get("/log/file", AdminController.logFile);

export const AdminRoutes = router;
