require("dotenv").config();

const mongoose = require("mongoose");
const Doctor = require("../models/Doctor");
const Hub = require("../models/Hub");
const {
  getPendingDoctors,
  reviewDoctorApplication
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

async function call(controller, user, body = {}, params = {}) {
  const req = { user, body, params };
  const res = mockResponse();
  await controller(req, res);
  return res;
}

async function main() {
  const suffix = Date.now().toString();
  let doctor;
  let hub;

  try {
    await mongoose.connect(process.env.MONGODB_URI);
    console.log("MONGODB CONNECTION: PASS");

    doctor = await Doctor.create({
      name: "TEST Doctor Approval",
      degree: "MBBS",
      bmdcNumber: `TEST-APPROVAL-${suffix}`,
      email: `test_approval_${suffix}@example.com`,
      whatsapp: "000000001",
      password: "TestPassword123",
      bmdcCertificate: {
        original: {
          public_id: `test-approval-bmdc-${suffix}`,
          resource_type: "raw",
          type: "test"
        }
      },
      nidDocument: {
        original: {
          public_id: `test-approval-nid-${suffix}`,
          resource_type: "raw",
          type: "test"
        }
      },
      isEmailVerified: true,
      approvalStatus: "pending",
      isActive: false
    });

    hub = await Hub.create({
      name: "TEST Approval Hub",
      address: "Test Address",
      contactNumber: "000000002",
      username: `test_approval_hub_${suffix}`,
      password: "TestPassword123"
    });

    console.log("TEST DATA CREATED: PASS");

    const admin = { id: new mongoose.Types.ObjectId(), role: "admin" };

    const pending = await call(getPendingDoctors, admin);

    if (
      pending.statusCode !== 200 ||
      !pending.body.doctors ||
      !pending.body.doctors.some(
        item => String(item._id) === String(doctor._id)
      )
    ) {
      throw new Error("Pending Doctor list failed");
    }
    console.log("PENDING DOCTOR LIST: PASS");

    const approved = await call(
      reviewDoctorApplication,
      admin,
      { status: "approved" },
      { doctorId: String(doctor._id) }
    );

    if (approved.statusCode !== 200) {
      throw new Error("Doctor approval failed: " + JSON.stringify(approved.body));
    }

    let saved = await Doctor.findById(doctor._id);

    if (saved.approvalStatus !== "approved" || saved.isActive !== true) {
      throw new Error("Approval status or active flag incorrect");
    }
    console.log("DOCTOR APPROVAL: PASS");

    const rejected = await call(
      reviewDoctorApplication,
      admin,
      { status: "rejected" },
      { doctorId: String(doctor._id) }
    );

    if (rejected.statusCode !== 200) {
      throw new Error("Doctor rejection failed: " + JSON.stringify(rejected.body));
    }

    saved = await Doctor.findById(doctor._id);

    if (saved.approvalStatus !== "rejected" || saved.isActive !== false) {
      throw new Error("Rejection status or active flag incorrect");
    }
    console.log("DOCTOR REJECTION: PASS");

    const invalid = await call(
      reviewDoctorApplication,
      admin,
      { status: "pending" },
      { doctorId: String(doctor._id) }
    );

    if (invalid.statusCode !== 400) {
      throw new Error("Invalid review status was not rejected");
    }
    console.log("INVALID REVIEW STATUS BLOCK: PASS");

    const missing = await call(
      reviewDoctorApplication,
      admin,
      { status: "approved" },
      { doctorId: new mongoose.Types.ObjectId().toString() }
    );

    if (missing.statusCode !== 404) {
      throw new Error("Missing Doctor was not handled correctly");
    }
    console.log("MISSING DOCTOR BLOCK: PASS");

    console.log("FINAL RESULT: ALL TESTS PASSED");
  } catch (error) {
    console.error("TEST FAILED:", error.message);
    process.exitCode = 1;
  } finally {
    try {
      if (doctor) await Doctor.deleteOne({ _id: doctor._id });
      if (hub) await Hub.deleteOne({ _id: hub._id });
      console.log("TEMP TEST DATA CLEANUP: DONE");
    } catch (error) {
      console.error("CLEANUP ERROR:", error.message);
      process.exitCode = 1;
    }

    await mongoose.disconnect();
  }
}

main();
