import { Router } from "express";
import { checkAuth } from "../../middleware/checkAuth.js";
import { checkCustomer } from "../../middleware/checkCustomer.js";
import { validateRequest } from "../../middleware/validateRequest.js";
import { webOnly } from "../../middleware/webOnly.js";
import { AccountController } from "./account.controller.js";
import { AccountValidation } from "./account.validation.js";

const router = Router();

// A Super Admin has a login to look after as well, so this is not only for customers
router.use(webOnly, checkAuth());

router.get("/", AccountController.get);
router.post("/password", validateRequest(AccountValidation.password), AccountController.password);
router.post("/email", validateRequest(AccountValidation.email), AccountController.email);

router.post("/close", checkCustomer, validateRequest(AccountValidation.close), AccountController.close);

router.delete("/devices", AccountController.logOutOthers);
router.delete("/devices/:id", AccountController.logOutOne);

router.post("/app", validateRequest(AccountValidation.startApp), AccountController.startApp);
router.post("/app/confirm", validateRequest(AccountValidation.confirmApp), AccountController.confirmApp);
router.post("/app/off", validateRequest(AccountValidation.withCode), AccountController.turnOffApp);
router.post("/app/backup-codes", validateRequest(AccountValidation.withCode), AccountController.backupCodes);

export const AccountRoutes = router;
