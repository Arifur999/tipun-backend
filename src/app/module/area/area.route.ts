import { Router } from "express";
import { checkCustomer } from "../../middleware/checkCustomer.js";
import { validateRequest } from "../../middleware/validateRequest.js";
import { webOnly } from "../../middleware/webOnly.js";
import { AreaController } from "./area.controller.js";
import { AreaValidation } from "./area.validation.js";

const router = Router();

router.use(webOnly, checkCustomer);

router.get("/", AreaController.list);
router.post("/", validateRequest(AreaValidation.ask), AreaController.ask);
router.post("/:id/accept", validateRequest(AreaValidation.accept), AreaController.accept);
router.post("/:id/cancel", AreaController.cancel);

export const AreaRoutes = router;
