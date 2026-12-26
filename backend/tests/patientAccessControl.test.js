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
      name: "Temporary Access Hub A",
      address: "Temporary Test Address A",
      contactNumber: `+230${String(suffix).slice(-8)}`,
      username: `accessa${suffix}`,
      password: "TemporaryHubPassword123!",
      isActive: true
    });
    createdHubs.push(hubA._id);

    const hubB = await Hub.create({
      name: "Temporary Access Hub B",
      address: "Temporary Test Address B",
      contactNumber: `+230${String(suffix + 1).slice(-8)}`,
      username: `accessb${suffix}`,
      password: "TemporaryHubPassword123!",
      isActive: true
    });
    createdHubs.push(hubB._id);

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

    const doctor = await Doctor.create({
      name: "Temporary Patient Access Doctor",
      degree: "MBBS",
      bmdcNumber: `ACCESS${suffix}`,
      email: `access-doctor-${suffix}@example.com`,
      whatsapp: `+230${String(suffix + 2).slice(-8)}`,
      password: "TemporaryDoctorPassword123!",
      bmdcCertificate: document(`access/bmdc-${suffix}`),
      nidDocument: document(`access/nid-${suffix}`),
      isEmailVerified: true,
      approvalStatus: "approved",
      isActive: true,
      assignedHubs: [hubA._id]
    });
    createdDoctors.push(doctor._id);

    const admin = await Admin.create({
      email: `access-admin-${suffix}@example.com`,
      isActive: true
    });
    createdAdmins.push(admin._id);

    const patientA = await Patient.create({
      patientId: `PT-ACCESS-A-${suffix}`,
      name: "Temporary Patient A",
      age: 30,
      gender: "male",
      mobile: "23055550001",
      hub: hubA._id,
      createdBy: hubA._id
    });
    createdPatients.push(patientA._id);

    const patientB = await Patient.create({
      patientId: `PT-ACCESS-B-${suffix}`,
      name: "Temporary Patient B",
      age: 35,
      gender: "female",
      mobile: "23055550002",
      hub: hubB._id,
      createdBy: hubB._id
    });
    createdPatients.push(patientB._id);

    console.log("TEMPORARY TEST ACCOUNTS AND PATIENTS: PASS");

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

    const request = (path, roleToken, options = {}) => {
      const headers = { ...(options.headers || {}) };
      if (roleToken) headers.authorization = `Bearer ${roleToken}`;

      return fetch(`${baseUrl}${path}`, {
        ...options,
        headers
      });
    };

    let response = await request("/api/patients", null);
    check(response.status === 401, "HTTP MISSING TOKEN BLOCK");

    response = await request("/api/patients", token(hubA._id, "hub"));
    let body = await response.json();

    check(
      response.status === 200 &&
      body.patients?.length === 1 &&
      body.patients[0].patientId === patientA.patientId,
      "HUB A LIST RESTRICTED TO OWN PATIENTS"
    );

    response = await request(
      `/api/patients/${patientB.patientId}`,
      token(hubA._id, "hub")
    );
    check(response.status === 403, "HUB A CANNOT ACCESS HUB B PATIENT");

    response = await request(
      `/api/patients/${patientA.patientId}`,
      token(hubA._id, "hub")
    );
    body = await response.json();

    check(
      response.status === 200 &&
      body.patient?.patientId === patientA.patientId,
      "HUB A CAN ACCESS OWN PATIENT"
    );

    response = await request("/api/patients", token(doctor._id, "doctor"));
    body = await response.json();

    check(
      response.status === 200 &&
      body.patients?.length === 1 &&
      body.patients[0].patientId === patientA.patientId,
      "DOCTOR LIST RESTRICTED TO ASSIGNED HUB"
    );

    response = await request(
      `/api/patients/${patientA.patientId}`,
      token(doctor._id, "doctor")
    );
    check(response.status === 200, "DOCTOR CAN ACCESS ASSIGNED HUB PATIENT");

    response = await request(
      `/api/patients/${patientB.patientId}`,
      token(doctor._id, "doctor")
    );
    check(response.status === 403, "DOCTOR CANNOT ACCESS UNASSIGNED HUB PATIENT");

    response = await request(`/api/patients?hub=${hubA._id}`, token(admin._id, "admin"));
    body = await response.json();

    check(
      response.status === 200 && body.patients?.length === 1,
      "ADMIN CAN ACCESS HUB A PATIENT LIST"
    );

    response = await request(
      `/api/patients/${patientB.patientId}`,
      token(admin._id, "admin")
    );
    check(response.status === 200, "ADMIN CAN ACCESS HUB B PATIENT");

    response = await request(
      "/api/patients",
      token(doctor._id, "doctor"),
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ name: "Forbidden Doctor Registration", age: 20 })
      }
    );
    check(response.status === 403, "DOCTOR CANNOT REGISTER PATIENT");

    response = await request(
      "/api/patients",
      token(admin._id, "admin"),
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ name: "Forbidden Admin Registration", age: 20 })
      }
    );
    check(response.status === 403, "ADMIN CANNOT REGISTER PATIENT THROUGH HUB ROUTE");

    response = await request(
      "/api/patients",
      token(hubA._id, "hub"),
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          name: "Temporary HTTP Registered Patient",
          age: 25,
          gender: "male",
          mobile: "23055550003"
        })
      }
    );
    body = await response.json();

    check(
      response.status === 201 &&
      body.success === true &&
      body.patient?.createdBy &&
      String(body.patient.createdBy) === String(hubA._id),
      "HUB CAN REGISTER PATIENT UNDER OWN ACCOUNT"
    );

    if (body.patient?._id) createdPatients.push(body.patient._id);


    // Pagination and search HTTP validation
    const invalidListQueries = [
      ["PAGE REPEATED VALUE BLOCK", "?page=1&page=2"],
      ["LIMIT REPEATED VALUE BLOCK", "?limit=10&limit=20"],
      ["EXCESSIVE PAGINATION OFFSET BLOCK", "?page=50002&limit=20"],
      ["SEARCH REPEATED VALUE BLOCK", "?q=Patient&q=Other"],
      ["SEARCH 101 CHARACTER LIMIT BLOCK", `?q=${"A".repeat(101)}`]
    ];

    for (const [label, query] of invalidListQueries) {
      response = await request(
        `/api/patients${query}`,
        token(hubA._id, "hub")
      );
      body = await response.json();
      check(response.status === 400, label);
    }

    response = await request(
      "/api/patients?page=1&limit=1&q=Patient%20A",
      token(hubA._id, "hub")
    );
    body = await response.json();

    check(
      response.status === 200 &&
      body.page === 1 &&
      body.limit === 1 &&
      body.patients?.length === 1 &&
      body.patients[0].patientId === patientA.patientId,
      "VALID PAGINATION AND SEARCH HTTP REQUEST"
    );

    console.log("FINAL RESULT: PATIENT ACCESS CONTROL HTTP TESTS PASSED");

  } catch (error) {
    console.error("PATIENT ACCESS TEST FAILED:", error.message);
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
