require("dotenv").config();

const express = require("express");
const mongoose = require("mongoose");
const jwt = require("jsonwebtoken");

const Hub = require("../models/Hub");
const Patient = require("../models/Patient");
const patientRoutes = require("../routes/patientRoutes");

const run = async () => {
  const createdHubs = [];
  const createdPatients = [];
  let server;

  try {
    await mongoose.connect(process.env.MONGODB_URI);
    console.log("MONGODB CONNECTION: PASS");

    const suffix = `${Date.now()}${Math.floor(Math.random() * 1000)}`;

    const hub = await Hub.create({
      name: "Ownership Test Hub",
      address: "Temporary Address",
      contactNumber: `+230${String(suffix).slice(-8)}`,
      username: `ownership${suffix}`,
      password: "TemporaryHubPassword123!",
      isActive: true
    });
    createdHubs.push(hub._id);

    const patient = await Patient.create({
      patientId: `HO-${suffix}`,
      name: "Ownership Test Patient",
      age: 30,
      mobile: "23055551234",
      hub: hub._id,
      createdBy: hub._id
    });
    createdPatients.push(patient._id);

    console.log("TEMP HUB AND PATIENT: PASS");

    const app = express();
    app.use(express.json());
    app.use("/api/patients", patientRoutes);

    server = await new Promise((resolve, reject) => {
      const instance = app.listen(0, "127.0.0.1", () => resolve(instance));
      instance.once("error", reject);
    });

    const baseUrl = `http://127.0.0.1:${server.address().port}`;
    const oldToken = jwt.sign(
      { id: String(hub._id), role: "hub" },
      process.env.JWT_SECRET,
      { expiresIn: "5m" }
    );

    const request = () => fetch(
      `${baseUrl}/api/patients`,
      { headers: { authorization: `Bearer ${oldToken}` } }
    );

    let response = await request();
    if (response.status !== 200) {
      throw new Error(`Active Hub expected 200, got ${response.status}`);
    }
    console.log("ACTIVE HUB ACCESS: PASS");

    await Hub.updateOne({ _id: hub._id }, { $set: { isActive: false } });

    response = await request();
    if (response.status !== 403) {
      throw new Error(`Inactive Hub expected 403, got ${response.status}`);
    }
    console.log("INACTIVE HUB TOKEN BLOCK: PASS");

    await Hub.updateOne({ _id: hub._id }, { $set: { isActive: true } });

    await Hub.deleteOne({ _id: hub._id });
    response = await request();

    if (response.status !== 401) {
      throw new Error(`Deleted Hub expected 401, got ${response.status}`);
    }
    console.log("DELETED HUB TOKEN BLOCK: PASS");

    console.log("FINAL RESULT: HUB OWNERSHIP SECURITY PASSED");

  } catch (error) {
    console.error("HUB OWNERSHIP TEST FAILED:", error.message);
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
