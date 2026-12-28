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
const storageService = require("../services/storage/storageService");
const uploadRoutes = require("../routes/uploadRoutes");

const run = async () => {
  const ids = {
    admins: [], doctors: [], hubs: [], patients: [], queues: [], visits: []
  };
  let server;
  const originalCreateUrl = storageService.createTemporaryAccessUrl;
  let storageCalls = 0;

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
      name: "Private File Hub A",
      address: "Temporary Address A",
      contactNumber: `+230${String(suffix).slice(-8)}`,
      username: `privateA${suffix}`,
      password: "TemporaryHubPassword123!",
      isActive: true
    });
    ids.hubs.push(hubA._id);

    const hubB = await Hub.create({
      name: "Private File Hub B",
      address: "Temporary Address B",
      contactNumber: `+230${String(suffix + 1).slice(-8)}`,
      username: `privateB${suffix}`,
      password: "TemporaryHubPassword123!",
      isActive: true
    });
    ids.hubs.push(hubB._id);

    const doctor = await Doctor.create({
      name: "Private File Test Doctor",
      degree: "MBBS",
      bmdcNumber: `PRIVATE${suffix}`,
      email: `private-doctor-${suffix}@example.com`,
      whatsapp: `+230${String(suffix + 2).slice(-8)}`,
      password: "TemporaryDoctorPassword123!",
      bmdcCertificate: {
        original: {
          public_id: `private-bmdc-${suffix}`,
          resource_type: "raw",
          type: "private"
        }
      },
      nidDocument: {
        original: {
          public_id: `private-nid-${suffix}`,
          resource_type: "image",
          type: "private"
        }
      },
      isEmailVerified: true,
      approvalStatus: "approved",
      isActive: true,
      assignedHubs: [hubA._id]
    });
    ids.doctors.push(doctor._id);

    const admin = await Admin.create({
      email: `private-admin-${suffix}@example.com`,
      isActive: true
    });
    ids.admins.push(admin._id);

    const patientA = await Patient.create({
      patientId: `PRIVATE-A-${suffix}`,
      name: "Private Test Patient A",
      age: 30,
      gender: "male",
      mobile: "23055550101",
      hub: hubA._id,
      createdBy: hubA._id
    });
    ids.patients.push(patientA._id);

    const patientB = await Patient.create({
      patientId: `PRIVATE-B-${suffix}`,
      name: "Private Test Patient B",
      age: 35,
      gender: "female",
      mobile: "23055550102",
      hub: hubB._id,
      createdBy: hubB._id
    });
    ids.patients.push(patientB._id);

    const createVisit = async (patient, hub, serial, includeInvalid = false) => {
      const visitDate = new Date();
      const queue = await Queue.create({
        patient: patient._id,
        doctor: doctor._id,
        hub: hub._id,
        serialNumber: serial,
        serialDate: `2099-02-${String(serial).padStart(2, "0")}`,
        visitType: "new",
        status: "completed",
        visitDate
      });
      ids.queues.push(queue._id);

      const files = [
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
            bytes: 1234,
            isVerified: true
          }
        },
        {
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
        }
      ];

      if (includeInvalid) {
        files.push({
          originalName: "unverified-report.pdf",
          fileCategory: "report",
          mimeType: "application/pdf",
          compressionStatus: "optimized",
          deletionStatus: "active",
          optimized: {
            provider: "cloudinary",
            key: `private/test-unverified-${suffix}`,
            mimeType: "application/pdf",
            isVerified: false
          }
        });
      }

      const visit = await Visit.create({
        patient: patient._id,
        doctor: doctor._id,
        hub: hub._id,
        queue: queue._id,
        visitType: "new",
        patientSnapshot: { name: patient.name, age: patient.age },
        chiefComplaint: "Temporary security test",
        status: "completed",
        visitDate,
        createdBy: hub._id,
        uploadedFiles: files
      });
      ids.visits.push(visit._id);

      await Queue.updateOne({ _id: queue._id }, { $set: { visit: visit._id } });
      return visit;
    };

    const visitA = await createVisit(patientA, hubA, 1, true);
    const visitB = await createVisit(patientB, hubB, 2);

    console.log("TEMP TEST ACCOUNTS, PATIENTS, VISITS AND FILES: PASS");

    const activeFile = visitA.uploadedFiles[0];
    const pendingFile = visitA.uploadedFiles[1];
    const unverifiedFile = visitA.uploadedFiles[2];

    storageService.createTemporaryAccessUrl = async (asset, seconds) => {
      storageCalls++;
      check(
        asset.isVerified === true && seconds === 300,
        "STORAGE RECEIVES VERIFIED ASSET WITH 300 SECOND EXPIRY"
      );
      return {
        url: "https://example.invalid/signed-test-url",
        expiresAt: new Date(Date.now() + 300000)
      };
    };

    const app = express();
    app.use(express.json());
    app.use("/api/uploads", uploadRoutes);

    server = await new Promise((resolve, reject) => {
      const instance = app.listen(0, "127.0.0.1", () => resolve(instance));
      instance.once("error", reject);
    });

    const baseUrl = `http://127.0.0.1:${server.address().port}`;

    const token = (id, role) =>
      jwt.sign({ id: String(id), role }, process.env.JWT_SECRET, {
        expiresIn: "5m"
      });

    const getFile = (visitId, fileId, authToken) => {
      const headers = {};
      if (authToken) headers.authorization = `Bearer ${authToken}`;
      return fetch(
        `${baseUrl}/api/uploads/visits/${visitId}/files/${fileId}`,
        { headers }
      );
    };

    let response = await getFile(visitA._id, activeFile._id, null);
    check(response.status === 401, "MISSING TOKEN BLOCK");
    check(storageCalls === 0, "MISSING TOKEN DOES NOT REACH STORAGE");

    response = await getFile(
      visitA._id, activeFile._id, token(admin._id, "admin")
    );
    check(response.status === 403, "ADMIN FILE DOWNLOAD BLOCKED");
    check(storageCalls === 0, "ADMIN REQUEST DOES NOT REACH STORAGE");

    response = await getFile(
      visitA._id, activeFile._id, token(hubB._id, "hub")
    );
    check(response.status === 403, "OTHER HUB FILE DOWNLOAD BLOCKED");
    check(storageCalls === 0, "CROSS-HUB REQUEST DOES NOT REACH STORAGE");

    response = await getFile(
      visitB._id, visitB.uploadedFiles[0]._id, token(doctor._id, "doctor")
    );
    check(response.status === 403, "UNASSIGNED DOCTOR FILE DOWNLOAD BLOCKED");
    check(storageCalls === 0, "UNASSIGNED DOCTOR DOES NOT REACH STORAGE");

    response = await getFile(
      visitA._id, pendingFile._id, token(hubA._id, "hub")
    );
    check(response.status === 404, "PENDING DELETION FILE DOWNLOAD BLOCKED");
    check(storageCalls === 0, "PENDING FILE DOES NOT REACH STORAGE");

    response = await getFile(
      visitA._id, unverifiedFile._id, token(hubA._id, "hub")
    );
    check(response.status === 404, "UNVERIFIED FILE DOWNLOAD BLOCKED");
    check(storageCalls === 0, "UNVERIFIED FILE DOES NOT REACH STORAGE");

    response = await getFile(
      "invalid-visit-id", activeFile._id, token(hubA._id, "hub")
    );
    check(response.status === 400, "INVALID VISIT ID REJECTED");

    response = await getFile(
      visitA._id, "invalid-file-id", token(hubA._id, "hub")
    );
    check(response.status === 400, "INVALID FILE ID REJECTED");

    response = await getFile(
      new mongoose.Types.ObjectId(), activeFile._id, token(hubA._id, "hub")
    );
    check(response.status === 404, "UNKNOWN VISIT REJECTED");
    check(storageCalls === 0, "INVALID REQUESTS DO NOT REACH STORAGE");

    response = await getFile(
      visitA._id, new mongoose.Types.ObjectId(), token(hubA._id, "hub")
    );
    check(response.status === 404, "UNKNOWN FILE REJECTED");
    check(storageCalls === 0, "UNKNOWN FILE DOES NOT REACH STORAGE");

    response = await getFile(
      visitA._id, activeFile._id, token(hubA._id, "hub")
    );
    let body = await response.json();

    check(response.status === 200, "OWN HUB CAN DOWNLOAD VERIFIED FILE");
    check(
      body.success === true &&
      body.downloadUrl === "https://example.invalid/signed-test-url" &&
      body.file?.originalName === "active-report.pdf" &&
      body.expiresAt,
      "HUB RECEIVES TEMPORARY URL AND SAFE FILE DETAILS"
    );
    check(
      !JSON.stringify(body).includes(`private/test-active-${suffix}`) &&
      !JSON.stringify(body).includes("cloudinary"),
      "RESPONSE HIDES PRIVATE STORAGE IDENTIFIERS"
    );

    response = await getFile(
      visitA._id, activeFile._id, token(doctor._id, "doctor")
    );
    body = await response.json();
    check(
      response.status === 200 && body.success === true,
      "ASSIGNED DOCTOR CAN DOWNLOAD VERIFIED FILE"
    );

    check(storageCalls === 2, "ONLY TWO AUTHORIZED REQUESTS REACH STORAGE");

    console.log("FINAL RESULT: PRIVATE FILE ACCESS SECURITY TESTS PASSED");

  } catch (error) {
    console.error("PRIVATE FILE ACCESS SECURITY TEST FAILED:", error.message);
    process.exitCode = 1;
  } finally {
    storageService.createTemporaryAccessUrl = originalCreateUrl;

    if (server) {
      await new Promise(resolve => server.close(resolve));
      console.log("LOCAL HTTP SERVER CLOSED: DONE");
    }

    for (const [key, Model] of [
      ["visits", Visit],
      ["queues", Queue],
      ["patients", Patient],
      ["doctors", Doctor],
      ["hubs", Hub],
      ["admins", Admin]
    ]) {
      if (ids[key].length) {
        await Model.deleteMany({ _id: { $in: ids[key] } });
        console.log(`TEMP ${key.toUpperCase()} CLEANUP: DONE`);
      }
    }

    if (mongoose.connection.readyState !== 0) {
      await mongoose.disconnect();
      console.log("MONGODB DISCONNECTED: DONE");
    }
  }
};

run();
