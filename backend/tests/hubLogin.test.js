require("dotenv").config();

const mongoose = require("mongoose");
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");

const Hub = require("../models/Hub");
const { loginHub } = require("../controllers/authController");

process.env.JWT_SECRET = "phase7-hub-login-test-secret";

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
  await loginHub(req, res);
  return res;
}

async function main() {
  const username = `test_login_${Date.now()}`;
  let hub;

  try {
    if (!process.env.MONGODB_URI) {
      throw new Error("MONGODB_URI is not configured");
    }

    await mongoose.connect(process.env.MONGODB_URI);
    console.log("MONGODB CONNECTION: PASS");

    const password = "HubPassword123";
    const hashedPassword = await bcrypt.hash(password, 12);

    hub = await Hub.create({
      name: "TEST Login Hub",
      address: "TEST Address",
      contactNumber: "000000001",
      username,
      password: hashedPassword,
      isActive: true
    });

    console.log("TEMP HUB CREATION: PASS");

    const valid = await call({
      username: username.toUpperCase(),
      password
    });

    if (
      valid.statusCode !== 200 ||
      !valid.body.success ||
      !valid.body.token ||
      valid.body.hub.username !== username
    ) {
      throw new Error("Valid Hub login failed");
    }
    console.log("VALID HUB LOGIN: PASS");
    console.log("USERNAME NORMALIZATION: PASS");

    const decoded = jwt.verify(
      valid.body.token,
      process.env.JWT_SECRET
    );

    if (
      String(decoded.id) !== String(hub._id) ||
      decoded.role !== "hub"
    ) {
      throw new Error("Hub JWT payload is incorrect");
    }
    console.log("HUB JWT ID AND ROLE: PASS");

    const expiresIn = decoded.exp - decoded.iat;
    if (expiresIn !== 7 * 24 * 60 * 60) {
      throw new Error("Hub JWT expiry is not 7 days");
    }
    console.log("SEVEN DAY JWT EXPIRY: PASS");

    if (
      Object.prototype.hasOwnProperty.call(
        valid.body.hub,
        "password"
      )
    ) {
      throw new Error("Password exposed in response");
    }
    console.log("PASSWORD RESPONSE PROTECTION: PASS");

    const wrongPassword = await call({
      username,
      password: "WrongPassword123"
    });

    if (wrongPassword.statusCode !== 401) {
      throw new Error("Wrong password was not blocked");
    }
    console.log("WRONG PASSWORD BLOCK: PASS");

    const unknownUser = await call({
      username: `unknown_${Date.now()}`,
      password
    });

    if (unknownUser.statusCode !== 401) {
      throw new Error("Unknown username was not blocked");
    }
    console.log("UNKNOWN USER BLOCK: PASS");

    const missingFields = await call({
      username,
      password: ""
    });

    if (missingFields.statusCode !== 400) {
      throw new Error("Missing credentials were not blocked");
    }
    console.log("MISSING CREDENTIALS BLOCK: PASS");

    await Hub.updateOne(
      { _id: hub._id },
      { $set: { isActive: false } }
    );

    const inactive = await call({
      username,
      password
    });

    if (inactive.statusCode !== 403) {
      throw new Error("Inactive Hub login was not blocked");
    }
    console.log("INACTIVE HUB BLOCK: PASS");

    console.log("FINAL RESULT: ALL HUB LOGIN TESTS PASSED");

  } catch (error) {
    console.error("TEST FAILED:", error.message);
    process.exitCode = 1;
  } finally {
    try {
      if (hub) {
        await Hub.deleteOne({ _id: hub._id });
      }
      console.log("TEMP HUB DATA CLEANUP: DONE");
    } catch (error) {
      console.error("CLEANUP ERROR:", error.message);
      process.exitCode = 1;
    }

    await mongoose.disconnect();
  }
}

main();
