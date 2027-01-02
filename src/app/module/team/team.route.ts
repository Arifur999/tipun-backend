import { Router } from "express";
import { checkOwner } from "../../middleware/checkCustomer.js";
import { validateRequest } from "../../middleware/validateRequest.js";
import { webOnly } from "../../middleware/webOnly.js";
import { TeamController } from "./team.controller.js";
import { TeamValidation } from "./team.validation.js";

const router = Router();

router.use(webOnly, checkOwner);

router.get("/", TeamController.get);
router.post("/invites", validateRequest(TeamValidation.invite), TeamController.invite);
router.delete("/invites/:id", TeamController.takeBack);
router.post("/members/:id/allow", validateRequest(TeamValidation.allow), TeamController.allow);
router.post("/members/:id/stop", TeamController.stop);
router.delete("/members/:id", TeamController.remove);

export const TeamRoutes = router;
