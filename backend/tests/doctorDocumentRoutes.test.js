require("dotenv").config();

const express = require("express");
const mongoose = require("mongoose");
const jwt = require("jsonwebtoken");

const Admin = require("../models/Admin");
const Doctor = require("../models/Doctor");
const Hub = require("../models/Hub");
const adminRoutes = require("../routes/adminRoutes");
const cloudinary = require("../config/cloudinary");

const run = async () => {
  const createdAdmins = [];
  const createdDoctors = [];
  const createdHubs = [];
  let server;
  const originalPrivateDownloadUrl = cloudinary.utils.private_download_url;

  try {
    if (!process.env.MONGODB_URI || !process.env.JWT_SECRET) {
      throw new Error("MONGODB_URI or JWT_SECRET is missing");
    }

    await mongoose.connect(process.env.MONGODB_URI);
    console.log("MONGODB CONNECTION: PASS");

    const suffix = `${Date.now()}${Math.floor(Math.random() * 1000)}`;

    const admin = await Admin.create({
      email: `route-admin-${suffix}@example.com`,
      isActive: true
    });
    createdAdmins.push(admin._id);

    const doctor = await Doctor.create({
      name: "Temporary Route Test Doctor",
      degree: "MBBS",
      bmdcNumber: `RT${suffix}`,
      email: `route-doctor-${suffix}@example.com`,
      whatsapp: `+230${String(suffix).slice(-8)}`,
      password: "TemporaryPassword123!",
      approvalStatus: "approved",
      isActive: true,
      bmdcCertificate: {
        original: {
          public_id: `route-test/bmdc-${suffix}`,
          resource_type: "raw",
          type: "private",
          format: "pdf",
          provider: "cloudinary",
          key: `route-test/bmdc-${suffix}`,
          mimeType: "application/pdf"
        }
      },
      nidDocument: {
        original: {
          provider: "cloudinary",
          key: `route-test/nid-${suffix}`,
          public_id: `route-test/nid-${suffix}`,
          resource_type: "image",
          type: "private",
          format: "jpg",
          mimeType: "image/jpeg"
        }
      }
    });
    createdDoctors.push(doctor._id);

    const hub = await Hub.create({
      name: "Temporary Route Test Hub",
      address: "Temporary Test Address",
      contactNumber: `+230${String(suffix).slice(-8)}`,
      username: `routehub${suffix}`,
      password: "TemporaryHubPassword123!",
      isActive: true
    });
    createdHubs.push(hub._id);

    console.log("TEMP TEST ACCOUNTS: PASS");

    cloudinary.utils.private_download_url = (key, format, options) => {
      if (!key || !format || !options?.expires_at) {
        throw new Error("Invalid Cloudinary preview arguments");
      }
      return `https://preview.test/${encodeURIComponent(key)}?format=${encodeURIComponent(format)}`;
    };

    const app = express();
    app.use(express.json());
    app.use("/api/admin", adminRoutes);

    server = await new Promise((resolve, reject) => {
      const instance = app.listen(0, "127.0.0.1", () => resolve(instance));
      instance.once("error", reject);
    });

    const baseUrl = `http://127.0.0.1:${server.address().port}`;
    console.log("LOCAL HTTP SERVER: PASS");

    const makeToken = (id, role) =>
      jwt.sign({ id: String(id), role }, process.env.JWT_SECRET, {
        expiresIn: "5m"
      });

    const requestPreview = async (token) => {
      const headers = {};
      if (token) headers.authorization = `Bearer ${token}`;

      return fetch(
        `${baseUrl}/api/admin/doctors/${doctor._id}/documents/nidDocument/preview`,
        { headers }
      );
    };

    let response = await requestPreview(null);
    if (response.status !== 401) throw new Error(`Missing token expected 401, got ${response.status}`);
    console.log("HTTP MISSING TOKEN BLOCK: PASS");

    response = await requestPreview("invalid.token.value");
    if (response.status !== 401) throw new Error(`Invalid token expected 401, got ${response.status}`);
    console.log("HTTP INVALID TOKEN BLOCK: PASS");

    response = await requestPreview(makeToken(doctor._id, "doctor"));
    if (response.status !== 403) throw new Error(`Doctor role expected 403, got ${response.status}`);
    console.log("HTTP DOCTOR ROLE BLOCK: PASS");

    response = await requestPreview(makeToken(hub._id, "hub"));
    if (response.status !== 403) throw new Error(`Hub role expected 403, got ${response.status}`);
    console.log("HTTP HUB ROLE BLOCK: PASS");

    await Admin.updateOne({ _id: admin._id }, { $set: { isActive: false } });

    response = await requestPreview(makeToken(admin._id, "admin"));
    if (response.status !== 403) throw new Error(`Inactive Admin expected 403, got ${response.status}`);
    console.log("HTTP INACTIVE ADMIN BLOCK: PASS");

    await Admin.updateOne({ _id: admin._id }, { $set: { isActive: true } });

    response = await requestPreview(makeToken(admin._id, "admin"));
    const previewBody = await response.json();

    if (
      response.status !== 200 ||
      previewBody.success !== true ||
      previewBody.documentType !== "nidDocument" ||
      !previewBody.previewUrl?.startsWith("https://preview.test/") ||
      !previewBody.expiresAt
    ) {
      throw new Error(`Active Admin preview failed: HTTP ${response.status}`);
    }

    console.log("HTTP ACTIVE ADMIN PREVIEW: PASS");

    response = await fetch(
      `${baseUrl}/api/admin/doctors/${doctor._id}/documents/nidDocument/verification`,
      {
        method: "PUT",
        headers: {
          authorization: `Bearer ${makeToken(admin._id, "admin")}`,
          "content-type": "application/json"
        },
        body: JSON.stringify({ status: "verified", note: "HTTP route test" })
      }
    );

    const verificationBody = await response.json();
    const savedDoctor = await Doctor.findById(doctor._id);

    if (
      response.status !== 200 ||
      verificationBody.success !== true ||
      verificationBody.document?.status !== "verified" ||
      String(savedDoctor.nidDocument.verification.reviewedBy) !== String(admin._id)
    ) {
      throw new Error(`HTTP verification route failed: ${response.status}`);
    }

    console.log("HTTP ADMIN DOCUMENT VERIFICATION: PASS");
    console.log("HTTP DATABASE REVIEWER SAVE: PASS");

    response = await fetch(
      `${baseUrl}/api/admin/doctors/${doctor._id}/documents/nidDocument/verification`,
      {
        method: "PUT",
        headers: {
          authorization: `Bearer ${makeToken(admin._id, "admin")}`,
          "content-type": "application/json"
        },
        body: JSON.stringify({ status: "invalid" })
      }
    );

    if (response.status !== 400) {
      throw new Error(`Invalid verification status expected 400, got ${response.status}`);
    }

    console.log("HTTP VERIFICATION INPUT VALIDATION: PASS");

    response = await fetch(
      `${baseUrl}/api/admin/doctors/invalid-id/documents/nidDocument/preview`,
      { headers: { authorization: `Bearer ${makeToken(admin._id, "admin")}` } }
    );

    if (response.status !== 400) {
      throw new Error(`Invalid Doctor ID expected 400, got ${response.status}`);
    }

    console.log("HTTP INVALID DOCTOR ID VALIDATION: PASS");
    console.log("FINAL RESULT: HTTP DOCUMENT ROUTE SECURITY PASSED");

  } catch (error) {
    console.error("ROUTE TEST FAILED:", error.message);
    process.exitCode = 1;
  } finally {
    cloudinary.utils.private_download_url = originalPrivateDownloadUrl;

    if (server) {
      await new Promise(resolve => server.close(resolve));
      console.log("LOCAL HTTP SERVER CLOSED: DONE");
    }

    if (createdDoctors.length) {
      await Doctor.deleteMany({ _id: { $in: createdDoctors } });
      console.log("TEMP DOCTOR CLEANUP: DONE");
    }

    if (createdHubs.length) {
      await Hub.deleteMany({ _id: { $in: createdHubs } });
      console.log("TEMP HUB CLEANUP: DONE");
    }

    if (createdAdmins.length) {
      await Admin.deleteMany({ _id: { $in: createdAdmins } });
      console.log("TEMP ADMIN CLEANUP: DONE");
    }

    await mongoose.disconnect();
  }
};

run();
