require("dotenv").config();

const mongoose = require("mongoose");
const jwt = require("jsonwebtoken");

const Admin = require("../models/Admin");
const protect = require("../middleware/authMiddleware");

const testEmail = `phase7-jwt-${Date.now()}@example.test`;
const testSecret = "phase7-admin-auth-test-secret";

process.env.JWT_SECRET = testSecret;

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

async function call(token) {
  let nextCalled = false;

  const req = {
    headers: token
      ? { authorization: `Bearer ${token}` }
      : {}
  };

  const res = mockResponse();

  await protect(req, res, () => {
    nextCalled = true;
  });

  return { req, res, nextCalled };
}

async function main() {
  let admin;

  try {
    if (!process.env.MONGODB_URI) {
      throw new Error("MONGODB_URI is not configured");
    }

    await mongoose.connect(process.env.MONGODB_URI);
    console.log("MONGODB CONNECTION: PASS");

    admin = await Admin.create({
      email: testEmail,
      isActive: true
    });

    const noToken = await call(null);
    if (noToken.res.statusCode !== 401 || noToken.nextCalled) {
      throw new Error("Missing token was not blocked");
    }
    console.log("MISSING TOKEN BLOCK: PASS");

    const invalidToken = await call("invalid.jwt.token");
    if (invalidToken.res.statusCode !== 401 || invalidToken.nextCalled) {
      throw new Error("Invalid token was not blocked");
    }
    console.log("INVALID TOKEN BLOCK: PASS");

    const expiredToken = jwt.sign(
      { id: admin._id, role: "admin" },
      testSecret,
      { expiresIn: -1 }
    );

    const expired = await call(expiredToken);
    if (expired.res.statusCode !== 401 || expired.nextCalled) {
      throw new Error("Expired token was not blocked");
    }
    console.log("EXPIRED TOKEN BLOCK: PASS");

    const validToken = jwt.sign(
      { id: admin._id, role: "admin" },
      testSecret,
      { expiresIn: "7d" }
    );

    const valid = await call(validToken);

    if (
      !valid.nextCalled ||
      valid.res.statusCode !== 200 ||
      !valid.req.user ||
      valid.req.user.role !== "admin" ||
      String(valid.req.user.id) !== String(admin._id)
    ) {
      throw new Error("Valid Admin JWT authentication failed");
    }
    console.log("VALID ADMIN JWT: PASS");
    console.log("ADMIN ID AND ROLE ATTACHMENT: PASS");

    await Admin.updateOne(
      { _id: admin._id },
      { $set: { isActive: false } }
    );

    const inactive = await call(validToken);
    if (inactive.res.statusCode !== 403 || inactive.nextCalled) {
      throw new Error("Inactive Admin access was not blocked");
    }
    console.log("INACTIVE ADMIN BLOCK: PASS");

    await Admin.deleteOne({ _id: admin._id });
    admin = null;

    const deleted = await call(validToken);
    if (deleted.res.statusCode !== 401 || deleted.nextCalled) {
      throw new Error("Deleted Admin access was not blocked");
    }
    console.log("DELETED ADMIN TOKEN BLOCK: PASS");

    const wrongRoleToken = jwt.sign(
      { id: new mongoose.Types.ObjectId(), role: "unknown" },
      testSecret,
      { expiresIn: "7d" }
    );

    const wrongRole = await call(wrongRoleToken);
    if (wrongRole.res.statusCode !== 401 || wrongRole.nextCalled) {
      throw new Error("Unknown role was not blocked");
    }
    console.log("UNKNOWN ROLE BLOCK: PASS");

    console.log("FINAL RESULT: ALL ADMIN JWT TESTS PASSED");

  } catch (error) {
    console.error("TEST FAILED:", error.message);
    process.exitCode = 1;
  } finally {
    try {
      if (admin) {
        await Admin.deleteOne({ _id: admin._id });
      }
      console.log("TEMP ADMIN DATA CLEANUP: DONE");
    } catch (error) {
      console.error("CLEANUP ERROR:", error.message);
      process.exitCode = 1;
    }

    await mongoose.disconnect();
  }
}

main();
