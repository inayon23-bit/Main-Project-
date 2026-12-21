require("dotenv").config();

const express = require("express");
const http = require("http");
const mongoose = require("mongoose");
const crypto = require("crypto");
const bcrypt = require("bcryptjs");

const Doctor = require("../models/Doctor");
const authRoutes = require("../routes/authRoutes");

const hashOTP = (otp) =>
  crypto.createHash("sha256").update(String(otp)).digest("hex");

async function main() {
  const suffix = Date.now().toString();
  let doctor;
  let server;

  try {
    await mongoose.connect(process.env.MONGODB_URI);
    console.log("MONGODB CONNECTION: PASS");

    doctor = await Doctor.create({
      name: "TEST Password Reset HTTP",
      degree: "MBBS",
      bmdcNumber: `TEST-RESET-HTTP-${suffix}`,
      email: `test_reset_http_${suffix}@example.com`,
      whatsapp: "000000001",
      password: await bcrypt.hash("OldPassword123", 12),
      bmdcCertificate: {
        original: {
          public_id: `test-reset-http-bmdc-${suffix}`,
          resource_type: "raw",
          type: "test"
        }
      },
      nidDocument: {
        original: {
          public_id: `test-reset-http-nid-${suffix}`,
          resource_type: "raw",
          type: "test"
        }
      },
      isEmailVerified: true,
      approvalStatus: "approved",
      isActive: true
    });

    console.log("TEST DOCTOR CREATED: PASS");

    const app = express();
    app.use(express.json());
    app.use("/api/auth", authRoutes);

    server = http.createServer(app);
    await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));

    const baseUrl = `http://127.0.0.1:${server.address().port}/api/auth`;
    console.log("LOCAL HTTP SERVER: PASS");

    async function post(path, body) {
      const response = await fetch(`${baseUrl}${path}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body)
      });

      return {
        status: response.status,
        body: await response.json()
      };
    }

    const unknownEmail = await post("/doctor/forgot-password", {
      email: `unknown_${suffix}@example.com`
    });

    if (
      unknownEmail.status !== 200 ||
      !unknownEmail.body.success
    ) {
      throw new Error("Unknown email response may reveal account existence");
    }
    console.log("FORGOT PASSWORD ACCOUNT ENUMERATION PROTECTION: PASS");

    const invalidPayload = await post("/doctor/reset-password", {
      email: doctor.email,
      otp: "123",
      newPassword: "short"
    });

    if (invalidPayload.status !== 400) {
      throw new Error("Invalid reset payload was not rejected");
    }
    console.log("INVALID RESET INPUT BLOCK: PASS");

    const validOtp = "654321";
    doctor.passwordResetOtpHash = hashOTP(validOtp);
    doctor.passwordResetOtpExpiresAt = new Date(Date.now() + 300000);
    doctor.passwordResetOtpAttempts = 0;
    doctor.passwordResetOtpLastSentAt = new Date();
    await doctor.save();

    const wrongOtp = await post("/doctor/reset-password", {
      email: doctor.email,
      otp: "111111",
      newPassword: "NewPassword123"
    });

    if (wrongOtp.status !== 400) {
      throw new Error("Wrong OTP was not rejected");
    }
    console.log("WRONG OTP HTTP BLOCK: PASS");

    const afterWrong = await Doctor.findById(doctor._id)
      .select("+passwordResetOtpHash");

    if (afterWrong.passwordResetOtpAttempts !== 1) {
      throw new Error("Wrong OTP attempt was not recorded");
    }
    console.log("HTTP OTP ATTEMPT COUNTER: PASS");

    const reset = await post("/doctor/reset-password", {
      email: doctor.email,
      otp: validOtp,
      newPassword: "NewPassword123"
    });

    if (reset.status !== 200 || !reset.body.success) {
      throw new Error(
        "Valid HTTP password reset failed: " +
        reset.status + " " + JSON.stringify(reset.body)
      );
    }
    console.log("VALID PASSWORD RESET HTTP: PASS");

    const savedDoctor = await Doctor.findById(doctor._id)
      .select("+password +passwordResetOtpHash");

    if (!(await bcrypt.compare("NewPassword123", savedDoctor.password))) {
      throw new Error("New password hash verification failed");
    }
    console.log("NEW PASSWORD HASH VERIFICATION: PASS");

    if (
      savedDoctor.passwordResetOtpHash ||
      savedDoctor.passwordResetOtpExpiresAt ||
      savedDoctor.passwordResetOtpAttempts !== 0 ||
      savedDoctor.passwordResetOtpLastSentAt
    ) {
      throw new Error("Reset OTP data was not fully cleared");
    }
    console.log("RESET OTP DATA CLEARANCE: PASS");

    console.log("FINAL RESULT: PASSWORD RESET HTTP SECURITY PASSED");
  } catch (error) {
    console.error("TEST FAILED:", error.message);
    process.exitCode = 1;
  } finally {
    if (server) {
      await new Promise((resolve) => server.close(resolve));
      console.log("HTTP SERVER CLOSED: DONE");
    }

    try {
      if (doctor) {
        await Doctor.deleteOne({ _id: doctor._id });
      }
      console.log("TEMP TEST DATA CLEANUP: DONE");
    } catch (error) {
      console.error("CLEANUP ERROR:", error.message);
      process.exitCode = 1;
    }

    await mongoose.disconnect();
    console.log("MONGODB DISCONNECTED: DONE");
  }
}

main();
