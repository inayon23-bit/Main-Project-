require("dotenv").config();

const express = require("express");
const mongoose = require("mongoose");
const jwt = require("jsonwebtoken");

const Admin = require("../models/Admin");
const Doctor = require("../models/Doctor");
const Hub = require("../models/Hub");
const queueRoutes = require("../routes/queueRoutes");

const run = async () => {
  const createdAdmins = [];
  const createdDoctors = [];
  const createdHubs = [];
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

    const hub = await Hub.create({
      name: "Queue HTTP Test Hub",
      address: "Temporary Test Address",
      contactNumber: `+230${String(suffix).slice(-8)}`,
      username: `queuehttp${suffix}`,
      password: "TemporaryHubPassword123!",
      isActive: true
    });
    createdHubs.push(hub._id);

    const doctor = await Doctor.create({
      name: "Queue HTTP Test Doctor",
      degree: "MBBS",
      bmdcNumber: `QHTTP${suffix}`,
      email: `queue-http-${suffix}@example.com`,
      whatsapp: `+230${String(suffix + 1).slice(-8)}`,
      password: "TemporaryDoctorPassword123!",
      bmdcCertificate: { original: { public_id: "queue-http-bmdc-" + suffix, resource_type: "raw", type: "test" } },
      nidDocument: { original: { public_id: "queue-http-nid-" + suffix, resource_type: "raw", type: "test" } },
      approvalStatus: "approved",
      isActive: true,
      assignedHubs: [hub._id]
    });
    createdDoctors.push(doctor._id);

    const admin = await Admin.create({
      email: `queue-http-admin-${suffix}@example.com`,
      isActive: true
    });
    createdAdmins.push(admin._id);

    console.log("TEMP TEST ACCOUNTS: PASS");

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

    const getQueues = async (authToken) => {
      const headers = {};
      if (authToken) headers.authorization = `Bearer ${authToken}`;

      return fetch(`${baseUrl}/api/queues`, { headers });
    };

    const postQueue = async (authToken) => {
      const headers = { "content-type": "application/json" };
      if (authToken) headers.authorization = `Bearer ${authToken}`;

      return fetch(`${baseUrl}/api/queues`, {
        method: "POST",
        headers,
        body: JSON.stringify({})
      });
    };

    let response;

    response = await getQueues(null);
    check(response.status === 401, "HTTP MISSING TOKEN BLOCK");

    response = await getQueues("invalid.token.value");
    check(response.status === 401, "HTTP INVALID TOKEN BLOCK");

    response = await getQueues(token(hub._id, "patient"));
    check(response.status === 401, "HTTP INVALID ROLE TOKEN BLOCK");

    response = await getQueues(token(doctor._id, "doctor"));
    check(response.status === 200, "HTTP ACTIVE DOCTOR QUEUE ACCESS");

    response = await getQueues(token(hub._id, "hub"));
    check(response.status === 200, "HTTP ACTIVE HUB QUEUE ACCESS");

    response = await getQueues(token(admin._id, "admin"));
    check(response.status === 200, "HTTP ACTIVE ADMIN QUEUE ACCESS");

    response = await fetch(`${baseUrl}/api/queues?hubId=invalid-id`, {
      headers: { authorization: `Bearer ${token(admin._id, "admin")}` }
    });
    check(response.status === 400, "HTTP INVALID HUB ID BLOCK");

    response = await fetch(`${baseUrl}/api/queues?doctorId=invalid-id`, {
      headers: { authorization: `Bearer ${token(admin._id, "admin")}` }
    });
    check(response.status === 400, "HTTP INVALID DOCTOR ID BLOCK");

    response = await postQueue(null);
    check(response.status === 401, "HTTP CREATE WITHOUT TOKEN BLOCK");

    response = await postQueue(token(doctor._id, "doctor"));
    check(response.status === 403, "HTTP DOCTOR CREATE QUEUE BLOCK");

    response = await postQueue(token(hub._id, "hub"));
    check(response.status === 400, "HTTP HUB CREATE ROUTE AUTHORIZED");

    response = await postQueue(token(admin._id, "admin"));
    check(response.status === 400, "HTTP ADMIN CREATE ROUTE AUTHORIZED");

    await Doctor.updateOne(
      { _id: doctor._id },
      { $set: { isActive: false } }
    );

    response = await getQueues(token(doctor._id, "doctor"));
    check(response.status === 403, "HTTP INACTIVE DOCTOR BLOCK");

    await Doctor.updateOne(
      { _id: doctor._id },
      { $set: { isActive: true } }
    );

    await Hub.updateOne(
      { _id: hub._id },
      { $set: { isActive: false } }
    );

    response = await getQueues(token(hub._id, "hub"));
    check(response.status === 403, "HTTP INACTIVE HUB BLOCK");

    await Hub.updateOne(
      { _id: hub._id },
      { $set: { isActive: true } }
    );

    await Admin.updateOne(
      { _id: admin._id },
      { $set: { isActive: false } }
    );

    response = await getQueues(token(admin._id, "admin"));
    check(response.status === 403, "HTTP INACTIVE ADMIN BLOCK");

    console.log("FINAL RESULT: QUEUE HTTP ROUTE SECURITY PASSED");

  } catch (error) {
    console.error("QUEUE HTTP SECURITY TEST FAILED:", error.message);
    process.exitCode = 1;

  } finally {
    if (server) {
      await new Promise(resolve => server.close(resolve));
      console.log("LOCAL HTTP SERVER CLOSED: DONE");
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
