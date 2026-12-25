require("dotenv").config();

const express = require("express");
const mongoose = require("mongoose");
const jwt = require("jsonwebtoken");

const Admin = require("../models/Admin");
const Doctor = require("../models/Doctor");
const medicineRoutes = require("../routes/medicineRoutes");

const run = async () => {
  let doctor;
  let admin;
  let server;

  const check = (condition, message) => {
    if (!condition) throw new Error(message);
    console.log(`${message}: PASS`);
  };

  try {
    if (!process.env.MONGODB_URI || !process.env.JWT_SECRET) {
      throw new Error("MONGODB_URI or JWT_SECRET is missing");
    }

    await mongoose.connect(process.env.MONGODB_URI);
    console.log("MONGODB CONNECTION: PASS");

    const suffix = Date.now().toString();

    const document = (key) => ({
      original: {
        public_id: key,
        resource_type: "image",
        type: "private",
        format: "jpg",
        provider: "cloudinary",
        key,
        mimeType: "image/jpeg"
      }
    });

    doctor = await Doctor.create({
      name: "Medicine HTTP Test Doctor",
      degree: "MBBS",
      bmdcNumber: `MEDHTTP${suffix}`,
      email: `medicine-http-${suffix}@example.com`,
      whatsapp: "+23055550001",
      password: "TemporaryDoctorPassword123!",
      bmdcCertificate: document(`medicine-http-bmdc-${suffix}`),
      nidDocument: document(`medicine-http-nid-${suffix}`),
      isEmailVerified: true,
      approvalStatus: "approved",
      isActive: true
    });

    admin = await Admin.create({
      email: `medicine-http-admin-${suffix}@example.com`,
      isActive: true
    });

    console.log("TEMP DOCTOR AND ADMIN: PASS");

    const app = express();
    app.use(express.json());
    app.use("/api/medicines", medicineRoutes);

    server = await new Promise((resolve, reject) => {
      const instance = app.listen(0, "127.0.0.1", () => resolve(instance));
      instance.once("error", reject);
    });

    const baseUrl = `http://127.0.0.1:${server.address().port}`;

    const token = (id, role) =>
      jwt.sign({ id: String(id), role }, process.env.JWT_SECRET, {
        expiresIn: "5m"
      });

    const request = (path, authToken, options = {}) => {
      const headers = { ...(options.headers || {}) };
      if (authToken) headers.authorization = `Bearer ${authToken}`;

      return fetch(`${baseUrl}${path}`, {
        ...options,
        headers
      });
    };

    const doctorToken = token(doctor._id, "doctor");
    const adminToken = token(admin._id, "admin");

    let response = await request("/api/medicines", null);
    check(response.status === 401, "HTTP MISSING TOKEN BLOCK");

    response = await request("/api/medicines", doctorToken);
    check(response.status === 200, "HTTP DOCTOR MEDICINE LIST ACCESS");

    response = await request(
      "/api/medicines?search=one&search=two",
      doctorToken
    );
    check(response.status === 400, "HTTP ARRAY SEARCH INPUT BLOCK");

    response = await request(
      `/api/medicines?search=${"a".repeat(101)}`,
      doctorToken
    );
    check(response.status === 400, "HTTP OVERSIZED SEARCH BLOCK");

    response = await request(
      "/api/medicines?search=tablet",
      doctorToken
    );
    check(response.status === 200, "HTTP NORMAL SEARCH ACCEPTED");

    response = await request(
      "/api/medicines/suggest",
      doctorToken,
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          brandName: ["Invalid", "Array"],
          genericName: "Test Generic"
        })
      }
    );
    check(response.status === 400, "HTTP ARRAY BRAND NAME BLOCK");

    response = await request(
      "/api/medicines/suggest",
      doctorToken,
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          brandName: "Test Brand",
          genericName: "Test Generic",
          dosageOptions: "not-an-array"
        })
      }
    );
    check(response.status === 400, "HTTP INVALID DOSAGE OPTIONS BLOCK");

    response = await request(
      "/api/medicines/suggest",
      doctorToken,
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          brandName: "Test Brand",
          genericName: "Test Generic",
          dosageForm: "invalid-form"
        })
      }
    );
    check(response.status === 400, "HTTP INVALID DOSAGE FORM BLOCK");

    response = await request(
      "/api/medicines",
      doctorToken,
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          brandName: "Forbidden",
          genericName: "Forbidden"
        })
      }
    );
    check(response.status === 403, "HTTP DOCTOR ADMIN-ONLY CREATE BLOCK");

    response = await request(
      "/api/medicines",
      adminToken,
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          brandName: "Invalid Admin Medicine",
          genericName: "Invalid Generic",
          mealInstructions: {}
        })
      }
    );
    check(response.status === 400, "HTTP INVALID MEAL INSTRUCTIONS BLOCK");

    console.log("FINAL RESULT: MEDICINE HTTP SECURITY TESTS PASSED");

  } catch (error) {
    console.error("MEDICINE HTTP SECURITY TEST FAILED:", error.message);
    process.exitCode = 1;

  } finally {
    if (server) {
      await new Promise(resolve => server.close(resolve));
      console.log("LOCAL HTTP SERVER CLOSED: DONE");
    }

    if (doctor) {
      await Doctor.deleteOne({ _id: doctor._id });
      console.log("TEMP DOCTOR CLEANUP: DONE");
    }

    if (admin) {
      await Admin.deleteOne({ _id: admin._id });
      console.log("TEMP ADMIN CLEANUP: DONE");
    }

    if (mongoose.connection.readyState !== 0) {
      await mongoose.disconnect();
      console.log("MONGODB DISCONNECTED: DONE");
    }
  }
};

run();
