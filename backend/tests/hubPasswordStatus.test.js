require("dotenv").config();

const mongoose = require("mongoose");
const bcrypt = require("bcryptjs");
const Hub = require("../models/Hub");
const {
  resetHubPassword,
  toggleHubStatus
} = require("../controllers/adminController");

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

async function main() {
  let hub;

  try {
    if (!process.env.MONGODB_URI) {
      throw new Error("MONGODB_URI missing");
    }

    await mongoose.connect(process.env.MONGODB_URI);
    console.log("MONGODB CONNECTION: PASS");

    hub = await Hub.create({
      name: "TEST Hub Password",
      address: "TEST Address",
      contactNumber: "000000001",
      username: `test_password_${Date.now()}`,
      password: await bcrypt.hash("OldPassword123", 12)
    });

    console.log("TEMP HUB CREATION: PASS");

    const resetRes = mockResponse();

    await resetHubPassword(
      {
        params: { hubId: String(hub._id) },
        body: { newPassword: "NewPassword123" }
      },
      resetRes
    );

    if (resetRes.statusCode !== 200 || !resetRes.body.success) {
      throw new Error("Password reset failed");
    }
    console.log("HUB PASSWORD RESET: PASS");

    const savedHub = await Hub.findById(hub._id).select("+password");

    if (!(await bcrypt.compare("NewPassword123", savedHub.password))) {
      throw new Error("New password hash verification failed");
    }
    console.log("NEW PASSWORD HASH VERIFICATION: PASS");

    if (await bcrypt.compare("OldPassword123", savedHub.password)) {
      throw new Error("Old password still works");
    }
    console.log("OLD PASSWORD REPLACEMENT: PASS");

    const invalidPasswordRes = mockResponse();

    await resetHubPassword(
      {
        params: { hubId: String(hub._id) },
        body: { newPassword: "123" }
      },
      invalidPasswordRes
    );

    if (invalidPasswordRes.statusCode !== 400) {
      throw new Error("Short password was not blocked");
    }
    console.log("SHORT PASSWORD BLOCK: PASS");

    const missingPasswordRes = mockResponse();

    await resetHubPassword(
      {
        params: { hubId: String(hub._id) },
        body: {}
      },
      missingPasswordRes
    );

    if (missingPasswordRes.statusCode !== 400) {
      throw new Error("Missing password was not blocked");
    }
    console.log("MISSING PASSWORD BLOCK: PASS");

    const invalidIdRes = mockResponse();

    await resetHubPassword(
      {
        params: { hubId: "invalid-id" },
        body: { newPassword: "AnotherPass123" }
      },
      invalidIdRes
    );

    if (invalidIdRes.statusCode !== 400) {
      throw new Error("Invalid Hub ID was not blocked");
    }
    console.log("INVALID HUB ID BLOCK: PASS");

    const missingHubRes = mockResponse();

    await resetHubPassword(
      {
        params: { hubId: new mongoose.Types.ObjectId().toString() },
        body: { newPassword: "AnotherPass123" }
      },
      missingHubRes
    );

    if (missingHubRes.statusCode !== 404) {
      throw new Error("Missing Hub was not handled");
    }
    console.log("NONEXISTENT HUB BLOCK: PASS");

    const deactivateRes = mockResponse();

    await toggleHubStatus(
      {
        params: { hubId: String(hub._id) },
        body: { isActive: false }
      },
      deactivateRes
    );

    if (
      deactivateRes.statusCode !== 200 ||
      !deactivateRes.body.success ||
      deactivateRes.body.hub.isActive !== false
    ) {
      throw new Error("Hub deactivation failed");
    }
    console.log("HUB DEACTIVATION: PASS");

    const activateRes = mockResponse();

    await toggleHubStatus(
      {
        params: { hubId: String(hub._id) },
        body: { isActive: true }
      },
      activateRes
    );

    if (
      activateRes.statusCode !== 200 ||
      !activateRes.body.success ||
      activateRes.body.hub.isActive !== true
    ) {
      throw new Error("Hub activation failed");
    }
    console.log("HUB ACTIVATION: PASS");

    const invalidStatusRes = mockResponse();

    await toggleHubStatus(
      {
        params: { hubId: String(hub._id) },
        body: { isActive: "false" }
      },
      invalidStatusRes
    );

    if (invalidStatusRes.statusCode !== 400) {
      throw new Error("Invalid status type was not blocked");
    }
    console.log("INVALID STATUS TYPE BLOCK: PASS");

    const invalidStatusIdRes = mockResponse();

    await toggleHubStatus(
      {
        params: { hubId: "invalid-id" },
        body: { isActive: false }
      },
      invalidStatusIdRes
    );

    if (invalidStatusIdRes.statusCode !== 400) {
      throw new Error("Invalid status Hub ID was not blocked");
    }
    console.log("INVALID STATUS HUB ID BLOCK: PASS");

    const missingStatusRes = mockResponse();

    await toggleHubStatus(
      {
        params: { hubId: new mongoose.Types.ObjectId().toString() },
        body: { isActive: false }
      },
      missingStatusRes
    );

    if (missingStatusRes.statusCode !== 404) {
      throw new Error("Missing status Hub was not handled");
    }
    console.log("NONEXISTENT STATUS HUB BLOCK: PASS");

    const finalHub = await Hub.findById(hub._id);

    if (!finalHub || finalHub.isActive !== true) {
      throw new Error("Final Hub status is incorrect");
    }

    if (Object.prototype.hasOwnProperty.call(deactivateRes.body.hub, "password")) {
      throw new Error("Password exposed in status response");
    }
    console.log("PASSWORD RESPONSE PROTECTION: PASS");

    console.log("FINAL RESULT: ALL HUB PASSWORD STATUS TESTS PASSED");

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
