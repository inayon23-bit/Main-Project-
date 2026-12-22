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
      name: "Profile Security Test Hub",
      address: "Test Address",
      location: "Test Location",
      contactNumber: "000000001",
      username: `profilesec${Date.now()}`,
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

    const headers = {
      authorization: `Bearer ${token}`,
      "Content-Type": "application/json"
    };

    console.log("LOCAL HTTP SERVER: PASS");

    let response = await fetch(`${baseUrl}/api/hubs/profile`);
    if (response.status !== 401) throw new Error("Missing token not blocked");
    console.log("PROFILE MISSING TOKEN BLOCK: PASS");

    response = await fetch(`${baseUrl}/api/hubs/profile`, {
      headers: { authorization: "Bearer invalid-token" }
    });
    if (response.status !== 401) throw new Error("Invalid token not blocked");
    console.log("PROFILE INVALID TOKEN BLOCK: PASS");

    response = await fetch(`${baseUrl}/api/hubs/profile`, { headers });
    let body = await response.json();

    if (response.status !== 200 || !body.success) {
      throw new Error("Own Hub profile access failed");
    }
    console.log("OWN HUB PROFILE ACCESS: PASS");

    if (Object.prototype.hasOwnProperty.call(body.hub, "password")) {
      throw new Error("Password exposed in profile");
    }
    console.log("PROFILE PASSWORD PRIVACY: PASS");

    response = await fetch(`${baseUrl}/api/hubs/profile`, {
      method: "PUT",
      headers,
      body: JSON.stringify({ name: "Updated Security Hub" })
    });
    body = await response.json();

    if (response.status !== 200 || body.hub.name !== "Updated Security Hub") {
      throw new Error("Valid profile update failed");
    }
    console.log("VALID PROFILE UPDATE: PASS");

    for (const value of [123, null, {}, []]) {
      response = await fetch(`${baseUrl}/api/hubs/profile`, {
        method: "PUT",
        headers,
        body: JSON.stringify({ location: value })
      });

      if (response.status !== 400) {
        throw new Error(`Invalid location type not blocked: ${JSON.stringify(value)}; HTTP ${response.status}`);
      }
    }
    console.log("INVALID LOCATION TYPES BLOCK: PASS");

    response = await fetch(`${baseUrl}/api/hubs/profile`, {
      method: "PUT",
      headers,
      body: JSON.stringify({ location: "" })
    });
    if (response.status !== 200) throw new Error("Empty location compatibility failed");
    console.log("EMPTY LOCATION COMPATIBILITY: PASS");

    response = await fetch(`${baseUrl}/api/hubs/profile`, {
      method: "PUT",
      headers,
      body: JSON.stringify({ name: "   " })
    });
    if (response.status !== 400) throw new Error("Empty name not blocked");
    console.log("EMPTY REQUIRED FIELD BLOCK: PASS");

    response = await fetch(`${baseUrl}/api/hubs/profile`, {
      method: "PUT",
      headers,
      body: JSON.stringify({ password: "ChangedPassword123!" })
    });
    if (response.status !== 400) throw new Error("Unauthorized field-only update not blocked");
    console.log("UNAUTHORIZED PROFILE FIELD BLOCK: PASS");

    const savedHub = await Hub.findById(hub._id).select("+password");
    if (savedHub.password === "ChangedPassword123!") {
      throw new Error("Hub password was unexpectedly changed");
    }
    console.log("PROFILE UPDATE PASSWORD PROTECTION: PASS");

    console.log("FINAL RESULT: HUB PROFILE HTTP SECURITY PASSED");

  } catch (error) {
    console.error("HUB PROFILE HTTP SECURITY FAILED:", error.message);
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
