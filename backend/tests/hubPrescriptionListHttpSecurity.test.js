require("dotenv").config();
const mongoose = require("mongoose");
const jwt = require("jsonwebtoken");
const express = require("express");
const http = require("http");

const Hub = require("../models/Hub");
const Doctor = require("../models/Doctor");
const Patient = require("../models/Patient");
const Prescription = require("../models/Prescription");
const Admin = require("../models/Admin");
const routes = require("../routes/hubRoutes");

let server, baseUrl;

function check(ok, label) {
  if (!ok) throw new Error(label + ": FAIL");
  console.log(label + ": PASS");
}

function token(id, role) {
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
  const created = {
    hubs: [], doctors: [], patients: [], prescriptions: [], admins: []
  };

  try {
    if (!process.env.MONGODB_URI || !process.env.JWT_SECRET) {
      throw new Error("MONGODB_URI or JWT_SECRET missing");
    }

    await mongoose.connect(process.env.MONGODB_URI);
    console.log("MONGODB CONNECTION: PASS");

    const hubA = await Hub.create({
      name: "TEST LIST HUB A",
      address: "Test Address A",
      contactNumber: "100000001",
      username: `listhuba_${suffix}`,
      password: "TestPassword123"
    });
    created.hubs.push(hubA);

    const hubB = await Hub.create({
      name: "TEST LIST HUB B",
      address: "Test Address B",
      contactNumber: "100000002",
      username: `listhubb_${suffix}`,
      password: "TestPassword123"
    });
    created.hubs.push(hubB);

    const documentData = {
      original: {
        public_id: `test-list-${suffix}`,
        resource_type: "raw",
        type: "test"
      }
    };

    const doctor = await Doctor.create({
      name: "TEST LIST DOCTOR",
      degree: "MBBS",
      bmdcNumber: `LISTDOC-${suffix}`,
      email: `listdoc_${suffix}@example.com`,
      whatsapp: "100000003",
      password: "TestPassword123",
      bmdcCertificate: documentData,
      nidDocument: documentData,
      approvalStatus: "approved",
      isActive: true,
      assignedHubs: [hubA._id]
    });
    created.doctors.push(doctor);

    const patientA = await Patient.create({
      patientId: `LISTPA-${suffix}`,
      name: "TEST PATIENT A",
      age: 30,
      mobile: `8801A${suffix}`,
      hub: hubA._id,
      createdBy: hubA._id
    });
    created.patients.push(patientA);

    const patientB = await Patient.create({
      patientId: `LISTPB-${suffix}`,
      name: "TEST PATIENT B",
      age: 35,
      mobile: `8801B${suffix}`,
      hub: hubB._id,
      createdBy: hubB._id
    });
    created.patients.push(patientB);

    const rxA = await Prescription.create({
      patient: patientA._id,
      doctor: doctor._id,
      hub: hubA._id,
      visitType: "new",
      status: "completed",
      patientSnapshot: {
        patientId: patientA.patientId,
        name: patientA.name
      },
      prescriptionPDF: `private/test-A-${suffix}.pdf`,
      prescriptionFile: {
        provider: "cloudinary",
        key: `private/test-A-${suffix}.pdf`,
        resourceType: "raw",
        accessType: "private",
        format: "pdf",
        bytes: 12000,
        mimeType: "application/pdf",
        isVerified: true
      }
    });
    created.prescriptions.push(rxA);

    const rxB = await Prescription.create({
      patient: patientB._id,
      doctor: doctor._id,
      hub: hubB._id,
      visitType: "new",
      status: "completed",
      patientSnapshot: {
        patientId: patientB.patientId,
        name: patientB.name
      },
      prescriptionPDF: `private/test-B-${suffix}.pdf`
    });
    created.prescriptions.push(rxB);

    const admin = await Admin.create({
      email: `testadmin_${suffix}@example.com`,
      isActive: true
    });
    created.admins.push(admin);

    console.log("TEMP HUB, DOCTOR, PATIENT, PRESCRIPTION AND ADMIN DATA: PASS");

    const app = express();
    app.use(express.json());
    app.use("/api/hubs", routes);

    server = http.createServer(app);
    await new Promise((resolve, reject) => {
      server.once("error", reject);
      server.listen(0, "127.0.0.1", resolve);
    });

    baseUrl = `http://127.0.0.1:${server.address().port}`;
    console.log("LOCAL HTTP SERVER: PASS");

    const hubAToken = token(hubA._id, "hub");
    const hubBToken = token(hubB._id, "hub");
    const doctorToken = token(doctor._id, "doctor");
    const adminToken = token(admin._id, "admin");

    for (const [role, auth] of [
      ["DOCTOR", doctorToken],
      ["ADMIN", adminToken]
    ]) {
      let r = await get("/api/hubs/profile", auth);
      check(r.status === 403, `${role} HUB PROFILE ACCESS BLOCK`);

      r = await get("/api/hubs/prescriptions", auth);
      check(r.status === 403, `${role} HUB PRESCRIPTION LIST ACCESS BLOCK`);
    }

    let r = await get("/api/hubs/prescriptions", hubAToken);
    check(r.status === 200, "HUB A PRESCRIPTION LIST ACCESS");

    const listA = r.body.prescriptions || [];
    check(
      listA.some(item => String(item._id) === String(rxA._id)),
      "HUB A CAN SEE OWN PRESCRIPTION"
    );
    check(
      !listA.some(item => String(item._id) === String(rxB._id)),
      "HUB A CANNOT SEE HUB B PRESCRIPTION"
    );

    const textA = JSON.stringify(r.body);
    check(
      !textA.includes(patientA.mobile) &&
      !textA.includes(patientB.mobile) &&
      !textA.includes('"mobile"'),
      "HUB A PRESCRIPTION LIST HIDES PATIENT MOBILE"
    );
    check(
      !textA.includes(`private/test-A-${suffix}.pdf`) &&
      !textA.includes(`private/test-B-${suffix}.pdf`) &&
      !textA.includes('"prescriptionPDF"') &&
      !textA.includes('"providerAssetId"'),
      "HUB A PRESCRIPTION LIST HIDES PRIVATE FILE PATHS"
    );

    r = await get("/api/hubs/prescriptions", hubBToken);
    check(r.status === 200, "HUB B PRESCRIPTION LIST ACCESS");

    const listB = r.body.prescriptions || [];
    check(
      listB.some(item => String(item._id) === String(rxB._id)),
      "HUB B CAN SEE OWN PRESCRIPTION"
    );
    check(
      !listB.some(item => String(item._id) === String(rxA._id)),
      "HUB B CANNOT SEE HUB A PRESCRIPTION"
    );

    const textB = JSON.stringify(r.body);
    check(
      !textB.includes(patientA.mobile) &&
      !textB.includes(patientB.mobile) &&
      !textB.includes('"mobile"'),
      "HUB B PRESCRIPTION LIST HIDES PATIENT MOBILE"
    );

    console.log("\nFINAL RESULT: HUB PRESCRIPTION LIST HTTP SECURITY PASSED");

  } catch (error) {
    console.error("\nFINAL RESULT: HUB PRESCRIPTION LIST HTTP SECURITY FAILED");
    console.error(error.stack || error.message);
    process.exitCode = 1;

  } finally {
    if (server) {
      await new Promise(resolve => server.close(resolve));
      console.log("HTTP SERVER CLOSED: DONE");
    }

    for (const Model of [
      Prescription, Patient, Doctor, Hub, Admin
    ]) {
      const docs = Model === Prescription ? created.prescriptions
        : Model === Patient ? created.patients
        : Model === Doctor ? created.doctors
        : Model === Hub ? created.hubs
        : created.admins;

      for (const doc of docs) {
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

    console.log("TEMP TEST DATA CLEANUP: DONE");
    console.log("MONGODB DISCONNECTED: DONE");
  }
}

main();
