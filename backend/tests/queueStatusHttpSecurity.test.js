require("dotenv").config();

const express = require("express");
const mongoose = require("mongoose");
const jwt = require("jsonwebtoken");

const Hub = require("../models/Hub");
const Doctor = require("../models/Doctor");
const Patient = require("../models/Patient");
const Queue = require("../models/Queue");
const Visit = require("../models/Visit");
const queueRoutes = require("../routes/queueRoutes");

async function main() {
  let server;
  const ids = {
    hubs: [],
    doctors: [],
    patients: [],
    queues: [],
    visits: []
  };

  const check = (condition, message) => {
    if (!condition) throw new Error(message);
    console.log(`${message}: PASS`);
  };

  try {
    if (!process.env.MONGODB_URI || !process.env.JWT_SECRET) {
      throw new Error("MONGODB_URI or JWT_SECRET missing");
    }

    await mongoose.connect(process.env.MONGODB_URI);
    console.log("MONGODB CONNECTION: PASS");

    const suffix = Date.now().toString();

    const hubA = await Hub.create({
      name: "Queue Status HTTP Hub A",
      address: "Temporary Address A",
      contactNumber: `+230${suffix.slice(-8)}`,
      username: `qstatusa${suffix}`,
      password: "TemporaryPassword123!"
    });
    ids.hubs.push(hubA._id);

    const hubB = await Hub.create({
      name: "Queue Status HTTP Hub B",
      address: "Temporary Address B",
      contactNumber: `+230${String(Number(suffix) + 1).slice(-8)}`,
      username: `qstatusb${suffix}`,
      password: "TemporaryPassword123!"
    });
    ids.hubs.push(hubB._id);

    const documentData = {
      original: {
        public_id: `qstatus-${suffix}`,
        resource_type: "raw",
        type: "test"
      }
    };

    const doctorA = await Doctor.create({
      name: "Queue Status HTTP Doctor A",
      degree: "MBBS",
      bmdcNumber: `QSTATUSA${suffix}`,
      email: `qstatusa-${suffix}@example.com`,
      whatsapp: `+230${suffix.slice(-8)}`,
      password: "TemporaryPassword123!",
      bmdcCertificate: documentData,
      nidDocument: documentData,
      approvalStatus: "approved",
      isActive: true,
      assignedHubs: [hubA._id]
    });
    ids.doctors.push(doctorA._id);

    const doctorB = await Doctor.create({
      name: "Queue Status HTTP Doctor B",
      degree: "MBBS",
      bmdcNumber: `QSTATUSB${suffix}`,
      email: `qstatusb-${suffix}@example.com`,
      whatsapp: `+230${String(Number(suffix) + 2).slice(-8)}`,
      password: "TemporaryPassword123!",
      bmdcCertificate: documentData,
      nidDocument: documentData,
      approvalStatus: "approved",
      isActive: true,
      assignedHubs: [hubB._id]
    });
    ids.doctors.push(doctorB._id);

    const patient = await Patient.create({
      patientId: `QSTATUS-${suffix}`,
      name: "Queue Status HTTP Patient",
      age: 30,
      mobile: "111111111",
      hub: hubA._id,
      createdBy: hubA._id
    });
    ids.patients.push(patient._id);

    const now = new Date();
    const serialDate = [
      now.getFullYear(),
      String(now.getMonth() + 1).padStart(2, "0"),
      String(now.getDate()).padStart(2, "0")
    ].join("-");

    const queue = await Queue.create({
      patient: patient._id,
      doctor: doctorA._id,
      hub: hubA._id,
      serialNumber: 980000 + Math.floor(Math.random() * 1000),
      serialDate,
      visitType: "new",
      status: "waiting",
      visitDate: now
    });
    ids.queues.push(queue._id);

    const visit = await Visit.create({
      patient: patient._id,
      doctor: doctorA._id,
      hub: hubA._id,
      queue: queue._id,
      visitType: "new",
      status: "waiting",
      visitDate: now,
      createdBy: hubA._id
    });
    ids.visits.push(visit._id);

    queue.visit = visit._id;
    await queue.save();

    console.log("TEMP TEST DATA CREATED: PASS");

    const app = express();
    app.use(express.json());
    app.use("/api/queues", queueRoutes);

    server = await new Promise((resolve, reject) => {
      const instance = app.listen(0, "127.0.0.1", () => resolve(instance));
      instance.once("error", reject);
    });

    const baseUrl = `http://127.0.0.1:${server.address().port}`;
    console.log("LOCAL HTTP SERVER: PASS");

    const token = (id, role) =>
      jwt.sign(
        { id: String(id), role },
        process.env.JWT_SECRET,
        { expiresIn: "5m" }
      );

    const update = async (authToken, status, queueId = queue._id) => {
      const headers = { "content-type": "application/json" };
      if (authToken) headers.authorization = `Bearer ${authToken}`;

      return fetch(`${baseUrl}/api/queues/${queueId}/status`, {
        method: "PUT",
        headers,
        body: JSON.stringify({ status })
      });
    };

    let response;

    response = await update(null, "in-progress");
    check(response.status === 401, "PUT MISSING TOKEN BLOCK");

    response = await update("invalid.token.value", "in-progress");
    check(response.status === 401, "PUT INVALID TOKEN BLOCK");

    response = await update(
      token(patient._id, "patient"),
      "in-progress"
    );
    check(response.status === 401, "PUT INVALID ROLE BLOCK");

    response = await update(
      token(doctorB._id, "doctor"),
      "in-progress"
    );
    check(response.status === 403, "PUT UNASSIGNED DOCTOR BLOCK");

    response = await update(
      token(hubB._id, "hub"),
      "in-progress"
    );
    check(response.status === 403, "PUT OTHER HUB BLOCK");

    response = await update(
      token(hubA._id, "hub"),
      "invalid-status"
    );
    check(response.status === 400, "PUT INVALID STATUS BLOCK");

    response = await update(
      token(hubA._id, "hub"),
      "in-progress"
    );
    check(response.status === 200, "PUT AUTHORIZED HUB UPDATE");

    let savedQueue = await Queue.findById(queue._id);
    let savedVisit = await Visit.findById(visit._id);

    check(
      savedQueue.status === "in-progress" &&
      savedVisit.status === "in-progress",
      "HTTP QUEUE VISIT SYNC"
    );

    response = await update(
      token(doctorA._id, "doctor"),
      "completed"
    );
    check(response.status === 200, "PUT ASSIGNED DOCTOR UPDATE");

    savedQueue = await Queue.findById(queue._id);
    savedVisit = await Visit.findById(visit._id);

    check(
      savedQueue.status === "completed" &&
      savedVisit.status === "completed",
      "HTTP COMPLETED STATUS SYNC"
    );

    response = await update(
      token(hubA._id, "hub"),
      "cancelled"
    );
    check(response.status === 400, "PUT CLOSED QUEUE UPDATE BLOCK");

    console.log("FINAL RESULT: QUEUE STATUS HTTP SECURITY PASSED");

  } catch (error) {
    console.error("QUEUE STATUS HTTP TEST FAILED:", error.message);
    process.exitCode = 1;

  } finally {
    if (server) {
      await new Promise(resolve => server.close(resolve));
      console.log("HTTP SERVER CLOSED: DONE");
    }

    for (const id of ids.queues) await Queue.deleteMany({ _id: id });
    for (const id of ids.visits) await Visit.deleteMany({ _id: id });
    for (const id of ids.patients) await Patient.deleteMany({ _id: id });
    for (const id of ids.doctors) await Doctor.deleteMany({ _id: id });
    for (const id of ids.hubs) await Hub.deleteMany({ _id: id });

    console.log("TEMP TEST DATA CLEANUP: DONE");

    if (mongoose.connection.readyState !== 0) {
      await mongoose.disconnect();
      console.log("MONGODB DISCONNECTED: DONE");
    }
  }
}

main();
