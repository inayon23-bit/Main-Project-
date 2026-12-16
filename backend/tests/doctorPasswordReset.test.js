require("dotenv").config();

const mongoose = require("mongoose");
const crypto = require("crypto");
const bcrypt = require("bcryptjs");
const Doctor = require("../models/Doctor");
const { resetDoctorPassword } = require("../controllers/authController");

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

async function call(body) {
  const req = { body };
  const res = mockResponse();
  await resetDoctorPassword(req, res);
  return res;
}

function hashOTP(otp) {
  return crypto.createHash("sha256").update(otp).digest("hex");
}

async function main() {
  const suffix = Date.now().toString();
  let doctor;

  try {
    await mongoose.connect(process.env.MONGODB_URI);
    console.log("MONGODB CONNECTION: PASS");

    doctor = await Doctor.create({
      name: "TEST Password Reset",
      degree: "MBBS",
      bmdcNumber: `TEST-RESET-${suffix}`,
      email: `test_reset_${suffix}@example.com`,
      whatsapp: "000000001",
      password: await bcrypt.hash("OldPassword123", 12),
      bmdcCertificate: {
        original: {
          public_id: `test-reset-bmdc-${suffix}`,
          resource_type: "raw",
          type: "test"
        }
      },
      nidDocument: {
        original: {
          public_id: `test-reset-nid-${suffix}`,
          resource_type: "raw",
          type: "test"
        }
      },
      isEmailVerified: true,
      approvalStatus: "approved",
      isActive: true
    });

    console.log("TEST DOCTOR CREATED: PASS");

    const expiredOtp = "123456";
    doctor.passwordResetOtpHash = hashOTP(expiredOtp);
    doctor.passwordResetOtpExpiresAt = new Date(Date.now() - 60000);
    doctor.passwordResetOtpAttempts = 0;
    await doctor.save();

    const expired = await call({
      email: doctor.email,
      otp: expiredOtp,
      newPassword: "NewPassword123"
    });

    if (expired.statusCode !== 400) {
      throw new Error("Expired OTP was not rejected");
    }
    console.log("EXPIRED OTP BLOCK: PASS");

    const validOtp = "654321";
    doctor.passwordResetOtpHash = hashOTP(validOtp);
    doctor.passwordResetOtpExpiresAt = new Date(Date.now() + 300000);
    doctor.passwordResetOtpAttempts = 0;
    await doctor.save();

    const wrongOtp = await call({
      email: doctor.email,
      otp: "111111",
      newPassword: "NewPassword123"
    });

    if (wrongOtp.statusCode !== 400) {
      throw new Error("Wrong OTP was not rejected");
    }
    console.log("WRONG OTP BLOCK: PASS");

    const savedAfterWrong = await Doctor.findById(doctor._id)
      .select("+passwordResetOtpHash");

    if (savedAfterWrong.passwordResetOtpAttempts !== 1) {
      throw new Error("Wrong OTP attempt was not recorded");
    }
    console.log("OTP ATTEMPT COUNTER: PASS");

    const reset = await call({
      email: doctor.email,
      otp: validOtp,
      newPassword: "NewPassword123"
    });

    if (reset.statusCode !== 200) {
      throw new Error(
        "Valid OTP reset failed: HTTP " +
        reset.statusCode +
        " - " +
        JSON.stringify(reset.body)
      );
    }
    console.log("PASSWORD RESET: PASS");

    const savedDoctor = await Doctor.findById(doctor._id)
      .select("+password +passwordResetOtpHash");

    if (
      !(await bcrypt.compare("NewPassword123", savedDoctor.password))
    ) {
      throw new Error("New password verification failed");
    }
    console.log("NEW PASSWORD DATABASE VERIFICATION: PASS");

    if (
      savedDoctor.passwordResetOtpHash ||
      savedDoctor.passwordResetOtpExpiresAt ||
      savedDoctor.passwordResetOtpAttempts !== 0
    ) {
      throw new Error("OTP data was not cleared after reset");
    }
    console.log("OTP DATA CLEARANCE: PASS");

    console.log("FINAL RESULT: ALL TESTS PASSED");
  } catch (error) {
    console.error("TEST FAILED:", error.message);
    process.exitCode = 1;
  } finally {
    try {
      if (doctor) await Doctor.deleteOne({ _id: doctor._id });
      console.log("TEMP TEST DATA CLEANUP: DONE");
    } catch (error) {
      console.error("CLEANUP ERROR:", error.message);
      process.exitCode = 1;
    }

    await mongoose.disconnect();
  }
}

main();
