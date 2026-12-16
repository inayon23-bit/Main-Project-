
const express = require("express");
const router = express.Router();

const {
  registerDoctor,
  verifyDoctorOTP,
  loginDoctor,
  loginHub,
  requestAdminOTP,
  verifyAdminOTP,
  requestDoctorPasswordResetOTP,
  resetDoctorPassword
} = require("../controllers/authController");

const upload = require("../middleware/uploadMiddleware");
const { verifyFileTypes } = require("../middleware/uploadMiddleware");

const {
  doctorRegistrationLimiter,
  doctorOtpLimiter,
  doctorLoginLimiter,
  hubLoginLimiter,
  adminOtpRequestLimiter,
  adminOtpVerifyLimiter,
  doctorForgotPasswordLimiter,
  doctorPasswordResetLimiter
} = require("../middleware/rateLimitMiddleware");

// Doctor Registration
router.post(
  "/doctor/register",
  doctorRegistrationLimiter,
  upload.fields([
    { name: "nidDocument", maxCount: 1 },
    { name: "bmdcCertificate", maxCount: 1 }
  ]),
  verifyFileTypes,
  registerDoctor
);

// Doctor OTP Verification
router.post(
  "/doctor/verify-otp",
  doctorOtpLimiter,
  verifyDoctorOTP
);

// Doctor Login
router.post(
  "/doctor/login",
  doctorLoginLimiter,
  loginDoctor
);

// Hub Login
router.post(
  "/hub/login",
  hubLoginLimiter,
  loginHub
);

// Admin OTP Request
router.post(
  "/admin/request-otp",
  adminOtpRequestLimiter,
  requestAdminOTP
);

// Admin OTP Verification
router.post(
  "/admin/verify-otp",
  adminOtpVerifyLimiter,
  verifyAdminOTP,
  requestDoctorPasswordResetOTP,
  resetDoctorPassword
);


// Doctor Forgot Password
router.post("/doctor/forgot-password", doctorForgotPasswordLimiter, requestDoctorPasswordResetOTP);

// Doctor Reset Password
router.post("/doctor/reset-password", doctorPasswordResetLimiter, resetDoctorPassword);

module.exports = router;
