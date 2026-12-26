require("dotenv").config();

const mongoose = require("mongoose");
const bcrypt = require("bcryptjs");
const Hub = require("../models/Hub");
const {
  getAllHubs,
  updateHub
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

    const username = `test_profile_${Date.now()}`;

    hub = await Hub.create({
      name: "TEST Hub Original",
      address: "TEST Address",
      location: "TEST Location",
      contactNumber: "000000001",
      username,
      password: await bcrypt.hash("HubPassword123", 12)
    });

    console.log("TEMP HUB CREATION: PASS");

    const listRes = mockResponse();
    await getAllHubs({}, listRes);

    if (
      listRes.statusCode !== 200 ||
      !listRes.body.success ||
      !Array.isArray(listRes.body.hubs)
    ) {
      throw new Error("Hub list failed");
    }
    console.log("HUB LIST API: PASS");

    const listedHub = listRes.body.hubs.find(
      item => String(item._id) === String(hub._id)
    );

    if (!listedHub) {
      throw new Error("Created Hub missing from list");
    }
    console.log("CREATED HUB FOUND IN LIST: PASS");

    if (
      Object.prototype.hasOwnProperty.call(listedHub, "password") ||
      Object.prototype.hasOwnProperty.call(listedHub, "__v")
    ) {
      throw new Error("Sensitive fields exposed");
    }
    console.log("PASSWORD AND __v PROTECTION: PASS");

    const updateRes = mockResponse();

    await updateHub(
      {
        params: { hubId: String(hub._id) },
        body: {
          name: "TEST Hub Updated",
          address: "Updated Address",
          location: "Updated Location",
          contactNumber: "000000002"
        }
      },
      updateRes
    );

    if (
      updateRes.statusCode !== 200 ||
      !updateRes.body.success ||
      updateRes.body.hub.name !== "TEST Hub Updated" ||
      updateRes.body.hub.address !== "Updated Address" ||
      updateRes.body.hub.location !== "Updated Location" ||
      updateRes.body.hub.contactNumber !== "000000002"
    ) {
      throw new Error("Hub profile update failed");
    }
    console.log("HUB PROFILE UPDATE: PASS");

    const oversizedUpdateCases = [
      ["NAME", "name", "N".repeat(121)],
      ["ADDRESS", "address", "A".repeat(301)],
      ["LOCATION", "location", "L".repeat(121)],
      ["CONTACT NUMBER", "contactNumber", "1".repeat(31)]
    ];

    for (const [label, field, value] of oversizedUpdateCases) {
      const oversizedRes = mockResponse();

      await updateHub(
        {
          params: { hubId: String(hub._id) },
          body: { [field]: value }
        },
        oversizedRes
      );

      if (oversizedRes.statusCode !== 400) {
        throw new Error(`${label} oversized update was not blocked`);
      }

      console.log(`OVERSIZED UPDATE ${label} BLOCK: PASS`);
    }

    const unchangedHub = await Hub.findById(hub._id);

    if (
      unchangedHub.name !== "TEST Hub Updated" ||
      unchangedHub.address !== "Updated Address" ||
      unchangedHub.location !== "Updated Location" ||
      unchangedHub.contactNumber !== "000000002"
    ) {
      throw new Error("Oversized update modified Hub data");
    }

    console.log("OVERSIZED UPDATE DATA PRESERVATION: PASS");

    const passwordCheck = await Hub.findById(hub._id).select("+password");

    if (!(await bcrypt.compare("HubPassword123", passwordCheck.password))) {
      throw new Error("Profile update changed password");
    }
    console.log("PASSWORD PRESERVATION: PASS");

    const invalidIdRes = mockResponse();
    await updateHub(
      { params: { hubId: "invalid-id" }, body: { name: "Invalid" } },
      invalidIdRes
    );

    if (invalidIdRes.statusCode !== 400) {
      throw new Error("Invalid Hub ID was not blocked");
    }
    console.log("INVALID HUB ID BLOCK: PASS");

    const emptyUpdateRes = mockResponse();
    await updateHub(
      { params: { hubId: String(hub._id) }, body: {} },
      emptyUpdateRes
    );

    if (emptyUpdateRes.statusCode !== 400) {
      throw new Error("Empty update was not blocked");
    }
    console.log("EMPTY UPDATE BLOCK: PASS");

    const invalidFieldRes = mockResponse();
    await updateHub(
      {
        params: { hubId: String(hub._id) },
        body: { name: "   " }
      },
      invalidFieldRes
    );

    if (invalidFieldRes.statusCode !== 400) {
      throw new Error("Invalid field was not blocked");
    }
    console.log("INVALID FIELD BLOCK: PASS");

    const missingRes = mockResponse();
    await updateHub(
      {
        params: { hubId: new mongoose.Types.ObjectId().toString() },
        body: { name: "Missing Hub" }
      },
      missingRes
    );

    if (missingRes.statusCode !== 404) {
      throw new Error("Missing Hub was not handled");
    }
    console.log("NONEXISTENT HUB BLOCK: PASS");

    console.log("FINAL RESULT: ALL HUB LIST PROFILE TESTS PASSED");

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
