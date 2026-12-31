import express, { Router } from "express";
import { checkCustomer } from "../../middleware/checkCustomer.js";
import { webOnly } from "../../middleware/webOnly.js";
import { KycController } from "./kyc.controller.js";
import { FILE_TYPES } from "./kyc.files.js";
import { MAX_FILE } from "./kyc.limits.js";

const router = Router();

router.use(webOnly, checkCustomer);

router.get("/", KycController.get);
// The file is the whole body. Nothing of it is read before we know who is there.
router.put("/:step/files/:kind", express.raw({ type: FILE_TYPES, limit: MAX_FILE }), KycController.saveFile);
router.post("/:step", express.json({ limit: "20kb" }), KycController.submit);
router.post("/:step/back", KycController.takeBack);

export const KycRoutes = router;
