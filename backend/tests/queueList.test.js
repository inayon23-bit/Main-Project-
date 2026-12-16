require("dotenv").config();

const mongoose = require("mongoose");
const Hub = require("../models/Hub");
const Doctor = require("../models/Doctor");
const Patient = require("../models/Patient");
const Queue = require("../models/Queue");
const Visit = require("../models/Visit");
const { getWaitingList } = require("../controllers/queueController");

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

function getRows(body) {
  if (Array.isArray(body)) return body;
  if (Array.isArray(body?.data)) return body.data;
  if (Array.isArray(body?.queues)) return body.queues;
  if (Array.isArray(body?.results)) return body.results;
  return null;
}

async function callList(user, query = {}) {
  const req = { user, query };
  const res = mockResponse();
  await getWaitingList(req, res);
  return res;
}

async function main() {
  const suffix = Date.now().toString();
  const hubs = [];
  const doctors = [];
  const patients = [];
  const queues = [];
  const visits = [];

  try {
    await mongoose.connect(process.env.MONGODB_URI);
    console.log("MONGODB CONNECTION: PASS");

    const hubA = await Hub.create({
      name: "TEST Queue Hub A",
      address: "Test Address A",
      contactNumber: "000000001",
      username: `test_queue_a_${suffix}`,
      password: "TestPassword123"
    });
    hubs.push(hubA);

    const hubB = await Hub.create({
      name: "TEST Queue Hub B",
      address: "Test Address B",
      contactNumber: "000000002",
      username: `test_queue_b_${suffix}`,
      password: "TestPassword123"
    });
    hubs.push(hubB);

    const documentData = {
      original: {
        public_id: `test-${suffix}`,
        resource_type: "raw",
        type: "test"
      }
    };

    const doctorA = await Doctor.create({
      name: "TEST Queue Doctor A",
      degree: "MBBS",
      bmdcNumber: `TEST-QA-${suffix}`,
      email: `test_queue_a_${suffix}@example.com`,
      whatsapp: "000000001",
      password: "TestPassword123",
      bmdcCertificate: documentData,
      nidDocument: documentData,
      approvalStatus: "approved",
      isActive: true,
      assignedHubs: [hubA._id]
    });
    doctors.push(doctorA);

    const doctorB = await Doctor.create({
      name: "TEST Queue Doctor B",
      degree: "MBBS",
      bmdcNumber: `TEST-QB-${suffix}`,
      email: `test_queue_b_${suffix}@example.com`,
      whatsapp: "000000002",
      password: "TestPassword123",
      bmdcCertificate: documentData,
      nidDocument: documentData,
      approvalStatus: "approved",
      isActive: true,
      assignedHubs: [hubB._id]
    });
    doctors.push(doctorB);

    const patientA = await Patient.create({
      patientId: `TEST-QUEUE-A-${suffix}`,
      name: "TEST Patient A",
      age: 30,
      mobile: "111111111",
      hub: hubA._id,
      createdBy: hubA._id
    });
    patients.push(patientA);

    const patientB = await Patient.create({
      patientId: `TEST-QUEUE-B-${suffix}`,
      name: "TEST Patient B",
      age: 35,
      mobile: "222222222",
      hub: hubB._id,
      createdBy: hubB._id
    });
    patients.push(patientB);

    const now = new Date();
    const serialDate = [
      now.getFullYear(),
      String(now.getMonth() + 1).padStart(2, "0"),
      String(now.getDate()).padStart(2, "0")
    ].join("-");

    const queueA = await Queue.create({
      patient: patientA._id,
      doctor: doctorA._id,
      hub: hubA._id,
      serialNumber: 900001,
      serialDate,
      visitType: "new",
      status: "waiting",
      visitDate: now
    });
    queues.push(queueA);

    const queueB = await Queue.create({
      patient: patientB._id,
      doctor: doctorB._id,
      hub: hubB._id,
      serialNumber: 900002,
      serialDate,
      visitType: "new",
      status: "waiting",
      visitDate: now
    });
    queues.push(queueB);

    const visitA = await Visit.create({
      patient: patientA._id,
      doctor: doctorA._id,
      hub: hubA._id,
      queue: queueA._id,
      visitType: "new",
      hubComplaint: "Patient has fever and stomach pain",
      chiefComplaint: "",
      patientSnapshot: { name: patientA.name, age: patientA.age },
      status: "waiting",
      visitDate: now,
      createdBy: hubA._id
    });
    visits.push(visitA);

    queueA.visit = visitA._id;
    await queueA.save();

    console.log("TEST DATA CREATED: PASS");

    const hubAResult = await callList({
      id: String(hubA._id),
      _id: hubA._id,
      role: "hub"
    });

    const hubARows = getRows(hubAResult.body);
    if (
      hubAResult.statusCode !== 200 ||
      !hubARows ||
      hubARows.length !== 1 ||
      String(hubARows[0].hub?._id || hubARows[0].hub) !== String(hubA._id)
    ) {
      throw new Error("Hub A own queue access failed");
    }
    console.log("HUB A OWN QUEUE: PASS");

    const hubBResult = await callList({
      id: String(hubB._id),
      _id: hubB._id,
      role: "hub"
    });

    const hubBRows = getRows(hubBResult.body);
    if (
      hubBResult.statusCode !== 200 ||
      !hubBRows ||
      hubBRows.length !== 1 ||
      String(hubBRows[0].hub?._id || hubBRows[0].hub) !== String(hubB._id)
    ) {
      throw new Error("Hub B own queue access failed");
    }
    console.log("HUB B OWN QUEUE: PASS");

    const doctorResult = await callList({
      id: String(doctorA._id),
      _id: doctorA._id,
      role: "doctor",
      assignedHubs: [hubA._id]
    });

    const doctorRows = getRows(doctorResult.body);
    if (
      doctorResult.statusCode !== 200 ||
      !doctorRows ||
      doctorRows.length !== 1 ||
      String(doctorRows[0].hub?._id || doctorRows[0].hub) !== String(hubA._id) ||
      doctorRows[0].visit?.hubComplaint !== "Patient has fever and stomach pain" ||
      doctorRows[0].patient?.chiefComplaint !== undefined
    ) {
      throw new Error("Doctor assigned Hub queue access failed");
    }

    for (const row of doctorRows) {
      if (row.patient && Object.prototype.hasOwnProperty.call(row.patient, "mobile")) {
        throw new Error("Patient mobile exposed to Doctor");
      }
    }
    console.log("DOCTOR ASSIGNED HUB ACCESS: PASS");
    console.log("DOCTOR MOBILE PRIVACY: PASS");

    const deniedResult = await callList(
      {
        id: String(doctorA._id),
        _id: doctorA._id,
        role: "doctor",
        assignedHubs: [hubA._id]
      },
      { hubId: String(hubB._id) }
    );

    if (deniedResult.statusCode !== 403) {
      throw new Error(
        `Doctor access to unassigned Hub was not blocked. Status: ${deniedResult.statusCode}`
      );
    }
    console.log("UNASSIGNED HUB ACCESS BLOCK: PASS");

    const adminResult = await callList({
      id: "test-admin",
      role: "admin"
    });

    const adminRows = getRows(adminResult.body);
    console.log("ADMIN DEBUG:", adminResult.statusCode, adminResult.body?.count, adminRows?.length);
    if (
      adminResult.statusCode !== 200 ||
      !adminRows ||
      !queues.every(testQueue => adminRows.some(row => String(row._id) === String(testQueue._id)))
    ) {
      throw new Error("Admin queue list failed");
    }

    for (const row of adminRows) {
      if (row.patient && Object.prototype.hasOwnProperty.call(row.patient, "mobile")) {
        throw new Error("Patient mobile exposed to Admin");
      }
    }
    console.log("ADMIN ALL QUEUES ACCESS: PASS");
    console.log("ADMIN MOBILE PRIVACY: PASS");

    console.log("FINAL RESULT: ALL TESTS PASSED");
  } catch (error) {
    console.error("TEST FAILED:", error.message);
    process.exitCode = 1;
  } finally {
    try {
      if (visits.length) {
        await Visit.deleteMany({ _id: { $in: visits.map(v => v._id) } });
      }
      if (queues.length) {
        await Queue.deleteMany({ _id: { $in: queues.map(q => q._id) } });
      }
      if (patients.length) {
        await Patient.deleteMany({ _id: { $in: patients.map(p => p._id) } });
      }
      if (doctors.length) {
        await Doctor.deleteMany({ _id: { $in: doctors.map(d => d._id) } });
      }
      if (hubs.length) {
        await Hub.deleteMany({ _id: { $in: hubs.map(h => h._id) } });
      }
      console.log("TEMP TEST DATA CLEANUP: DONE");
    } catch (cleanupError) {
      console.error("CLEANUP ERROR:", cleanupError.message);
      process.exitCode = 1;
    }

    await mongoose.disconnect();
  }
}

main();
