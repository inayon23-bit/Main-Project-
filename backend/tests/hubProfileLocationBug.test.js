require("dotenv").config();

const express = require("express");
const mongoose = require("mongoose");
const jwt = require("jsonwebtoken");

const Hub = require("../models/Hub");
const hubRoutes = require("../routes/hubRoutes");

const run = async () => {
  let hub;
  let server;

  try {
    await mongoose.connect(process.env.MONGODB_URI);
    console.log("MONGODB CONNECTION: PASS");

    hub = await Hub.create({
      name: "Location Bug Test Hub",
      address: "Test Address",
      location: "Test Location",
      contactNumber: "000000001",
      username: `locationbug${Date.now()}`,
      password: "TemporaryHubPassword123!",
      isActive: true
    });
    console.log("TEMP HUB CREATION: PASS");

    const app = express();
    app.use(express.json());
    app.use("/api/hubs", hubRoutes);

    server = await new Promise((resolve, reject) => {
      const instance = app.listen(0, "127.0.0.1", () => resolve(instance));
      instance.once("error", reject);
    });

    const baseUrl = `http://127.0.0.1:${server.address().port}`;
    const token = jwt.sign(
      { id: String(hub._id), role: "hub" },
      process.env.JWT_SECRET,
      { expiresIn: "5m" }
    );

    console.log("LOCAL HTTP SERVER: PASS");

    const response = await fetch(`${baseUrl}/api/hubs/profile`, {
      method: "PUT",
      headers: {
        authorization: `Bearer ${token}`,
        "Content-Type": "application/json"
      },
      body: JSON.stringify({ location: 123 })
    });

    const body = await response.json();

    if (response.status === 500) {
      console.log("INVALID LOCATION TYPE: BUG REPRODUCED (HTTP 500)");
      console.log("EXPECTED SAFE VALIDATION: HTTP 400");
      console.log("FINAL RESULT: HUB PROFILE LOCATION BUG CONFIRMED");
    } else if (response.status === 400) {
      console.log("INVALID LOCATION TYPE: HTTP 400");
      console.log("FINAL RESULT: LOCATION VALIDATION ALREADY FIXED");
    } else {
      throw new Error(`Unexpected HTTP status: ${response.status}`);
    }

  } catch (error) {
    console.error("TEST FAILED:", error.message);
    process.exitCode = 1;
  } finally {
    if (server) {
      await new Promise(resolve => server.close(resolve));
      console.log("LOCAL HTTP SERVER CLOSED: DONE");
    }

    if (hub) {
      await Hub.deleteOne({ _id: hub._id });
      console.log("TEMP HUB CLEANUP: DONE");
    }

    if (mongoose.connection.readyState !== 0) {
      await mongoose.disconnect();
      console.log("MONGODB DISCONNECTED: DONE");
    }
  }
};

run();
