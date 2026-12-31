import { Router } from "express";
import { checkAuth } from "../../middleware/checkAuth.js";
import { validateRequest } from "../../middleware/validateRequest.js";
import { webOnly } from "../../middleware/webOnly.js";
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

router.get("/me", checkAuth(), AuthController.me);
router.post("/logout", AuthController.logout);

router.post("/email/resend", checkAuth(), AuthController.resendConfirmMail);
router.post("/email/confirm", validateRequest(AuthValidation.confirmEmail), AuthController.confirmEmail);

router.post("/password/forgot", validateRequest(AuthValidation.forgotPassword), AuthController.forgotPassword);
router.post("/password/reset", validateRequest(AuthValidation.resetPassword), AuthController.resetPassword);

export const AuthRoutes = router;
