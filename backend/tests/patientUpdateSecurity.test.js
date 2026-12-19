require("dotenv").config();

const express = require("express");
const mongoose = require("mongoose");
const jwt = require("jsonwebtoken");

const Admin = require("../models/Admin");
const Doctor = require("../models/Doctor");
const Hub = require("../models/Hub");
const Patient = require("../models/Patient");
const patientRoutes = require("../routes/patientRoutes");

const run = async () => {
  const createdAdmins = [];
  const createdDoctors = [];
  const createdHubs = [];
  const createdPatients = [];
  let server;

  const check = (condition, label) => {
    if (!condition) throw new Error(`${label}: FAIL`);
    console.log(`${label}: PASS`);
  };

  try {
    if (!process.env.MONGODB_URI || !process.env.JWT_SECRET) {
      throw new Error("MONGODB_URI or JWT_SECRET is missing");
    }

    await mongoose.connect(process.env.MONGODB_URI);
    console.log("MONGODB CONNECTION: PASS");

    const suffix = `${Date.now()}${Math.floor(Math.random() * 1000)}`;

    const hubA = await Hub.create({
      name: "Update Test Hub A",
      address: "Temporary Address A",
      contactNumber: `+230${String(suffix).slice(-8)}`,
      username: `updatea${suffix}`,
      password: "TemporaryHubPassword123!",
      isActive: true
    });
    createdHubs.push(hubA._id);

    const hubB = await Hub.create({
      name: "Update Test Hub B",
      address: "Temporary Address B",
      contactNumber: `+230${String(suffix + 1).slice(-8)}`,
      username: `updateb${suffix}`,
      password: "TemporaryHubPassword123!",
      isActive: true
    });
    createdHubs.push(hubB._id);

    const doctor = await Doctor.create({
      name: "Update Security Test Doctor",
      degree: "MBBS",
      bmdcNumber: `UPD${suffix}`,
      email: `update-doctor-${suffix}@example.com`,
      whatsapp: `+230${String(suffix + 2).slice(-8)}`,
      password: "TemporaryDoctorPassword123!",
      bmdcCertificate: {
        original: {
          public_id: `update/bmdc-${suffix}`,
          resource_type: "image",
          type: "private",
          provider: "cloudinary",
          key: `update/bmdc-${suffix}`
        }
      },
      nidDocument: {
        original: {
          public_id: `update/nid-${suffix}`,
          resource_type: "image",
          type: "private",
          provider: "cloudinary",
          key: `update/nid-${suffix}`
        }
      },
      isEmailVerified: true,
      approvalStatus: "approved",
      isActive: true,
      assignedHubs: [hubA._id]
    });
    createdDoctors.push(doctor._id);

    const admin = await Admin.create({
      email: `update-admin-${suffix}@example.com`,
      isActive: true
    });
    createdAdmins.push(admin._id);

    const patientA = await Patient.create({
      patientId: `PU-A-${suffix}`,
      name: "Update Patient A",
      age: 30,
      gender: "male",
      mobile: "23055551001",
      hub: hubA._id,
      createdBy: hubA._id
    });
    createdPatients.push(patientA._id);

    const patientB = await Patient.create({
      patientId: `PU-B-${suffix}`,
      name: "Update Patient B",
      age: 35,
      gender: "female",
      mobile: "23055551002",
      hub: hubB._id,
      createdBy: hubB._id
    });
    createdPatients.push(patientB._id);

    console.log("TEMP TEST ACCOUNTS AND PATIENTS: PASS");

    const app = express();
    app.use(express.json());
    app.use("/api/patients", patientRoutes);

    server = await new Promise((resolve, reject) => {
      const instance = app.listen(0, "127.0.0.1", () => resolve(instance));
      instance.once("error", reject);
    });

    const baseUrl = `http://127.0.0.1:${server.address().port}`;

    const token = (id, role) =>
      jwt.sign({ id: String(id), role }, process.env.JWT_SECRET, {
        expiresIn: "5m"
      });

    const hubToken = token(hubA._id, "hub");
    const doctorToken = token(doctor._id, "doctor");
    const adminToken = token(admin._id, "admin");

    const update = async (patientId, authToken, data) => {
      const response = await fetch(
        `${baseUrl}/api/patients/${patientId}`,
        {
          method: "PUT",
          headers: {
            authorization: `Bearer ${authToken}`,
            "content-type": "application/json"
          },
          body: JSON.stringify(data)
        }
      );

      return {
        status: response.status,
        body: await response.json()
      };
    };

    let result = await update(
      patientA.patientId,
      hubToken,
      { name: "Hub Updated Patient" }
    );

    check(result.status === 200, "HUB CAN UPDATE OWN PATIENT");

    let saved = await Patient.findById(patientA._id);
    check(
      saved.name === "Hub Updated Patient",
      "HUB OWN PATIENT UPDATE SAVED"
    );

    result = await update(
      patientB.patientId,
      hubToken,
      { name: "Unauthorized Change" }
    );

    check(result.status === 403, "HUB CANNOT UPDATE OTHER HUB PATIENT");

    saved = await Patient.findById(patientB._id);
    check(
      saved.name === "Update Patient B",
      "OTHER HUB PATIENT DATA UNCHANGED"
    );

    result = await update(
      patientA.patientId,
      doctorToken,
      { name: "Doctor Unauthorized Change" }
    );

    check(result.status === 403, "DOCTOR CANNOT UPDATE PATIENT");

    saved = await Patient.findById(patientA._id);
    check(
      saved.name === "Hub Updated Patient",
      "DOCTOR UPDATE DID NOT CHANGE PATIENT"
    );

    result = await update(
      patientA.patientId,
      hubToken,
      { mobile: "23055551999" }
    );

    check(result.status === 200, "OWN HUB CAN UPDATE PATIENT MOBILE");

    saved = await Patient.findById(patientA._id);
    check(
      saved.mobile === "23055551999",
      "HUB MOBILE UPDATE SAVED"
    );

    result = await update(
      patientA.patientId,
      adminToken,
      { mobile: "23055550000" }
    );

    check(result.status === 403, "ADMIN CANNOT UPDATE PATIENT MOBILE");

    saved = await Patient.findById(patientA._id);
    check(
      saved.mobile === "23055551999",
      "ADMIN MOBILE UPDATE REJECTED WITHOUT CHANGE"
    );

    result = await update(
      patientA.patientId,
      hubToken,
      { isActive: false }
    );

    check(result.status === 403, "HUB CANNOT CHANGE PATIENT STATUS");

    saved = await Patient.findById(patientA._id);
    check(saved.isActive === true, "HUB STATUS CHANGE REJECTED");

    result = await update(
      patientA.patientId,
      adminToken,
      { isActive: false }
    );

    check(result.status === 200, "ADMIN CAN DEACTIVATE PATIENT");

    saved = await Patient.findById(patientA._id);
    check(saved.isActive === false, "ADMIN DEACTIVATION SAVED");

    result = await update(
      patientA.patientId,
      adminToken,
      { isActive: true }
    );

    check(result.status === 200, "ADMIN CAN REACTIVATE PATIENT");

    saved = await Patient.findById(patientA._id);
    check(saved.isActive === true, "ADMIN REACTIVATION SAVED");

    result = await update(
      patientA.patientId,
      hubToken,
      { reports: ["unauthorized-report"] }
    );

    check(result.status === 400, "HUB REPORT UPDATE BLOCKED");

    result = await update(
      patientA.patientId,
      adminToken,
      { reports: ["unauthorized-report"] }
    );

    check(result.status === 400, "ADMIN REPORT UPDATE BLOCKED");

    saved = await Patient.findById(patientA._id);
    check(
      !saved.reports.includes("unauthorized-report"),
      "REPORT DATA UNCHANGED"
    );

    result = await update(
      patientA.patientId,
      hubToken,
      { age: 150 }
    );

    check(result.status === 400, "INVALID AGE REJECTED");

    result = await update(
      patientA.patientId,
      hubToken,
      { gender: "invalid-gender" }
    );

    check(result.status === 400, "INVALID GENDER REJECTED");

    saved = await Patient.findById(patientA._id);
    check(
      saved.age === 30 && saved.gender === "male",
      "INVALID AGE AND GENDER NOT SAVED"
    );

    console.log("FINAL RESULT: PATIENT UPDATE SECURITY TESTS PASSED");

  } catch (error) {
    console.error("PATIENT UPDATE SECURITY TEST FAILED:", error.message);
    process.exitCode = 1;

  } finally {
    if (server) {
      await new Promise(resolve => server.close(resolve));
      console.log("LOCAL HTTP SERVER CLOSED: DONE");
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
