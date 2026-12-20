require("dotenv").config();
const mongoose = require("mongoose");
const jwt = require("jsonwebtoken");
const express = require("express");
const http = require("http");

const Hub = require("../models/Hub");
const Doctor = require("../models/Doctor");
const Patient = require("../models/Patient");
const Prescription = require("../models/Prescription");
const storage = require("../services/storage/storageService");
const routes = require("../routes/prescriptionRoutes");

let server, baseUrl, calls = 0;
const originalAccess = storage.createTemporaryAccessUrl;

function check(ok, label) {
  if (!ok) throw new Error(label + ": FAIL");
  console.log(label + ": PASS");
}

function makeToken(id, role) {
  return jwt.sign({ id: String(id), role }, process.env.JWT_SECRET, {
    expiresIn: "10m"
  });
}

async function get(path, auth) {
  const headers = {};
  if (auth) headers.Authorization = `Bearer ${auth}`;
  const response = await fetch(baseUrl + path, { headers });
  let body = {};
  try { body = await response.json(); } catch (_) {}
  return { status: response.status, body };
}

async function main() {
  const suffix = Date.now().toString();
  let h1, h2, d1, d2, patient, p1, p2;

  try {
    if (!process.env.MONGODB_URI) throw new Error("MONGODB_URI missing");
    if (!process.env.JWT_SECRET) throw new Error("JWT_SECRET missing");

    await mongoose.connect(process.env.MONGODB_URI);
    console.log("MONGODB CONNECTION: PASS");

    storage.createTemporaryAccessUrl = async () => {
      calls++;
      return {
        url: "https://test.invalid/private.pdf",
        expiresAt: new Date(Date.now() + 300000)
      };
    };

    h1 = await Hub.create({
      name: "TEST RX Hub 1",
      address: "Test Address 1",
      contactNumber: "100000001",
      username: `rxh1_${suffix}`,
      password: "TestPassword123"
    });

    h2 = await Hub.create({
      name: "TEST RX Hub 2",
      address: "Test Address 2",
      contactNumber: "100000002",
      username: `rxh2_${suffix}`,
      password: "TestPassword123"
    });

    const documentData = {
      original: {
        public_id: `test-rx-${suffix}`,
        resource_type: "raw",
        type: "test"
      }
    };

    d1 = await Doctor.create({
      name: "TEST RX Doctor 1",
      degree: "MBBS",
      bmdcNumber: `RXD1-${suffix}`,
      email: `rxd1_${suffix}@example.com`,
      whatsapp: "100000001",
      password: "TestPassword123",
      bmdcCertificate: documentData,
      nidDocument: documentData,
      approvalStatus: "approved",
      isActive: true,
      assignedHubs: [h1._id]
    });

    d2 = await Doctor.create({
      name: "TEST RX Doctor 2",
      degree: "MBBS",
      bmdcNumber: `RXD2-${suffix}`,
      email: `rxd2_${suffix}@example.com`,
      whatsapp: "100000002",
      password: "TestPassword123",
      bmdcCertificate: documentData,
      nidDocument: documentData,
      approvalStatus: "approved",
      isActive: true,
      assignedHubs: [h2._id]
    });

    patient = await Patient.create({
      patientId: `RXP-${suffix}`,
      name: "TEST RX Patient",
      age: 30,
      mobile: "123456789",
      hub: h1._id,
      createdBy: h1._id
    });

    p1 = await Prescription.create({
      patient: patient._id,
      doctor: d1._id,
      hub: h1._id,
      visitType: "new",
      status: "completed",
      doctorSnapshot: {
        name: d1.name,
        degree: d1.degree,
        signatureFile: {
          provider: "cloudinary",
          key: `private/signature-${suffix}.webp`
        }
      },
      prescriptionFile: {
        provider: "cloudinary",
        key: `private/prescription-${suffix}.pdf`,
        resourceType: "raw",
        accessType: "private",
        format: "pdf",
        bytes: 12000,
        mimeType: "application/pdf",
        isVerified: true
      }
    });

    p2 = await Prescription.create({
      patient: patient._id,
      doctor: d1._id,
      hub: h1._id,
      visitType: "follow-up",
      status: "completed"
    });

    const app = express();
    app.use(express.json());
    app.use("/api/prescriptions", routes);

    server = http.createServer(app);
    await new Promise((resolve, reject) => {
      server.once("error", reject);
      server.listen(0, "127.0.0.1", resolve);
    });

    baseUrl = `http://127.0.0.1:${server.address().port}`;
    console.log("TEST DATA AND HTTP SERVER: PASS");

    const tH1 = makeToken(h1._id, "hub");
    const tH2 = makeToken(h2._id, "hub");
    const tD1 = makeToken(d1._id, "doctor");
    const tD2 = makeToken(d2._id, "doctor");
    const pdf = `/api/prescriptions/${p1._id}/pdf`;

    let r = await get(pdf);
    check(r.status === 401, "PDF ACCESS WITHOUT TOKEN BLOCK");

    r = await get("/api/prescriptions/not-valid/pdf", tH1);
    check(r.status === 400, "INVALID PRESCRIPTION ID BLOCK");

    const before = calls;
    r = await get(pdf, tH2);
    check(r.status === 403, "OTHER HUB PDF ACCESS BLOCK");
    check(calls === before, "OTHER HUB STORAGE ACCESS BLOCK");

    r = await get(pdf, tD2);
    check(r.status === 403, "UNASSIGNED DOCTOR PDF ACCESS BLOCK");
    check(calls === before, "UNASSIGNED DOCTOR STORAGE ACCESS BLOCK");

    r = await get(pdf, tH1);
    check(r.status === 200, "OWN HUB PDF ACCESS ALLOWED");
    check(r.body.downloadUrl === "https://test.invalid/private.pdf",
      "TEMPORARY PDF URL RETURNED");

    r = await get(pdf, tD1);
    check(r.status === 200, "ASSIGNED DOCTOR PDF ACCESS ALLOWED");

    const beforeMissing = calls;
    r = await get(`/api/prescriptions/${p2._id}/pdf`, tH1);
    check(r.status === 404, "MISSING VERIFIED PDF BLOCK");
    check(calls === beforeMissing, "MISSING PDF STORAGE ACCESS BLOCK");

    const history = `/api/prescriptions/patient/${patient._id}`;

    r = await get(history, tH1);
    check(r.status === 200, "OWN HUB PATIENT HISTORY ALLOWED");

    const historyText = JSON.stringify(r.body);
    check(
      !historyText.includes("prescriptionFile") &&
      !historyText.includes("signatureFile") &&
      !historyText.includes("downloadUrl"),
      "PATIENT HISTORY PRIVATE FILE DATA HIDDEN"
    );

    r = await get(history, tH2);
    check(r.status === 403, "OTHER HUB PATIENT HISTORY BLOCK");

    r = await get(history, tD2);
    check(r.status === 403, "UNASSIGNED DOCTOR PATIENT HISTORY BLOCK");

    r = await get(history, tD1);
    check(r.status === 200, "ASSIGNED DOCTOR PATIENT HISTORY ALLOWED");

    r = await get("/api/prescriptions/patient/invalid-id", tH1);
    check(r.status === 400, "INVALID PATIENT ID BLOCK");

    console.log("\nPRESCRIPTION ACCESS SECURITY TEST: PASS");

  } catch (error) {
    console.error("\nPRESCRIPTION ACCESS SECURITY TEST: FAIL");
    console.error(error.stack || error.message);
    process.exitCode = 1;

  } finally {
    storage.createTemporaryAccessUrl = originalAccess;

    if (server) {
      await new Promise(resolve => server.close(resolve));
    }

    for (const [Model, doc] of [
      [Prescription, p1], [Prescription, p2],
      [Patient, patient], [Doctor, d1], [Doctor, d2],
      [Hub, h1], [Hub, h2]
    ]) {
      if (doc) {
        try {
          await Model.deleteOne({ _id: doc._id });
        } catch (error) {
          console.error("CLEANUP ERROR:", error.message);
          process.exitCode = 1;
        }
      }
    }

    if (mongoose.connection.readyState !== 0) {
      await mongoose.disconnect();
    }

    console.log("TEST DATA CLEANUP: DONE");
    console.log("MONGODB DISCONNECTED: DONE");
  }
}

main();
