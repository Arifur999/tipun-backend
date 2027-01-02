import express, { Router } from "express";
import { checkCustomer } from "../../middleware/checkCustomer.js";
import { validateRequest } from "../../middleware/validateRequest.js";
import { webOnly } from "../../middleware/webOnly.js";
import { ContactController } from "./contacts.controller.js";
import { ContactValidation } from "./contacts.validation.js";

const router = Router();

router.use(webOnly, checkCustomer);
// A list of 10,000 people is large. It is read only after we know who sends it.
router.use(express.json({ limit: "3mb" }));

router.get("/lists", ContactController.lists);
router.post("/lists", validateRequest(ContactValidation.list), ContactController.saveList);
router.get("/lists/:id", ContactController.list);
router.put("/lists/:id", validateRequest(ContactValidation.listName), ContactController.renameList);
router.delete("/lists/:id", ContactController.deleteList);
router.get("/lists/:id/people", ContactController.people);
router.post("/lists/:id/people", validateRequest(ContactValidation.person), ContactController.addPerson);
router.post("/lists/:id/people/many", validateRequest(ContactValidation.people), ContactController.addPeople);
router.delete("/lists/:id/people/:personId", ContactController.removePerson);

router.get("/stopped", ContactController.stopped);
router.post("/stopped", validateRequest(ContactValidation.stopped), ContactController.stopNumber);
router.delete("/stopped/:id", ContactController.allowNumber);

export const ContactRoutes = router;
