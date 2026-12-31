import express, { Router } from "express";
import { checkCustomer } from "../../middleware/checkCustomer.js";
import { webOnly } from "../../middleware/webOnly.js";
import { VoiceController } from "./voice.controller.js";
import { MAX_FILE } from "./voice.limits.js";

const router = Router();

router.use(webOnly, checkCustomer);

router.get("/", VoiceController.voices);
// The file is the whole body, and the name stands in the address: POST /voices?name=Order+confirm
router.post("/", express.raw({ type: "audio/wav", limit: MAX_FILE }), VoiceController.add);
router.get("/:id/sound", VoiceController.sound);
router.delete("/:id", VoiceController.remove);

export const VoiceRoutes = router;
