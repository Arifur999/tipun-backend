import { Router } from "express";
import { checkAuth } from "../../middleware/checkAuth.js";
import { validateRequest } from "../../middleware/validateRequest.js";
import { webOnly } from "../../middleware/webOnly.js";
import { TeamValidation } from "../team/team.validation.js";
import { AuthController } from "./auth.controller.js";
import { AuthValidation } from "./auth.validation.js";

const router = Router();

router.use(webOnly);

router.post("/signup", validateRequest(AuthValidation.signup), AuthController.startSignup);
router.post("/signup/resend", validateRequest(AuthValidation.signupId), AuthController.resendSignupCode);
router.post("/signup/verify", validateRequest(AuthValidation.signupCode), AuthController.finishSignup);

router.post("/login", validateRequest(AuthValidation.login), AuthController.login);
router.post("/login/resend", AuthController.resendLoginCode);
router.post("/login/verify", validateRequest(AuthValidation.loginCode), AuthController.finishLogin);

router.post("/invite", validateRequest(TeamValidation.look), AuthController.lookAtInvite);
router.post("/invite/join", validateRequest(TeamValidation.join), AuthController.join);

router.get("/me", checkAuth(), AuthController.me);
router.post("/logout", AuthController.logout);

router.post("/email/resend", checkAuth(), AuthController.resendConfirmMail);
router.post("/email/confirm", validateRequest(AuthValidation.confirmEmail), AuthController.confirmEmail);

router.post("/password/forgot", validateRequest(AuthValidation.forgotPassword), AuthController.forgotPassword);
router.post("/password/reset", validateRequest(AuthValidation.resetPassword), AuthController.resetPassword);

export const AuthRoutes = router;
