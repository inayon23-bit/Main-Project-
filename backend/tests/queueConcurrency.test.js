require("dotenv").config();

const mongoose = require("mongoose");

const Hub = require("../models/Hub");
const Doctor = require("../models/Doctor");
const Patient = require("../models/Patient");
const Queue = require("../models/Queue");
const QueueCounter = require("../models/QueueCounter");
const Visit = require("../models/Visit");

const { createQueueEntry } = require("../controllers/queueController");

const getLocalSerialDate = date => {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
};

const makeResponse = () => ({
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
});

async function runTest() {
  let hub;
  let doctor;
  const patients = [];

  const serialDate = getLocalSerialDate(new Date());

  try {
    await mongoose.connect(process.env.MONGODB_URI);

    const unique = Date.now().toString();

    hub = await Hub.create({
      name: "TEST QUEUE CONCURRENCY HUB",
      address: "TEST ADDRESS",
      contactNumber: "0000000000",
      username: `testqueue${unique}`,
      password: "test-password",
      isActive: true
    });

    const testDocument = {
      original: {
        public_id: `test-${unique}`,
        resource_type: "raw",
        type: "authenticated"
      }
    };

    doctor = await Doctor.create({
      name: "TEST QUEUE DOCTOR",
      degree: "MBBS",
      bmdcNumber: `TEST-BMDC-${unique}`,
      email: `testqueue${unique}@example.com`,
      whatsapp: "0000000000",
      password: "test-password",
      bmdcCertificate: testDocument,
      nidDocument: testDocument,
      approvalStatus: "approved",
      isActive: true,
      assignedHubs: [hub._id]
    });

    for (let i = 1; i <= 3; i++) {
      const patient = await Patient.create({
        patientId: `TEST-QUEUE-${unique}-${i}`,
        name: `TEST PATIENT ${i}`,
        age: 30 + i,
        mobile: "0000000000",
        hub: hub._id,
        createdBy: hub._id,
        chiefComplaint: "Concurrency test"
      });

      patients.push(patient);
    }

    console.log("TEST DATA CREATED: PASS");

    const results = await Promise.all(
      patients.map(async (patient, index) => {
        const res = makeResponse();

        await createQueueEntry(
          {
            user: {
              id: String(hub._id),
              role: "hub"
            },
            body: {
              patientId: String(patient._id),
              doctorId: String(doctor._id),
              visitType: "new",
              hubComplaint: `Hub complaint ${index + 1}`
            }
          },
          res
        );

        return {
          status: res.statusCode,
          body: res.body
        };
      })
    );

    const queues = await Queue.find({
      doctor: doctor._id,
      hub: hub._id,
      serialDate
    }).sort({ serialNumber: 1 });

    const visits = await Visit.find({
      doctor: doctor._id,
      hub: hub._id
    });

    const serials = queues.map(q => q.serialNumber);
    const expected = [1, 2, 3];

    const allCreated = results.every(r => r.status === 201);
    const serialsCorrect =
      JSON.stringify(serials) === JSON.stringify(expected);

    console.log("QUEUE LINK DETAILS:", queues.map(q => ({
      queueId: String(q._id),
      visitId: String(q.visit),
      patientId: String(q.patient)
    })));
    console.log("VISIT DETAILS:", visits.map(v => ({
      visitId: String(v._id),
      queueId: String(v.queue),
      hubComplaint: v.hubComplaint,
      chiefComplaint: v.chiefComplaint
    })));

    const visitsCorrect =
      queues.length === 3 &&
      visits.length === 3 &&
      queues.every(q =>
        visits.some(v =>
          String(v._id) === String(q.visit) &&
          String(v.queue) === String(q._id) &&
          v.hubComplaint === `Hub complaint ${patients.findIndex(p => String(p._id) === String(q.patient)) + 1}` &&
          v.chiefComplaint === ""
        )
      );

    const lockRecords = await Patient.find({
      _id: { $in: patients.map(p => p._id) }
    }).select("+fileUploadLockToken");

    const locksReleased = lockRecords.every(
      p => !p.fileUploadLockToken
    );

    console.log("THREE REQUESTS STATUS:", results.map(r => r.status));
    console.log("SERIAL NUMBERS:", serials);
    console.log("QUEUE CREATION:", allCreated ? "PASS" : "FAIL");
    console.log("SERIAL CONCURRENCY:", serialsCorrect ? "PASS" : "FAIL");
    console.log("QUEUE-VISIT LINK:", visitsCorrect ? "PASS" : "FAIL");
    console.log("PATIENT LOCK RELEASE:", locksReleased ? "PASS" : "FAIL");

    if (
      !allCreated ||
      !serialsCorrect ||
      !visitsCorrect ||
      !locksReleased
    ) {
      throw new Error("QUEUE CONCURRENCY TEST FAILED");
    }

    console.log("FINAL RESULT: PASS");

  } catch (error) {
    console.error("TEST ERROR:", error.message);
    process.exitCode = 1;

  } finally {
    if (hub && doctor) {
      await Queue.deleteMany({
        doctor: doctor._id,
        hub: hub._id
      });

      await Visit.deleteMany({
        doctor: doctor._id,
        hub: hub._id
      });

      await QueueCounter.deleteMany({
        _id: `${doctor._id}:${hub._id}:${serialDate}`
      });

      if (patients.length) {
        await Patient.deleteMany({
          _id: { $in: patients.map(p => p._id) }
        });
      }

      await Doctor.deleteOne({ _id: doctor._id });
      await Hub.deleteOne({ _id: hub._id });

      console.log("TEMP TEST DATA CLEANUP: DONE");
    }

    await mongoose.disconnect();
  }
}

runTest();
