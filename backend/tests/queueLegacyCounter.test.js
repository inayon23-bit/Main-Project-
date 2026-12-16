require("dotenv").config();

const mongoose = require("mongoose");
const Hub = require("../models/Hub");
const Doctor = require("../models/Doctor");
const Patient = require("../models/Patient");
const Queue = require("../models/Queue");
const QueueCounter = require("../models/QueueCounter");
const Visit = require("../models/Visit");
const { createQueueEntry } = require("../controllers/queueController");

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
  const suffix = Date.now().toString();
  let hub;
  let doctor;
  let patient;
  let legacyQueueId;
  let newQueueId;
  let visitId;
  let counterId;

  try {
    if (!process.env.MONGODB_URI) {
      throw new Error("MONGODB_URI is missing");
    }

    await mongoose.connect(process.env.MONGODB_URI);
    console.log("MONGODB CONNECTION: PASS");

    hub = await Hub.create({
      name: "TEST Legacy Counter Hub",
      address: "Test Address",
      contactNumber: "000000001",
      username: `test_legacy_${suffix}`,
      password: "TestPassword123"
    });

    const documentData = {
      original: {
        public_id: `legacy-test-${suffix}`,
        resource_type: "raw",
        type: "test"
      }
    };

    doctor = await Doctor.create({
      name: "TEST Legacy Counter Doctor",
      degree: "MBBS",
      bmdcNumber: `TEST-LEGACY-${suffix}`,
      email: `test_legacy_${suffix}@example.com`,
      whatsapp: "000000001",
      password: "TestPassword123",
      bmdcCertificate: documentData,
      nidDocument: documentData,
      approvalStatus: "approved",
      isActive: true,
      assignedHubs: [hub._id]
    });

    patient = await Patient.create({
      patientId: `TEST-LEGACY-${suffix}`,
      name: "TEST Legacy Patient",
      age: 30,
      mobile: "111111111",
      hub: hub._id,
      createdBy: hub._id
    });

    const now = new Date();
    const serialDate = [
      now.getFullYear(),
      String(now.getMonth() + 1).padStart(2, "0"),
      String(now.getDate()).padStart(2, "0")
    ].join("-");

    counterId = `${doctor._id}:${hub._id}:${serialDate}`;

    // Ensure this unique test counter starts empty.
    await QueueCounter.deleteOne({ _id: counterId });

    // Insert a legacy record directly, bypassing current schema validation.
    legacyQueueId = new mongoose.Types.ObjectId();

    await Queue.collection.insertOne({
      _id: legacyQueueId,
      patient: patient._id,
      doctor: doctor._id,
      hub: hub._id,
      visit: null,
      serialNumber: 500,
      visitType: "new",
      status: "waiting",
      visitDate: now,
      createdAt: now,
      updatedAt: now
    });

    const legacyRecord = await Queue.collection.findOne({
      _id: legacyQueueId
    });

    if (
      !legacyRecord ||
      legacyRecord.serialDate !== undefined ||
      legacyRecord.serialNumber !== 500
    ) {
      throw new Error("Legacy Queue record was not created correctly");
    }

    console.log("LEGACY QUEUE WITHOUT SERIAL DATE: PASS");

    const req = {
      body: {
        patientId: String(patient._id),
        doctorId: String(doctor._id),
        visitType: "new"
      },
      user: {
        id: String(hub._id),
        _id: hub._id,
        role: "hub"
      }
    };

    const res = mockResponse();

    await createQueueEntry(req, res);

    if (res.statusCode !== 201 || !res.body?.success) {
      throw new Error(
        `New Queue creation failed: HTTP ${res.statusCode}`
      );
    }

    newQueueId = res.body.queue?._id;
    visitId = res.body.visit?._id;

    const savedQueue = await Queue.findById(newQueueId);
    const savedVisit = await Visit.findById(visitId);

    if (!savedQueue || !savedVisit) {
      throw new Error("New Queue or Visit was not saved");
    }

    if (savedQueue.serialNumber !== 501) {
      throw new Error(
        `Expected serial 501, received ${savedQueue.serialNumber}`
      );
    }

    console.log("LEGACY COUNTER INITIALIZATION: PASS");
    console.log("NEW SERIAL NUMBER 501: PASS");

    if (
      String(savedQueue.visit) !== String(savedVisit._id) ||
      String(savedVisit.queue) !== String(savedQueue._id)
    ) {
      throw new Error("New Queue and Visit link is incorrect");
    }

    console.log("NEW QUEUE-VISIT LINK: PASS");

    const savedCounter = await QueueCounter.findById(counterId);

    if (!savedCounter || savedCounter.sequence !== 501) {
      throw new Error("Counter sequence was not saved as 501");
    }

    console.log("COUNTER VALUE 501: PASS");
    console.log("FINAL RESULT: ALL TESTS PASSED");

  } catch (error) {
    console.error("TEST FAILED:", error.message);
    process.exitCode = 1;

  } finally {
    try {
      if (newQueueId) {
        await Queue.deleteOne({ _id: newQueueId });
      }
      if (legacyQueueId) {
        await Queue.collection.deleteOne({ _id: legacyQueueId });
      }
      if (visitId) {
        await Visit.deleteOne({ _id: visitId });
      }
      if (counterId) {
        await QueueCounter.deleteOne({ _id: counterId });
      }
      if (patient) {
        await Patient.deleteOne({ _id: patient._id });
      }
      if (doctor) {
        await Doctor.deleteOne({ _id: doctor._id });
      }
      if (hub) {
        await Hub.deleteOne({ _id: hub._id });
      }

      console.log("TEMP TEST DATA CLEANUP: DONE");

    } catch (cleanupError) {
      console.error("CLEANUP ERROR:", cleanupError.message);
      process.exitCode = 1;
    }

    if (mongoose.connection.readyState !== 0) {
      await mongoose.disconnect();
    }
  }
}

main();
