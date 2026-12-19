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

// Mock storage: no real Cloudinary upload or deletion.
const cloudinaryService = require("../services/cloudinaryService");
let uploadCalls = 0;

cloudinaryService.uploadVisitFile = async (file, options) => {
  uploadCalls++;

  return {
    originalName: file.originalname,
    fileCategory: options.fileCategory,
    mimeType: file.mimetype,
    compressionStatus: "optimized",
    optimized: {
      provider: "test",
      key: `test/upload-${Date.now()}-${uploadCalls}`,
      mimeType: file.mimetype,
      bytes: file.size,
      isVerified: true
    }
  };
};

cloudinaryService.deletePrivateFile = async () => true;

const uploadRoutes = require("../routes/uploadRoutes");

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
      name: "Upload Security Hub A",
      address: "Temporary Address A",
      contactNumber: `+230${String(suffix).slice(-8)}`,
      username: `uploadA${suffix}`,
      password: "TemporaryHubPassword123!",
      isActive: true
    });
    createdHubs.push(hubA._id);

    const hubB = await Hub.create({
      name: "Upload Security Hub B",
      address: "Temporary Address B",
      contactNumber: `+230${String(suffix + 1).slice(-8)}`,
      username: `uploadB${suffix}`,
      password: "TemporaryHubPassword123!",
      isActive: true
    });
    createdHubs.push(hubB._id);

    const doctor = await Doctor.create({
      name: "Upload Security Doctor",
      degree: "MBBS",
      bmdcNumber: `UPLOAD${suffix}`,
      email: `upload-doctor-${suffix}@example.com`,
      whatsapp: `+230${String(suffix + 2).slice(-8)}`,
      password: "TemporaryDoctorPassword123!",
      bmdcCertificate: {
        original: {
          public_id: `upload-bmdc-${suffix}`,
          resource_type: "raw",
          type: "private"
        }
      },
      nidDocument: {
        original: {
          public_id: `upload-nid-${suffix}`,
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
      email: `upload-admin-${suffix}@example.com`,
      isActive: true
    });
    createdAdmins.push(admin._id);

    const createPatientVisit = async (hub, label, serial) => {
      const patient = await Patient.create({
        patientId: `UPLOAD-${label}-${suffix}`,
        name: `Upload Patient ${label}`,
        age: 30,
        gender: "male",
        mobile: "23055550101",
        hub: hub._id,
        createdBy: hub._id
      });
      createdPatients.push(patient._id);

      const visitDate = new Date();

      const queue = await Queue.create({
        patient: patient._id,
        doctor: doctor._id,
        hub: hub._id,
        serialNumber: serial,
        serialDate: "2099-12-31",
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
        patientSnapshot: {
          name: patient.name,
          age: patient.age
        },
        chiefComplaint: "Temporary upload security test",
        status: "completed",
        visitDate,
        createdBy: hub._id
      });
      createdVisits.push(visit._id);

      await Queue.updateOne(
        { _id: queue._id },
        { $set: { visit: visit._id } }
      );

      return { patient, visit };
    };

    const own = await createPatientVisit(hubA, "A", 1);
    const other = await createPatientVisit(hubB, "B", 2);

    console.log("TEMP TEST ACCOUNTS, PATIENTS AND VISITS: PASS");

    const app = express();
    app.use("/api/uploads", uploadRoutes);

    server = await new Promise((resolve, reject) => {
      const instance = app.listen(0, "127.0.0.1", () => resolve(instance));
      instance.once("error", reject);
    });

    const baseUrl = `http://127.0.0.1:${server.address().port}`;

    const token = (id, role) =>
      jwt.sign(
        { id: String(id), role },
        process.env.JWT_SECRET,
        { expiresIn: "5m" }
      );

    const validPdf = Buffer.from("%PDF-1.4\nUpload security test\n");

    const postUpload = async (visitId, authToken, options = {}) => {
      const form = new FormData();

      form.append("fileCategory", options.category || "report");

      for (const file of options.files || [{
        data: validPdf,
        type: "application/pdf",
        name: "test-report.pdf"
      }]) {
        form.append(
          "files",
          new Blob([file.data], { type: file.type }),
          file.name
        );
      }

      const headers = {};
      if (authToken) {
        headers.authorization = `Bearer ${authToken}`;
      }

      return fetch(
        `${baseUrl}/api/uploads/visits/${visitId}/files`,
        {
          method: "POST",
          headers,
          body: form
        }
      );
    };

    let response;

    response = await postUpload(own.visit._id, null);
    check(response.status === 401, "MISSING TOKEN BLOCK");

    response = await postUpload(
      own.visit._id,
      token(doctor._id, "doctor")
    );
    check(response.status === 403, "DOCTOR UPLOAD BLOCKED");

    response = await postUpload(
      own.visit._id,
      token(admin._id, "admin")
    );
    check(response.status === 403, "ADMIN UPLOAD BLOCKED");

    check(uploadCalls === 0, "UNAUTHORIZED REQUESTS DO NOT REACH STORAGE");

    response = await postUpload(
      "invalid-visit-id",
      token(hubA._id, "hub")
    );
    check(response.status === 400, "INVALID VISIT ID REJECTED");

    response = await postUpload(
      new mongoose.Types.ObjectId(),
      token(hubA._id, "hub")
    );
    check(response.status === 404, "UNKNOWN VISIT REJECTED");

    response = await postUpload(
      own.visit._id,
      token(hubA._id, "hub"),
      { category: "invalid-category" }
    );
    check(response.status === 400, "INVALID FILE CATEGORY REJECTED");

    response = await postUpload(
      other.visit._id,
      token(hubA._id, "hub")
    );
    check(response.status === 403, "OTHER HUB VISIT UPLOAD BLOCKED");

    check(
      uploadCalls === 0,
      "CROSS-HUB REQUEST DOES NOT REACH STORAGE"
    );

    response = await postUpload(
      own.visit._id,
      token(hubA._id, "hub"),
      {
        files: [{
          data: Buffer.from("not a real PDF"),
          type: "application/pdf",
          name: "fake.pdf"
        }]
      }
    );
    check(response.status === 400, "INVALID FILE SIGNATURE REJECTED");

    response = await postUpload(
      own.visit._id,
      token(hubA._id, "hub"),
      {
        files: [{
          data: Buffer.alloc(5 * 1024 * 1024 + 1, 65),
          type: "application/pdf",
          name: "large.pdf"
        }]
      }
    );
    check(response.status === 413, "PDF SIZE LIMIT ENFORCED");

    response = await postUpload(
      own.visit._id,
      token(hubA._id, "hub"),
      {
        files: Array.from({ length: 6 }, (_, index) => ({
          data: validPdf,
          type: "application/pdf",
          name: `file-${index}.pdf`
        }))
      }
    );
    check(response.status === 400, "MAXIMUM FILE COUNT ENFORCED");

    response = await postUpload(
      own.visit._id,
      token(hubA._id, "hub")
    );
    const body = await response.json();

    check(
      response.status === 201 &&
      body.success === true &&
      body.files?.length === 1 &&
      body.files[0].verified === true,
      "OWN HUB CAN UPLOAD VERIFIED FILE"
    );

    check(uploadCalls === 1, "ONLY AUTHORIZED FILE REACHED STORAGE");

    const savedVisit = await Visit.findById(own.visit._id);
    check(
      savedVisit.uploadedFiles.length === 1 &&
      savedVisit.uploadedFiles[0].optimized?.isVerified === true,
      "UPLOADED FILE SAVED WITH VERIFIED STORAGE METADATA"
    );

    const savedPatient = await Patient.findById(own.patient._id);
    check(
      savedPatient.fileUploadLockUntil == null,
      "UPLOAD LOCK RELEASED AFTER SUCCESS"
    );

    await Patient.updateOne(
      { _id: own.patient._id },
      {
        $set: {
          fileUploadLockUntil: new Date(Date.now() + 60000),
          fileUploadLockToken: "temporary-test-lock"
        }
      }
    );

    response = await postUpload(
      own.visit._id,
      token(hubA._id, "hub")
    );
    check(response.status === 423, "ACTIVE UPLOAD LOCK BLOCKS NEW UPLOAD");

    check(
      uploadCalls === 1,
      "LOCKED REQUEST DOES NOT REACH STORAGE"
    );

    console.log("FINAL RESULT: UPLOAD ACCESS SECURITY TESTS PASSED");

  } catch (error) {
    console.error("UPLOAD ACCESS SECURITY TEST FAILED:", error.message);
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
