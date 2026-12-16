require("dotenv").config();

const mongoose = require("mongoose");
const Doctor = require("../models/Doctor");
const Hub = require("../models/Hub");
const Schedule = require("../models/Schedule");
const {
  createSchedule,
  getDoctorSchedules,
  getHubSchedules
} = require("../controllers/scheduleController");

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

async function call(controller, user, body = {}, params = {}) {
  const req = { user, body, params };
  const res = mockResponse();
  await controller(req, res);
  return res;
}

async function main() {
  const suffix = Date.now().toString();
  const doctors = [];
  const hubs = [];
  const schedules = [];

  try {
    await mongoose.connect(process.env.MONGODB_URI);
    console.log("MONGODB CONNECTION: PASS");

    for (let i = 1; i <= 2; i++) {
      doctors.push(await Doctor.create({
        name: `TEST Schedule Doctor ${i}`,
        degree: "MBBS",
        bmdcNumber: `TEST-SCHEDULE-${i}-${suffix}`,
        email: `test_schedule_${i}_${suffix}@example.com`,
        whatsapp: "000000001",
        password: "TestPassword123",
        bmdcCertificate: {
          original: {
            public_id: `test-schedule-bmdc-${i}-${suffix}`,
            resource_type: "raw",
            type: "test"
          }
        },
        nidDocument: {
          original: {
            public_id: `test-schedule-nid-${i}-${suffix}`,
            resource_type: "raw",
            type: "test"
          }
        },
        isEmailVerified: true,
        approvalStatus: "approved",
        isActive: true
      }));
    }

    for (let i = 1; i <= 2; i++) {
      hubs.push(await Hub.create({
        name: `TEST Schedule Hub ${i}`,
        address: "Test Address",
        contactNumber: "000000002",
        username: `test_schedule_hub_${i}_${suffix}`,
        password: "TestPassword123"
      }));
    }

    console.log("TEST DATA CREATED: PASS");

    const admin = {
      id: new mongoose.Types.ObjectId(),
      role: "admin"
    };

    const date = "2027-01-15";

    const first = await call(createSchedule, admin, {
      doctor: String(doctors[0]._id),
      hub: String(hubs[0]._id),
      date,
      startTime: "10:00",
      endTime: "12:00",
      maxPatients: 20
    });

    if (first.statusCode !== 201) {
      throw new Error("Initial schedule creation failed: " + JSON.stringify(first.body));
    }

    schedules.push(first.body.schedule._id);
    console.log("SCHEDULE CREATION: PASS");

    const overlap = await call(createSchedule, admin, {
      doctor: String(doctors[0]._id),
      hub: String(hubs[1]._id),
      date,
      startTime: "11:00",
      endTime: "13:00"
    });

    if (overlap.statusCode !== 409) {
      throw new Error("Overlapping schedule was not blocked");
    }
    console.log("DOCTOR OVERLAP BLOCK: PASS");

    const adjacent = await call(createSchedule, admin, {
      doctor: String(doctors[0]._id),
      hub: String(hubs[1]._id),
      date,
      startTime: "12:00",
      endTime: "13:00"
    });

    if (adjacent.statusCode !== 201) {
      throw new Error("Adjacent schedule should be allowed: " + JSON.stringify(adjacent.body));
    }

    schedules.push(adjacent.body.schedule._id);
    console.log("ADJACENT SCHEDULE ALLOWED: PASS");

    const otherDoctor = await call(createSchedule, admin, {
      doctor: String(doctors[1]._id),
      hub: String(hubs[1]._id),
      date,
      startTime: "10:00",
      endTime: "12:00"
    });

    if (otherDoctor.statusCode !== 201) {
      throw new Error("Different doctor's schedule failed");
    }

    schedules.push(otherDoctor.body.schedule._id);
    console.log("DIFFERENT DOCTOR SAME TIME: PASS");

    const invalidLimit = await call(createSchedule, admin, {
      doctor: String(doctors[1]._id),
      hub: String(hubs[0]._id),
      date: "2027-01-16",
      startTime: "10:00",
      endTime: "11:00",
      maxPatients: 2.5
    });

    if (invalidLimit.statusCode !== 400) {
      throw new Error("Decimal maxPatients was not rejected");
    }
    console.log("INVALID PATIENT LIMIT BLOCK: PASS");

    const doctorList = await call(
      getDoctorSchedules,
      { id: doctors[0]._id, role: "doctor" },
      {},
      { doctorId: String(doctors[0]._id) }
    );

    if (
      doctorList.statusCode !== 200 ||
      doctorList.body.count !== 2
    ) {
      throw new Error("Doctor schedule list failed");
    }
    console.log("DOCTOR SCHEDULE LIST: PASS");

    const hubList = await call(
      getHubSchedules,
      { id: hubs[0]._id, role: "hub" },
      {},
      { hubId: String(hubs[0]._id) }
    );

    if (hubList.statusCode !== 200 || hubList.body.count !== 1) {
      throw new Error("Hub schedule list failed");
    }
    console.log("HUB SCHEDULE LIST: PASS");

    const assignedDoctor = await Doctor.findById(doctors[0]._id);

    if (!assignedDoctor.assignedHubs.some(
      id => String(id) === String(hubs[0]._id)
    )) {
      throw new Error("Doctor Hub assignment was not saved");
    }
    console.log("DOCTOR HUB ASSIGNMENT: PASS");

    console.log("FINAL RESULT: ALL TESTS PASSED");
  } catch (error) {
    console.error("TEST FAILED:", error.message);
    process.exitCode = 1;
  } finally {
    try {
      if (schedules.length) {
        await Schedule.deleteMany({ _id: { $in: schedules } });
      }
      for (const doctor of doctors) {
        await Doctor.deleteOne({ _id: doctor._id });
      }
      for (const hub of hubs) {
        await Hub.deleteOne({ _id: hub._id });
      }
      console.log("TEMP TEST DATA CLEANUP: DONE");
    } catch (error) {
      console.error("CLEANUP ERROR:", error.message);
      process.exitCode = 1;
    }

    await mongoose.disconnect();
  }
}

main();
