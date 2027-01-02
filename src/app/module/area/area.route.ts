import { Router } from "express";
import { checkSend, checkTeam } from "../../middleware/checkCustomer.js";
import { validateRequest } from "../../middleware/validateRequest.js";
import { webOnly } from "../../middleware/webOnly.js";
import { AreaController } from "./area.controller.js";
import { AreaValidation } from "./area.validation.js";

const router = Router();

router.use(webOnly, checkTeam);

router.get("/", AreaController.list);
router.post("/", checkSend, validateRequest(AreaValidation.ask), AreaController.ask);
router.post("/:id/accept", checkSend, validateRequest(AreaValidation.accept), AreaController.accept);
router.post("/:id/cancel", checkSend, AreaController.cancel);

export const AreaRoutes = router;
