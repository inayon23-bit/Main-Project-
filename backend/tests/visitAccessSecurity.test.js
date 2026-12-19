require("dotenv").config();

const express = require("express");
const mongoose = require("mongoose");
const jwt = require("jsonwebtoken");

const Admin = require("../models/Admin");
const Doctor = require("../models/Doctor");
const Hub = require("../models/Hub");
const Patient = require("../models/Patient");
const Queue = require("../models/Queue");
const Visit = require("../models/Visit");
require("../models/Prescription");
const visitRoutes = require("../routes/visitRoutes");

const run = async () => {
  const createdAdmins = [];
  const createdDoctors = [];
  const createdHubs = [];
  const createdPatients = [];
  const createdQueues = [];
  const createdVisits = [];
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

    const suffix = `${Date.now()}${Math.floor(Math.random() * 1000)}`;

    const hubA = await Hub.create({
      name: "Visit Security Hub A",
      address: "Temporary Address A",
      contactNumber: `+230${String(suffix).slice(-8)}`,
      username: `visitA${suffix}`,
      password: "TemporaryHubPassword123!",
      isActive: true
    });
    createdHubs.push(hubA._id);

    const hubB = await Hub.create({
      name: "Visit Security Hub B",
      address: "Temporary Address B",
      contactNumber: `+230${String(suffix + 1).slice(-8)}`,
      username: `visitB${suffix}`,
      password: "TemporaryHubPassword123!",
      isActive: true
    });
    createdHubs.push(hubB._id);

    const doctor = await Doctor.create({
      name: "Visit Security Doctor",
      degree: "MBBS",
      bmdcNumber: `VISIT${suffix}`,
      email: `visit-doctor-${suffix}@example.com`,
      whatsapp: `+230${String(suffix + 2).slice(-8)}`,
      password: "TemporaryDoctorPassword123!",
      bmdcCertificate: {
        original: {
          public_id: `visit-bmdc-${suffix}`,
          resource_type: "raw",
          type: "private"
        }
      },
      nidDocument: {
        original: {
          public_id: `visit-nid-${suffix}`,
          resource_type: "image",
          type: "private"
        }
      },
      isEmailVerified: true,
      approvalStatus: "approved",
      isActive: true,
      assignedHubs: [hubA._id]
    });
    createdDoctors.push(doctor._id);

    const admin = await Admin.create({
      email: `visit-admin-${suffix}@example.com`,
      isActive: true
    });
    createdAdmins.push(admin._id);

    const patientA = await Patient.create({
      patientId: `VISIT-A-${suffix}`,
      name: "Visit Patient A",
      age: 30,
      gender: "male",
      mobile: "23055550101",
      hub: hubA._id,
      createdBy: hubA._id
    });
    createdPatients.push(patientA._id);

    const patientB = await Patient.create({
      patientId: `VISIT-B-${suffix}`,
      name: "Visit Patient B",
      age: 35,
      gender: "female",
      mobile: "23055550102",
      hub: hubB._id,
      createdBy: hubB._id
    });
    createdPatients.push(patientB._id);

    const createVisit = async (patient, hub, serial, pending = false) => {
      const visitDate = new Date();

      const queue = await Queue.create({
        patient: patient._id,
        doctor: doctor._id,
        hub: hub._id,
        serialNumber: serial,
        serialDate: `2099-01-${String(serial).padStart(2, "0")}`,
        visitType: "new",
        status: "completed",
        visitDate
      });
      createdQueues.push(queue._id);

      const visit = await Visit.create({
        patient: patient._id,
        doctor: doctor._id,
        hub: hub._id,
        queue: queue._id,
        visitType: "new",
        patientSnapshot: { name: patient.name, age: patient.age },
        chiefComplaint: "Temporary test complaint",
        status: "completed",
        visitDate,
        createdBy: hub._id,
        uploadedFiles: [
          {
            originalName: "active-report.pdf",
            fileCategory: "report",
            mimeType: "application/pdf",
            compressionStatus: "optimized",
            deletionStatus: "active",
            optimized: {
              provider: "cloudinary",
              key: `private/test-active-${suffix}-${serial}`,
              mimeType: "application/pdf",
              isVerified: true
            }
          },
          ...(pending ? [{
            originalName: "pending-report.pdf",
            fileCategory: "report",
            mimeType: "application/pdf",
            compressionStatus: "optimized",
            deletionStatus: "pending",
            optimized: {
              provider: "cloudinary",
              key: `private/test-pending-${suffix}-${serial}`,
              mimeType: "application/pdf",
              isVerified: true
            }
          }] : [])
        ]
      });
      createdVisits.push(visit._id);

      await Queue.updateOne(
        { _id: queue._id },
        { $set: { visit: visit._id } }
      );

      return visit;
    };

    await createVisit(patientA, hubA, 1, true);
    await createVisit(patientB, hubB, 2, false);

    console.log("TEMP TEST ACCOUNTS, PATIENTS AND VISITS: PASS");

    const app = express();
    app.use(express.json());
    app.use("/api/visits", visitRoutes);

    server = await new Promise((resolve, reject) => {
      const instance = app.listen(0, "127.0.0.1", () => resolve(instance));
      instance.once("error", reject);
    });

    const baseUrl = `http://127.0.0.1:${server.address().port}`;

    const token = (id, role) =>
      jwt.sign({ id: String(id), role }, process.env.JWT_SECRET, {
        expiresIn: "5m"
      });

    const get = async (patientId, authToken) => {
      const headers = {};
      if (authToken) headers.authorization = `Bearer ${authToken}`;

      return fetch(
        `${baseUrl}/api/visits/patient/${patientId}`,
        { headers }
      );
    };

    let response = await get(patientA.patientId, null);
    check(response.status === 401, "MISSING TOKEN BLOCK");

    response = await get(patientA.patientId, token(hubA._id, "hub"));
    let body = await response.json();

    check(
      response.status === 200 &&
      body.totalVisits === 1 &&
      body.patient?.patientId === patientA.patientId,
      "HUB CAN ACCESS OWN PATIENT VISIT HISTORY"
    );

    check(
      !Object.prototype.hasOwnProperty.call(body.patient || {}, "mobile"),
      "HUB HISTORY RESPONSE HIDES PATIENT MOBILE"
    );

    response = await get(patientB.patientId, token(hubA._id, "hub"));
    check(response.status === 403, "HUB CANNOT ACCESS OTHER HUB VISIT HISTORY");

    response = await get(patientA.patientId, token(doctor._id, "doctor"));
    body = await response.json();

    check(
      response.status === 200 &&
      body.totalVisits === 1,
      "ASSIGNED DOCTOR CAN ACCESS VISIT HISTORY"
    );

    check(
      !Object.prototype.hasOwnProperty.call(body.patient || {}, "mobile"),
      "DOCTOR HISTORY RESPONSE HIDES PATIENT MOBILE"
    );

    response = await get(patientB.patientId, token(doctor._id, "doctor"));
    check(response.status === 403, "DOCTOR CANNOT ACCESS UNASSIGNED HUB HISTORY");

    response = await get(patientA.patientId, token(admin._id, "admin"));
    check(response.status === 403, "ADMIN VISIT HISTORY ACCESS BLOCKED");

    response = await get(`UNKNOWN-${suffix}`, token(hubA._id, "hub"));
    check(response.status === 404, "UNKNOWN PATIENT HISTORY RETURNS 404");

    response = await get(patientA.patientId, token(doctor._id, "doctor"));
    body = await response.json();

    const doctorFiles = body.visits?.[0]?.uploadedFiles || [];

    check(
      doctorFiles.length === 1 &&
      doctorFiles[0].originalName === "active-report.pdf",
      "DOCTOR CANNOT SEE FILE PENDING DELETION"
    );

    check(
      doctorFiles.every(file =>
        !file.optimized &&
        !file.original &&
        !file.compressed &&
        !JSON.stringify(file).includes("private/test-")
      ),
      "DOCTOR RESPONSE HIDES PRIVATE STORAGE IDENTIFIERS"
    );

    response = await get(patientA.patientId, token(hubA._id, "hub"));
    body = await response.json();

    const hubFiles = body.visits?.[0]?.uploadedFiles || [];

    check(
      hubFiles.length === 2 &&
      hubFiles.some(file => file.deletionStatus === "pending"),
      "OWN HUB CAN SEE PENDING DELETION FILE STATUS"
    );

    check(
      hubFiles.every(file =>
        !file.optimized &&
        !file.original &&
        !file.compressed &&
        !JSON.stringify(file).includes("private/test-")
      ),
      "HUB RESPONSE HIDES PRIVATE STORAGE IDENTIFIERS"
    );

    console.log("FINAL RESULT: VISIT ACCESS SECURITY TESTS PASSED");

  } catch (error) {
    console.error("VISIT ACCESS SECURITY TEST FAILED:", error.message);
    process.exitCode = 1;
  } finally {
    if (server) {
      await new Promise(resolve => server.close(resolve));
      console.log("LOCAL HTTP SERVER CLOSED: DONE");
    }

    if (createdVisits.length) {
      await Visit.deleteMany({ _id: { $in: createdVisits } });
      console.log("TEMP VISIT CLEANUP: DONE");
    }

    if (createdQueues.length) {
      await Queue.deleteMany({ _id: { $in: createdQueues } });
      console.log("TEMP QUEUE CLEANUP: DONE");
    }

    if (createdPatients.length) {
      await Patient.deleteMany({ _id: { $in: createdPatients } });
      console.log("TEMP PATIENT CLEANUP: DONE");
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

    if (mongoose.connection.readyState !== 0) {
      await mongoose.disconnect();
      console.log("MONGODB DISCONNECTED: DONE");
    }
  }
};

run();
