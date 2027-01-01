import { Router } from "express";
import { checkCustomer } from "../../middleware/checkCustomer.js";
import { validateRequest } from "../../middleware/validateRequest.js";
import { webOnly } from "../../middleware/webOnly.js";
import { WalletController } from "./wallet.controller.js";
import { WalletValidation } from "./wallet.validation.js";

const router = Router();

router.use(webOnly, checkCustomer);

router.get("/", WalletController.wallet);
router.get("/entries", WalletController.entries);
router.get("/payouts", WalletController.payouts);
router.post("/payouts", validateRequest(WalletValidation.payout), WalletController.askPayout);
router.put("/low-balance", validateRequest(WalletValidation.lowBalance), WalletController.setLowBalance);
router.get("/recharges", WalletController.recharges);
router.post("/recharges", validateRequest(WalletValidation.recharge), WalletController.startRecharge);
router.get("/recharges/:id", WalletController.recharge);
router.post("/recharges/:id/cancel", WalletController.cancelRecharge);
router.post("/recharges/:id/test", validateRequest(WalletValidation.testResult), WalletController.testResult);

export const WalletRoutes = router;
