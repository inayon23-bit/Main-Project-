require("dotenv").config();

const mongoose = require("mongoose");
const Hub = require("../models/Hub");
const Doctor = require("../models/Doctor");
const Patient = require("../models/Patient");
const Queue = require("../models/Queue");
const Visit = require("../models/Visit");
const { updateQueueStatus } = require("../controllers/queueController");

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

async function updateStatus(queueId, user, status) {
  const req = {
    params: { queueId: String(queueId) },
    user,
    body: { status }
  };

  const res = mockResponse();
  await updateQueueStatus(req, res);
  return res;
}

async function main() {
  const suffix = Date.now().toString();

  let hub;
  let doctor;
  let patient;
  let queue;
  let visit;

  try {
    if (!process.env.MONGODB_URI) {
      throw new Error("MONGODB_URI is missing");
    }

    await mongoose.connect(process.env.MONGODB_URI);
    console.log("MONGODB CONNECTION: PASS");

    hub = await Hub.create({
      name: "TEST Status Sync Hub",
      address: "Test Address",
      contactNumber: "000000001",
      username: `test_sync_${suffix}`,
      password: "TestPassword123"
    });

    const documentData = {
      original: {
        public_id: `test-${suffix}`,
        resource_type: "raw",
        type: "test"
      }
    };

    doctor = await Doctor.create({
      name: "TEST Status Sync Doctor",
      degree: "MBBS",
      bmdcNumber: `TEST-SYNC-${suffix}`,
      email: `test_sync_${suffix}@example.com`,
      whatsapp: "000000001",
      password: "TestPassword123",
      bmdcCertificate: documentData,
      nidDocument: documentData,
      approvalStatus: "approved",
      isActive: true,
      assignedHubs: [hub._id]
    });

    patient = await Patient.create({
      patientId: `TEST-SYNC-${suffix}`,
      name: "TEST Status Patient",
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

    queue = await Queue.create({
      patient: patient._id,
      doctor: doctor._id,
      hub: hub._id,
      serialNumber: 910000 + Math.floor(Math.random() * 8000),
      serialDate,
      visitType: "new",
      status: "waiting",
      visitDate: now
    });

    visit = await Visit.create({
      patient: patient._id,
      doctor: doctor._id,
      hub: hub._id,
      queue: queue._id,
      visitType: "new",
      status: "waiting",
      visitDate: now,
      createdBy: hub._id
    });

    queue.visit = visit._id;
    await queue.save();

    console.log("TEST DATA CREATED: PASS");

    const doctorUser = {
      id: String(doctor._id),
      _id: doctor._id,
      role: "doctor"
    };

    // Test 1: waiting -> in-progress
    let result = await updateStatus(
      queue._id,
      doctorUser,
      "in-progress"
    );

    if (result.statusCode !== 200) {
      throw new Error(`In-progress update failed: ${result.statusCode}`);
    }

    let savedQueue = await Queue.findById(queue._id);
    let savedVisit = await Visit.findById(visit._id);

    if (
      savedQueue.status !== "in-progress" ||
      savedVisit.status !== "in-progress"
    ) {
      throw new Error("Queue and Visit did not sync to in-progress");
    }

    console.log("IN-PROGRESS QUEUE-VISIT SYNC: PASS");

    // Test 2: in-progress -> completed
    result = await updateStatus(
      queue._id,
      doctorUser,
      "completed"
    );

    if (result.statusCode !== 200) {
      throw new Error(`Completed update failed: ${result.statusCode}`);
    }

    savedQueue = await Queue.findById(queue._id);
    savedVisit = await Visit.findById(visit._id);

    if (
      savedQueue.status !== "completed" ||
      savedVisit.status !== "completed"
    ) {
      throw new Error("Queue and Visit did not sync to completed");
    }

    console.log("COMPLETED QUEUE-VISIT SYNC: PASS");

    // Test 3: closed queue cannot be changed
    result = await updateStatus(
      queue._id,
      doctorUser,
      "cancelled"
    );

    if (result.statusCode !== 400) {
      throw new Error(
        `Closed queue was not blocked: ${result.statusCode}`
      );
    }

    savedQueue = await Queue.findById(queue._id);
    savedVisit = await Visit.findById(visit._id);

    if (
      savedQueue.status !== "completed" ||
      savedVisit.status !== "completed"
    ) {
      throw new Error("Closed queue status changed unexpectedly");
    }

    console.log("CLOSED QUEUE UPDATE BLOCK: PASS");

    // Test 4: invalid status rejected
    result = await updateStatus(
      queue._id,
      doctorUser,
      "invalid-status"
    );

    if (result.statusCode !== 400) {
      throw new Error(
        `Invalid status was not rejected: ${result.statusCode}`
      );
    }

    console.log("INVALID STATUS REJECTION: PASS");

    // Test 5: another doctor cannot update this queue
    const otherDoctorId = new mongoose.Types.ObjectId();

    result = await updateStatus(
      queue._id,
      {
        id: String(otherDoctorId),
        role: "doctor"
      },
      "in-progress"
    );

    if (result.statusCode !== 403) {
      throw new Error(
        `Unauthorized doctor was not blocked: ${result.statusCode}`
      );
    }

    console.log("UNAUTHORIZED DOCTOR BLOCK: PASS");

    console.log("FINAL RESULT: ALL TESTS PASSED");

  } catch (error) {
    console.error("TEST FAILED:", error.message);
    process.exitCode = 1;

  } finally {
    try {
      if (queue) {
        await Queue.deleteOne({ _id: queue._id });
      }
      if (visit) {
        await Visit.deleteOne({ _id: visit._id });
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
