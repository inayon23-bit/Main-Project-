require("dotenv").config();

const express = require("express");
const http = require("http");
const mongoose = require("mongoose");
const jwt = require("jsonwebtoken");
const bcrypt = require("bcryptjs");

const Doctor = require("../models/Doctor");
const Hub = require("../models/Hub");
const doctorRoutes = require("../routes/doctorRoutes");

async function main() {
  const suffix = Date.now().toString();
  let doctor;
  let hub;
  let server;

  try {
    if (!process.env.MONGODB_URI || !process.env.JWT_SECRET) {
      throw new Error("MONGODB_URI or JWT_SECRET is missing");
    }

    await mongoose.connect(process.env.MONGODB_URI);
    console.log("MONGODB CONNECTION: PASS");

    doctor = await Doctor.create({
      name: "TEST Doctor Profile HTTP",
      degree: "MBBS",
      bmdcNumber: `TEST-PROFILE-HTTP-${suffix}`,
      email: `test_profile_http_${suffix}@example.com`,
      whatsapp: "000000001",
      password: await bcrypt.hash("OldPassword123", 12),
      signature: "PRIVATE-SIGNATURE-TEST",
      signatureFile: {
        provider: "cloudinary",
        key: `private-signature-${suffix}`
      },
      bmdcCertificate: {
        original: {
          public_id: `test-profile-bmdc-${suffix}`,
          resource_type: "raw",
          type: "private"
        }
      },
      nidDocument: {
        original: {
          public_id: `test-profile-nid-${suffix}`,
          resource_type: "raw",
          type: "private"
        }
      },
      otpExpiresAt: new Date(Date.now() + 300000),
      otpAttempts: 2,
      otpLastSentAt: new Date(),
      passwordResetOtpExpiresAt: new Date(Date.now() + 300000),
      passwordResetOtpAttempts: 1,
      passwordResetOtpLastSentAt: new Date(),
      approvalStatus: "approved",
      isActive: true
    });

    hub = await Hub.create({
      name: "TEST Profile Security Hub",
      address: "Test Address",
      contactNumber: "000000002",
      username: `test_profile_hub_${suffix}`,
      password: await bcrypt.hash("HubPassword123", 12),
      isActive: true
    });

    console.log("TEMP DOCTOR AND HUB CREATED: PASS");

    const app = express();
    app.use(express.json());
    app.use("/api/doctors", doctorRoutes);

    server = http.createServer(app);
    await new Promise((resolve, reject) => {
      server.once("error", reject);
      server.listen(0, "127.0.0.1", resolve);
    });

    const baseUrl = `http://127.0.0.1:${server.address().port}/api/doctors`;
    console.log("LOCAL HTTP SERVER: PASS");

    const token = jwt.sign(
      { id: String(doctor._id), role: "doctor" },
      process.env.JWT_SECRET,
      { expiresIn: "5m" }
    );

    const hubToken = jwt.sign(
      { id: String(hub._id), role: "hub" },
      process.env.JWT_SECRET,
      { expiresIn: "5m" }
    );

    async function request(path, options = {}) {
      return fetch(`${baseUrl}${path}`, options);
    }

    let response = await request("/profile");

    if (response.status !== 401) {
      throw new Error(`Missing token expected 401, got ${response.status}`);
    }
    console.log("PROFILE MISSING TOKEN BLOCK: PASS");

    response = await request("/profile", {
      headers: { authorization: "Bearer invalid.token.value" }
    });

    if (response.status !== 401) {
      throw new Error(`Invalid token expected 401, got ${response.status}`);
    }
    console.log("PROFILE INVALID TOKEN BLOCK: PASS");

    response = await request("/profile", {
      headers: { authorization: `Bearer ${hubToken}` }
    });

    if (response.status !== 403) {
      throw new Error(`Hub role expected 403, got ${response.status}`);
    }
    console.log("PROFILE HUB ROLE BLOCK: PASS");

    response = await request("/profile", {
      headers: { authorization: `Bearer ${token}` }
    });

    const profileBody = await response.json();

    if (
      response.status !== 200 ||
      profileBody.success !== true ||
      !profileBody.doctor
    ) {
      throw new Error(`Authorized profile failed: HTTP ${response.status}`);
    }
    console.log("AUTHORIZED DOCTOR PROFILE HTTP: PASS");

    const privateFields = [
      "password",
      "nidDocument",
      "bmdcCertificate",
      "signatureFile",
      "signature",
      "otpHash",
      "otpExpiresAt",
      "otpAttempts",
      "otpLastSentAt",
      "passwordResetOtpHash",
      "passwordResetOtpExpiresAt",
      "passwordResetOtpAttempts",
      "passwordResetOtpLastSentAt"
    ];

    const exposedFields = privateFields.filter(
      field => Object.prototype.hasOwnProperty.call(profileBody.doctor, field)
    );

    if (exposedFields.length) {
      throw new Error(
        "Private profile fields exposed: " + exposedFields.join(", ")
      );
    }
    console.log("DOCTOR PROFILE PRIVATE FIELD PROTECTION: PASS");

    response = await request("/profile", {
      method: "PUT",
      headers: {
        authorization: `Bearer ${token}`,
        "content-type": "application/json"
      },
      body: JSON.stringify({
        name: "TEST Updated Doctor",
        whatsapp: "000000009",
        email: "unauthorized@example.com",
        bmdcNumber: "UNAUTHORIZED"
      })
    });

    const updateBody = await response.json();

    if (
      response.status !== 200 ||
      updateBody.doctor?.name !== "TEST Updated Doctor" ||
      updateBody.doctor?.whatsapp !== "000000009" ||
      updateBody.doctor?.email !== doctor.email ||
      updateBody.doctor?.bmdcNumber !== doctor.bmdcNumber
    ) {
      throw new Error("Profile allowed/restricted field security failed");
    }
    console.log("PROFILE ALLOWED AND RESTRICTED FIELDS: PASS");

    response = await request("/profile", {
      method: "PUT",
      headers: {
        authorization: `Bearer ${token}`,
        "content-type": "application/json"
      },
      body: JSON.stringify({
        signatureFile: {
          provider: "cloudinary",
          key: "attacker-controlled"
        }
      })
    });

    if (response.status !== 400) {
      throw new Error(`Direct signature update expected 400, got ${response.status}`);
    }
    console.log("DIRECT SIGNATURE UPDATE BLOCK: PASS");

    response = await request("/change-password", {
      method: "PUT",
      headers: {
        authorization: `Bearer ${token}`,
        "content-type": "application/json"
      },
      body: JSON.stringify({
        currentPassword: "WrongPassword123",
        newPassword: "NewPassword123"
      })
    });

    if (response.status !== 400) {
      throw new Error(`Wrong current password expected 400, got ${response.status}`);
    }
    console.log("HTTP WRONG CURRENT PASSWORD BLOCK: PASS");

    response = await request("/change-password", {
      method: "PUT",
      headers: {
        authorization: `Bearer ${token}`,
        "content-type": "application/json"
      },
      body: JSON.stringify({
        currentPassword: "OldPassword123",
        newPassword: "NewPassword123"
      })
    });

    if (response.status !== 200) {
      throw new Error(`Valid password change expected 200, got ${response.status}`);
    }

    const savedDoctor = await Doctor.findById(doctor._id).select("+password");

    if (!(await bcrypt.compare("NewPassword123", savedDoctor.password))) {
      throw new Error("HTTP password change database verification failed");
    }
    console.log("HTTP PASSWORD CHANGE AND HASH VERIFICATION: PASS");

    console.log("FINAL RESULT: DOCTOR PROFILE HTTP SECURITY PASSED");

  } catch (error) {
    console.error("TEST FAILED:", error.message);
    process.exitCode = 1;
  } finally {
    if (server) {
      await new Promise(resolve => server.close(resolve));
      console.log("HTTP SERVER CLOSED: DONE");
    }

    try {
      if (doctor) await Doctor.deleteOne({ _id: doctor._id });
      if (hub) await Hub.deleteOne({ _id: hub._id });
      console.log("TEMP DOCTOR AND HUB CLEANUP: DONE");
    } catch (error) {
      console.error("CLEANUP ERROR:", error.message);
      process.exitCode = 1;
    }

    await mongoose.disconnect();
    console.log("MONGODB DISCONNECTED: DONE");
  }
}

main();
