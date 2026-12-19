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

  try {
    if (!process.env.MONGODB_URI || !process.env.JWT_SECRET) {
      throw new Error("MONGODB_URI or JWT_SECRET is missing");
    }

    await mongoose.connect(process.env.MONGODB_URI);
    console.log("MONGODB CONNECTION: PASS");

    const suffix = `${Date.now()}${Math.floor(Math.random() * 1000)}`;

    const hub = await Hub.create({
      name: "Privacy Test Hub",
      address: "Temporary Address",
      contactNumber: `+230${String(suffix).slice(-8)}`,
      username: `privacyhub${suffix}`,
      password: "TemporaryHubPassword123!",
      isActive: true
    });
    createdHubs.push(hub._id);

    const admin = await Admin.create({
      email: `privacy-admin-${suffix}@example.com`,
      isActive: true
    });
    createdAdmins.push(admin._id);

    const doctor = await Doctor.create({
      name: "Privacy Test Doctor",
      degree: "MBBS",
      bmdcNumber: `PV${suffix}`,
      email: `privacy-doctor-${suffix}@example.com`,
      whatsapp: `+230${String(suffix).slice(-8)}`,
      password: "TemporaryPassword123!",
      approvalStatus: "approved",
      isActive: true,
      assignedHubs: [hub._id],
      bmdcCertificate: { original: { public_id: `privacy-bmdc-${suffix}`, resource_type: "raw", type: "private" } },
      nidDocument: { original: { public_id: `privacy-nid-${suffix}`, resource_type: "image", type: "private" } }
    });
    createdDoctors.push(doctor._id);

    const patient = await Patient.create({
      patientId: `PV-${suffix}`,
      name: "Privacy Test Patient",
      age: 30,
      gender: "male",
      mobile: "+23059876543",
      hub: hub._id,
      createdBy: hub._id
    });
    createdPatients.push(patient._id);

    console.log("TEMP TEST ACCOUNTS AND PATIENT: PASS");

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

    const get = async (path, authToken) => {
      const headers = {};
      if (authToken) headers.authorization = `Bearer ${authToken}`;
      return fetch(`${baseUrl}${path}`, { headers });
    };

    let response = await get("/api/patients", null);
    if (response.status !== 401) {
      throw new Error(`Missing token expected 401, got ${response.status}`);
    }
    console.log("MISSING TOKEN BLOCK: PASS");

    response = await get("/api/patients", token(hub._id, "hub"));
    let body = await response.json();
    if (
      response.status !== 200 ||
      body.patients?.length !== 1 ||
      body.patients[0].mobile !== patient.mobile
    ) {
      throw new Error("Hub patient list mobile visibility failed");
    }
    console.log("HUB LIST MOBILE VISIBILITY: PASS");

    response = await get("/api/patients", token(doctor._id, "doctor"));
    body = await response.json();
    if (
      response.status !== 200 ||
      body.patients?.length !== 1 ||
      Object.prototype.hasOwnProperty.call(body.patients[0], "mobile")
    ) {
      throw new Error("Doctor patient list privacy failed");
    }
    console.log("DOCTOR LIST MOBILE HIDDEN: PASS");

    response = await get(`/api/patients?hub=${hub._id}`, token(admin._id, "admin"));
    body = await response.json();
    if (
      response.status !== 200 ||
      body.patients?.length !== 1 ||
      Object.prototype.hasOwnProperty.call(body.patients[0], "mobile")
    ) {
      throw new Error("Admin patient list privacy failed");
    }
    console.log("ADMIN LIST MOBILE HIDDEN: PASS");

    response = await get(
      `/api/patients/${patient.patientId}`,
      token(hub._id, "hub")
    );
    body = await response.json();
    if (response.status !== 200 || body.patient?.mobile !== patient.mobile) {
      throw new Error("Hub patient detail mobile visibility failed");
    }
    console.log("HUB DETAIL MOBILE VISIBILITY: PASS");

    response = await get(
      `/api/patients/${patient.patientId}`,
      token(doctor._id, "doctor")
    );
    body = await response.json();
    if (
      response.status !== 200 ||
      Object.prototype.hasOwnProperty.call(body.patient || {}, "mobile")
    ) {
      throw new Error("Doctor patient detail privacy failed");
    }
    console.log("DOCTOR DETAIL MOBILE HIDDEN: PASS");

    response = await get(
      `/api/patients/${patient.patientId}`,
      token(admin._id, "admin")
    );
    body = await response.json();
    if (
      response.status !== 200 ||
      Object.prototype.hasOwnProperty.call(body.patient || {}, "mobile")
    ) {
      throw new Error("Admin patient detail privacy failed");
    }
    console.log("ADMIN DETAIL MOBILE HIDDEN: PASS");

    console.log("FINAL RESULT: PATIENT PRIVACY HTTP TESTS PASSED");

  } catch (error) {
    console.error("PATIENT PRIVACY TEST FAILED:", error.message);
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

    await mongoose.disconnect();
    console.log("MONGODB DISCONNECTED: DONE");
  }
};

run();
