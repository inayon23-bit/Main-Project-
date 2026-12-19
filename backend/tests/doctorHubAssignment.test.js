require("dotenv").config();

const express = require("express");
const mongoose = require("mongoose");
const jwt = require("jsonwebtoken");

const Doctor = require("../models/Doctor");
const Hub = require("../models/Hub");
const Patient = require("../models/Patient");
const patientRoutes = require("../routes/patientRoutes");

const run = async () => {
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
      throw new Error("Required environment configuration missing");
    }

    await mongoose.connect(process.env.MONGODB_URI);
    console.log("MONGODB CONNECTION: PASS");

    const suffix = `${Date.now()}${Math.floor(Math.random() * 1000)}`;

    const hubA = await Hub.create({
      name: "Assignment Test Hub A",
      address: "Temporary Address A",
      contactNumber: `+230${String(suffix).slice(-8)}`,
      username: `assigna${suffix}`,
      password: "TemporaryHubPassword123!",
      isActive: true
    });
    createdHubs.push(hubA._id);

    const hubB = await Hub.create({
      name: "Assignment Test Hub B",
      address: "Temporary Address B",
      contactNumber: `+230${String(suffix + 1).slice(-8)}`,
      username: `assignb${suffix}`,
      password: "TemporaryHubPassword123!",
      isActive: true
    });
    createdHubs.push(hubB._id);

    const doctor = await Doctor.create({
      name: "Assignment Test Doctor",
      degree: "MBBS",
      bmdcNumber: `ASSIGN${suffix}`,
      email: `assign-doctor-${suffix}@example.com`,
      whatsapp: `+230${String(suffix + 2).slice(-8)}`,
      password: "TemporaryDoctorPassword123!",
      bmdcCertificate: {
        original: {
          public_id: `assign/bmdc-${suffix}`,
          resource_type: "image",
          type: "private",
          provider: "cloudinary",
          key: `assign/bmdc-${suffix}`
        }
      },
      nidDocument: {
        original: {
          public_id: `assign/nid-${suffix}`,
          resource_type: "image",
          type: "private",
          provider: "cloudinary",
          key: `assign/nid-${suffix}`
        }
      },
      isEmailVerified: true,
      approvalStatus: "approved",
      isActive: true,
      assignedHubs: [hubA._id]
    });
    createdDoctors.push(doctor._id);

    const patientA = await Patient.create({
      patientId: `DA-A-${suffix}`,
      name: "Assignment Patient A",
      age: 30,
      hub: hubA._id,
      createdBy: hubA._id
    });
    createdPatients.push(patientA._id);

    const patientB = await Patient.create({
      patientId: `DA-B-${suffix}`,
      name: "Assignment Patient B",
      age: 35,
      hub: hubB._id,
      createdBy: hubB._id
    });
    createdPatients.push(patientB._id);

    console.log("TEMP DOCTOR, HUBS AND PATIENTS: PASS");

    const app = express();
    app.use(express.json());
    app.use("/api/patients", patientRoutes);

    server = await new Promise((resolve, reject) => {
      const instance = app.listen(0, "127.0.0.1", () => resolve(instance));
      instance.once("error", reject);
    });

    const baseUrl = `http://127.0.0.1:${server.address().port}`;

    const doctorToken = jwt.sign(
      { id: String(doctor._id), role: "doctor" },
      process.env.JWT_SECRET,
      { expiresIn: "5m" }
    );

    const request = async (path) => {
      const response = await fetch(`${baseUrl}${path}`, {
        headers: { authorization: `Bearer ${doctorToken}` }
      });

      return {
        status: response.status,
        body: await response.json()
      };
    };

    let result = await request("/api/patients");

    check(
      result.status === 200 &&
      result.body.patients?.length === 1 &&
      result.body.patients[0].patientId === patientA.patientId,
      "DOCTOR LIST SHOWS ONLY ASSIGNED HUB"
    );

    result = await request(`/api/patients/${patientA.patientId}`);

    check(
      result.status === 200,
      "DOCTOR CAN ACCESS ASSIGNED HUB PATIENT"
    );

    result = await request(`/api/patients/${patientB.patientId}`);

    check(
      result.status === 403,
      "DOCTOR BLOCKED FROM UNASSIGNED HUB"
    );

    await Doctor.updateOne(
      { _id: doctor._id },
      { $set: { assignedHubs: [hubB._id] } }
    );

    result = await request(`/api/patients/${patientA.patientId}`);

    check(
      result.status === 403,
      "REMOVED HUB ACCESS REVOKED WITH OLD TOKEN"
    );

    result = await request(`/api/patients/${patientB.patientId}`);

    check(
      result.status === 200,
      "NEWLY ASSIGNED HUB ACCESS GRANTED WITH OLD TOKEN"
    );

    result = await request("/api/patients");

    check(
      result.status === 200 &&
      result.body.patients?.length === 1 &&
      result.body.patients[0].patientId === patientB.patientId,
      "DOCTOR LIST UPDATED AFTER HUB REASSIGNMENT"
    );

    await Doctor.updateOne(
      { _id: doctor._id },
      { $set: { assignedHubs: [] } }
    );

    result = await request("/api/patients");

    check(
      result.status === 200 &&
      result.body.patients?.length === 0,
      "DOCTOR WITH NO ASSIGNED HUBS SEES NO PATIENTS"
    );

    result = await request(`/api/patients/${patientB.patientId}`);

    check(
      result.status === 403,
      "NO ASSIGNED HUB PATIENT DETAIL BLOCKED"
    );

    console.log("FINAL RESULT: DOCTOR HUB ASSIGNMENT SECURITY PASSED");

  } catch (error) {
    console.error("DOCTOR HUB ASSIGNMENT TEST FAILED:", error.message);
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

    if (mongoose.connection.readyState !== 0) {
      await mongoose.disconnect();
      console.log("MONGODB DISCONNECTED: DONE");
    }
  }
};

run();
