import { Router } from "express";
import { checkOwner, checkTeam } from "../../middleware/checkCustomer.js";
import { validateRequest } from "../../middleware/validateRequest.js";
import { webOnly } from "../../middleware/webOnly.js";
import { SafetyController } from "./safety.controller.js";
import { SafetyValidation } from "./safety.validation.js";

const router = Router();

router.use(webOnly, checkTeam);

router.get("/", SafetyController.get);
router.post("/stop", SafetyController.stop);
router.post("/allow", checkOwner, validateRequest(SafetyValidation.allow), SafetyController.allow);
router.put("/limit", checkOwner, validateRequest(SafetyValidation.limit), SafetyController.setLimit);
router.get("/warning", SafetyController.warning);
router.get("/activity", SafetyController.activity);

export const SafetyRoutes = router;
