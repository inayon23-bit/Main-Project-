require("dotenv").config();

const mongoose = require("mongoose");
const Module = require("module");
const crypto = require("crypto");
const jwt = require("jsonwebtoken");

const testEmail = `phase7-admin-${Date.now()}@example.test`;
const testJwtSecret = "phase7-admin-otp-test-secret";

process.env.ADMIN_EMAIL = testEmail;
process.env.JWT_SECRET = testJwtSecret;

let capturedOtp = null;

const originalLoad = Module._load;

Module._load = function(request, parent, isMain) {
  if (
    parent &&
    parent.filename.endsWith("/controllers/authController.js") &&
    request === "../config/email"
  ) {
    return {
      sendOTPEmail: async (email, otp) => {
        if (email !== testEmail) {
          throw new Error("Unexpected OTP recipient");
        }
        capturedOtp = otp;
      },
      sendPasswordResetOTPEmail: async () => {}
    };
  }

  return originalLoad.apply(this, arguments);
};

const {
  requestAdminOTP,
  verifyAdminOTP
} = require("../controllers/authController");

Module._load = originalLoad;

const Admin = require("../models/Admin");

function mockResponse() {
  return {
    statusCode: 200,
    body: null,
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(data) {
      this.body = data;
      return this;
    }
  };
}

async function call(handler, body = {}) {
  const req = { body };
  const res = mockResponse();
  await handler(req, res);
  return res;
}

async function main() {
  let admin = null;

  try {
    if (!process.env.MONGODB_URI) {
      throw new Error("MONGODB_URI is not configured");
    }

    await mongoose.connect(process.env.MONGODB_URI);
    console.log("MONGODB CONNECTION: PASS");

    const request = await call(requestAdminOTP);

    if (
      request.statusCode !== 200 ||
      !capturedOtp ||
      !/^\d{6}$/.test(capturedOtp)
    ) {
      throw new Error("Admin OTP request failed");
    }
    console.log("ADMIN OTP REQUEST: PASS");
    console.log("MOCK EMAIL DELIVERY: PASS");

    admin = await Admin.findOne({ email: testEmail }).select("+otpHash");

    if (!admin || !admin.otpHash || admin.otpHash === capturedOtp) {
      throw new Error("OTP hash was not stored correctly");
    }
    console.log("OTP HASH STORAGE: PASS");

    if (
      !admin.otpExpiresAt ||
      admin.otpExpiresAt <= new Date() ||
      admin.otpExpiresAt > new Date(Date.now() + 6 * 60 * 1000)
    ) {
      throw new Error("OTP expiry time is incorrect");
    }
    console.log("FIVE-MINUTE OTP EXPIRY: PASS");

    const wrong = await call(verifyAdminOTP, { otp: "111111" });

    if (wrong.statusCode !== 400) {
      throw new Error("Invalid OTP was not rejected");
    }

    admin = await Admin.findOne({ email: testEmail }).select("+otpHash");

    if (admin.otpAttempts !== 1) {
      throw new Error("Wrong OTP attempt was not recorded");
    }
    console.log("INVALID OTP BLOCK: PASS");
    console.log("OTP ATTEMPT COUNTER: PASS");

    admin.otpExpiresAt = new Date(Date.now() - 60000);
    await admin.save();

    const expired = await call(verifyAdminOTP, { otp: capturedOtp });

    if (expired.statusCode !== 400) {
      throw new Error("Expired OTP was not rejected");
    }

    admin = await Admin.findOne({ email: testEmail }).select("+otpHash");

    if (admin.otpHash || admin.otpExpiresAt) {
      throw new Error("Expired OTP data was not cleared");
    }
    console.log("EXPIRED OTP BLOCK AND CLEARANCE: PASS");

    const secondRequest = await call(requestAdminOTP);

    if (secondRequest.statusCode !== 200 || !capturedOtp) {
      throw new Error("New OTP request failed");
    }
    console.log("NEW OTP REQUEST AFTER EXPIRY: PASS");

    for (let i = 0; i < 5; i++) {
      const result = await call(verifyAdminOTP, { otp: "111111" });

      if (result.statusCode !== 400) {
        throw new Error(`Wrong OTP attempt ${i + 1} was not rejected`);
      }
    }

    const blocked = await call(verifyAdminOTP, { otp: "111111" });

    if (blocked.statusCode !== 429) {
      throw new Error("OTP maximum-attempt protection failed");
    }
    console.log("FIVE-ATTEMPT LIMIT: PASS");
    console.log("MAXIMUM ATTEMPT BLOCK: PASS");

    const thirdRequest = await call(requestAdminOTP);

    if (thirdRequest.statusCode !== 200 || !capturedOtp) {
      throw new Error("OTP renewal after attempt limit failed");
    }

    const valid = await call(verifyAdminOTP, { otp: capturedOtp });

    if (
      valid.statusCode !== 200 ||
      !valid.body ||
      !valid.body.token ||
      valid.body.admin.email !== testEmail
    ) {
      throw new Error("Valid Admin OTP verification failed");
    }
    console.log("VALID ADMIN OTP: PASS");

    const decoded = jwt.verify(valid.body.token, testJwtSecret);

    if (
      decoded.role !== "admin" ||
      String(decoded.id) !== String(admin._id)
    ) {
      throw new Error("Admin JWT claims are incorrect");
    }
    console.log("ADMIN JWT ROLE AND ID: PASS");

    admin = await Admin.findOne({ email: testEmail }).select("+otpHash");

    if (
      admin.otpHash ||
      admin.otpExpiresAt ||
      admin.otpAttempts !== 0 ||
      !admin.lastLoginAt
    ) {
      throw new Error("Successful OTP data cleanup failed");
    }
    console.log("SUCCESSFUL OTP DATA CLEARANCE: PASS");

    const repeated = await call(verifyAdminOTP, { otp: capturedOtp });

    if (repeated.statusCode !== 400) {
      throw new Error("Reused OTP was not rejected");
    }
    console.log("OTP REUSE BLOCK: PASS");

    console.log("FINAL RESULT: ALL ADMIN OTP TESTS PASSED");

  } catch (error) {
    console.error("TEST FAILED:", error.message);
    process.exitCode = 1;
  } finally {
    try {
      await Admin.deleteOne({ email: testEmail });
      console.log("TEMP ADMIN DATA CLEANUP: DONE");
    } catch (error) {
      console.error("CLEANUP ERROR:", error.message);
      process.exitCode = 1;
    }

    await mongoose.disconnect();
  }
}

main();
