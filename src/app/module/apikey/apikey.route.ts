import { Router } from "express";
import { checkCustomer } from "../../middleware/checkCustomer.js";
import { validateRequest } from "../../middleware/validateRequest.js";
import { webOnly } from "../../middleware/webOnly.js";
import { ApiKeyController } from "./apikey.controller.js";
import { ApiKeyValidation } from "./apikey.validation.js";

const router = Router();

router.use(webOnly, checkCustomer);

router.get("/", ApiKeyController.keys);
router.post("/", validateRequest(ApiKeyValidation.create), ApiKeyController.create);
router.get("/:id", ApiKeyController.key);
router.get("/:id/report", ApiKeyController.report);
router.put("/:id", validateRequest(ApiKeyValidation.change), ApiKeyController.change);
router.delete("/:id", ApiKeyController.remove);
router.post("/:id/turn", validateRequest(ApiKeyValidation.turn), ApiKeyController.turn);

export const ApiKeyRoutes = router;
