require("dotenv").config();

const mongoose = require("mongoose");
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const Doctor = require("../models/Doctor");
const { loginDoctor } = require("../controllers/authController");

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
  await loginDoctor(req, res);
  return res;
}

async function main() {
  const suffix = Date.now().toString();
  let doctor;

  try {
    await mongoose.connect(process.env.MONGODB_URI);
    console.log("MONGODB CONNECTION: PASS");

    process.env.JWT_SECRET =
      process.env.JWT_SECRET || "doctor-login-test-secret";

    doctor = await Doctor.create({
      name: "TEST Login Doctor",
      degree: "MBBS",
      bmdcNumber: `TEST-LOGIN-${suffix}`,
      email: `test_login_${suffix}@example.com`,
      whatsapp: "000000001",
      password: await bcrypt.hash("DoctorPassword123", 12),
      bmdcCertificate: {
        original: {
          public_id: `test-login-bmdc-${suffix}`,
          resource_type: "raw",
          type: "test"
        }
      },
      nidDocument: {
        original: {
          public_id: `test-login-nid-${suffix}`,
          resource_type: "raw",
          type: "test"
        }
      },
      isEmailVerified: true,
      approvalStatus: "approved",
      isActive: true
    });

    console.log("TEST DOCTOR CREATED: PASS");

    const email = doctor.email;
    const password = "DoctorPassword123";

    const missing = await call({ email });
    if (missing.statusCode !== 400) {
      throw new Error("Missing password was not rejected");
    }
    console.log("MISSING CREDENTIALS BLOCK: PASS");

    const wrongPassword = await call({
      email,
      password: "WrongPassword123"
    });

    if (wrongPassword.statusCode !== 401) {
      throw new Error("Wrong password was not rejected");
    }
    console.log("WRONG PASSWORD BLOCK: PASS");

    doctor.isEmailVerified = false;
    await doctor.save();

    const unverified = await call({ email, password });
    if (unverified.statusCode !== 403) {
      throw new Error("Unverified email login was not blocked");
    }
    console.log("EMAIL VERIFICATION BLOCK: PASS");

    doctor.isEmailVerified = true;
    doctor.approvalStatus = "pending";
    await doctor.save();

    const pending = await call({ email, password });
    if (pending.statusCode !== 403) {
      throw new Error("Pending doctor login was not blocked");
    }
    console.log("PENDING APPROVAL BLOCK: PASS");

    doctor.approvalStatus = "rejected";
    await doctor.save();

    const rejected = await call({ email, password });
    if (rejected.statusCode !== 403) {
      throw new Error("Rejected doctor login was not blocked");
    }
    console.log("REJECTED DOCTOR BLOCK: PASS");

    doctor.approvalStatus = "approved";
    doctor.isActive = false;
    await doctor.save();

    const inactive = await call({ email, password });
    if (inactive.statusCode !== 403) {
      throw new Error("Inactive doctor login was not blocked");
    }
    console.log("INACTIVE DOCTOR BLOCK: PASS");

    doctor.isActive = true;
    await doctor.save();

    const valid = await call({
      email: email.toUpperCase(),
      password
    });

    if (valid.statusCode !== 200 || !valid.body.token) {
      throw new Error(
        "Valid login failed: " +
        valid.statusCode +
        " " +
        JSON.stringify(valid.body)
      );
    }
    console.log("VALID DOCTOR LOGIN: PASS");

    const decoded = jwt.verify(
      valid.body.token,
      process.env.JWT_SECRET
    );

    if (
      decoded.id !== doctor._id.toString() ||
      decoded.role !== "doctor"
    ) {
      throw new Error("JWT payload is incorrect");
    }
    console.log("JWT TOKEN VERIFICATION: PASS");

    if (
      valid.body.doctor.password ||
      valid.body.doctor.otpHash
    ) {
      throw new Error("Private fields exposed in login response");
    }
    console.log("LOGIN RESPONSE PRIVACY: PASS");

    console.log("FINAL RESULT: ALL TESTS PASSED");

  } catch (error) {
    console.error("TEST FAILED:", error.message);
    process.exitCode = 1;
  } finally {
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
  }
}

main();
