import { Router } from "express";
import { checkOwner, checkTeam } from "../../middleware/checkCustomer.js";
import { validateRequest } from "../../middleware/validateRequest.js";
import { webOnly } from "../../middleware/webOnly.js";
import { WalletController } from "./wallet.controller.js";
import { WalletValidation } from "./wallet.validation.js";

const router = Router();

router.use(webOnly, checkTeam);

router.get("/", WalletController.wallet);
router.get("/entries", WalletController.entries);
router.get("/payouts", checkOwner, WalletController.payouts);
router.post("/payouts", checkOwner, validateRequest(WalletValidation.payout), WalletController.askPayout);
router.put("/low-balance", checkOwner, validateRequest(WalletValidation.lowBalance), WalletController.setLowBalance);
router.get("/recharges", WalletController.recharges);
router.post("/recharges", validateRequest(WalletValidation.recharge), WalletController.startRecharge);
router.get("/recharges/:id", WalletController.recharge);
router.post("/recharges/:id/cancel", WalletController.cancelRecharge);
router.post("/recharges/:id/test", validateRequest(WalletValidation.testResult), WalletController.testResult);

export const WalletRoutes = router;
