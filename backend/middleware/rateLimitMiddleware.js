const rateLimit = require("express-rate-limit");

const createLimiter = (limit, message) => rateLimit({
  windowMs: 15 * 60 * 1000,
  limit,
  standardHeaders: true,
  legacyHeaders: false,
  message: { success: false, message }
});

const doctorRegistrationLimiter = createLimiter(5, "Too many registration attempts. Please try again later.");
const doctorOtpLimiter = createLimiter(10, "Too many OTP verification attempts. Please try again later.");
const doctorLoginLimiter = createLimiter(10, "Too many Doctor login attempts. Please try again later.");
const hubLoginLimiter = createLimiter(10, "Too many login attempts. Please try again later.");
const adminOtpRequestLimiter = createLimiter(3, "Too many Admin OTP requests. Please try again later.");
const adminOtpVerifyLimiter = createLimiter(5, "Too many Admin OTP verification attempts. Please try again later.");
const doctorForgotPasswordLimiter = createLimiter(3, "Too many password reset requests. Please try again later.");
const doctorPasswordResetLimiter = createLimiter(5, "Too many password reset attempts. Please try again later.");

module.exports = {
  doctorRegistrationLimiter,
  doctorOtpLimiter,
  doctorLoginLimiter,
  hubLoginLimiter,
  adminOtpRequestLimiter,
  adminOtpVerifyLimiter,
  doctorForgotPasswordLimiter,
  doctorPasswordResetLimiter
};
