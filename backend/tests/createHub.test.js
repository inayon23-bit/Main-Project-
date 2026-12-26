require("dotenv").config();

const mongoose = require("mongoose");
const bcrypt = require("bcryptjs");
const Hub = require("../models/Hub");
const { createHub } = require("../controllers/adminController");

function mockResponse() {
  return {
    statusCode: 200,
    body: null,
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(data) {
      this.body = data;
      return this;
    }
  };
}

async function call(body) {
  const req = { body };
  const res = mockResponse();
  await createHub(req, res);
  return res;
}

async function main() {
  const suffix = Date.now().toString();
  const username = `test_hub_${suffix}`;
  let hub;

  try {
    await mongoose.connect(process.env.MONGODB_URI);
    console.log("MONGODB CONNECTION: PASS");

    const created = await call({
      name: "TEST Pulse Hub",
      address: "TEST Address",
      location: "TEST Location",
      contactNumber: "000000001",
      username: username.toUpperCase(),
      password: "TestPassword123"
    });

    if (
      created.statusCode !== 201 ||
      !created.body.success ||
      created.body.hub.username !== username
    ) {
      throw new Error("Hub creation failed");
    }

    hub = await Hub.findById(created.body.hub.id).select("+password");

    if (!hub) throw new Error("Hub not saved in database");
    console.log("HUB CREATION: PASS");

    if (hub.username !== username) {
      throw new Error("Username normalization failed");
    }
    console.log("USERNAME NORMALIZATION: PASS");

    if (
      !hub.password ||
      hub.password === "TestPassword123" ||
      !(await bcrypt.compare("TestPassword123", hub.password))
    ) {
      throw new Error("Password hashing failed");
    }
    console.log("BCRYPT PASSWORD HASH: PASS");

    if (
      Object.prototype.hasOwnProperty.call(
        created.body.hub,
        "password"
      )
    ) {
      throw new Error("Password exposed in API response");
    }
    console.log("PASSWORD RESPONSE PROTECTION: PASS");

    const duplicate = await call({
      name: "Duplicate Hub",
      address: "TEST Address",
      contactNumber: "000000002",
      username,
      password: "TestPassword123"
    });

    if (duplicate.statusCode !== 409) {
      throw new Error("Duplicate username was not blocked");
    }
    console.log("DUPLICATE USERNAME BLOCK: PASS");

    const missing = await call({
      address: "TEST Address",
      contactNumber: "000000003",
      username: `missing_${suffix}`,
      password: "TestPassword123"
    });

    if (missing.statusCode !== 400) {
      throw new Error("Missing required field was not blocked");
    }
    console.log("MISSING REQUIRED FIELD BLOCK: PASS");

    const invalidLocation = await call({
      name: "Invalid Location Hub",
      address: "TEST Address",
      location: 123,
      contactNumber: "000000004",
      username: `invalid_location_${suffix}`,
      password: "TestPassword123"
    });

    if (invalidLocation.statusCode !== 400) {
      throw new Error("Invalid location was not blocked");
    }
    console.log("INVALID LOCATION BLOCK: PASS");

    const shortPassword = await call({
      name: "Short Password Hub",
      address: "TEST Address",
      contactNumber: "000000005",
      username: `short_password_${suffix}`,
      password: "123"
    });

    if (shortPassword.statusCode !== 400) {
      throw new Error("Short password was not blocked");
    }
    console.log("SHORT PASSWORD BLOCK: PASS");


    const oversizedCases = [
      ["NAME", "name", "N".repeat(121)],
      ["ADDRESS", "address", "A".repeat(301)],
      ["LOCATION", "location", "L".repeat(121)],
      ["CONTACT NUMBER", "contactNumber", "1".repeat(31)],
      ["USERNAME", "username", `u${"x".repeat(50)}`]
    ];

    for (const [label, field, value] of oversizedCases) {
      const candidate = {
        name: "Oversized Test Hub",
        address: "TEST Address",
        location: "TEST Location",
        contactNumber: "000000006",
        username: `oversize_${field}_${suffix}`,
        password: "TestPassword123"
      };
      candidate[field] = value;

      const result = await call(candidate);

      if (result.statusCode === 201) {
        await Hub.deleteOne({
          username: candidate.username.trim().toLowerCase()
        });
      }

      if (result.statusCode !== 400) {
        throw new Error(`${label} maximum length was not enforced`);
      }
      console.log(`OVERSIZED ${label} BLOCK: PASS`);
    }

    console.log("FINAL RESULT: ALL CREATE HUB TESTS PASSED");
  } catch (error) {
    console.error("TEST FAILED:", error.message);
    process.exitCode = 1;
  } finally {
    try {
      if (hub) await Hub.deleteOne({ _id: hub._id });
      console.log("TEMP HUB DATA CLEANUP: DONE");
    } catch (error) {
      console.error("CLEANUP ERROR:", error.message);
      process.exitCode = 1;
    }

    await mongoose.disconnect();
  }
}

main();
