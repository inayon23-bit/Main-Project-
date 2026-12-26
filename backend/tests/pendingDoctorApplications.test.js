require("dotenv").config();

const mongoose = require("mongoose");
const Doctor = require("../models/Doctor");
const { getPendingDoctors } = require("../controllers/adminController");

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
  const suffix = Date.now();
  const doctors = [];

  try {
    if (!process.env.MONGODB_URI) {
      throw new Error("MONGODB_URI missing");
    }

    await mongoose.connect(process.env.MONGODB_URI);
    console.log("MONGODB CONNECTION: PASS");

    for (const [index, status] of ["pending", "approved", "rejected"].entries()) {
      const doctor = await Doctor.create({
        name: `TEST Pending Doctor ${index}`,
        degree: "MBBS",
        bmdcNumber: `TEST-PENDING-${suffix}-${index}`,
        email: `test_pending_${suffix}_${index}@example.com`,
        whatsapp: "000000001",
        password: "TestPassword123",
        bmdcCertificate: {
          original: {
            public_id: `test-bmdc-${suffix}-${index}`,
            resource_type: "raw",
            type: "test"
          }
        },
        nidDocument: {
          original: {
            public_id: `test-nid-${suffix}-${index}`,
            resource_type: "raw",
            type: "test"
          }
        },
        isEmailVerified: true,
        approvalStatus: status,
        isActive: status === "approved"
      });

      doctors.push(doctor);
    }

    console.log("TEMP DOCTOR DATA CREATION: PASS");

    const res = mockResponse();
    await getPendingDoctors({}, res);

    if (
      res.statusCode !== 200 ||
      res.body.success !== true ||
      !Array.isArray(res.body.doctors)
    ) {
      throw new Error("Pending applications API response invalid");
    }
    console.log("PENDING APPLICATIONS API: PASS");

    const testDoctor = doctors[0];
    const listed = res.body.doctors.find(
      item => String(item._id) === String(testDoctor._id)
    );

    if (!listed) {
      throw new Error("Pending doctor missing from result");
    }
    console.log("PENDING DOCTOR INCLUDED: PASS");

    const approvedListed = res.body.doctors.some(
      item => String(item._id) === String(doctors[1]._id)
    );

    const rejectedListed = res.body.doctors.some(
      item => String(item._id) === String(doctors[2]._id)
    );

    if (approvedListed || rejectedListed) {
      throw new Error("Non-pending doctor exposed in pending list");
    }
    console.log("APPROVED AND REJECTED FILTERING: PASS");

    if (res.body.doctors.some(item => item.approvalStatus !== "pending")) {
      throw new Error("Non-pending status found");
    }
    console.log("PENDING STATUS FILTER: PASS");

    if (
      res.body.count !== res.body.doctors.length ||
      res.body.count < 1
    ) {
      throw new Error("Pending count incorrect");
    }
    console.log("PENDING COUNT ACCURACY: PASS");

    if (
      Object.prototype.hasOwnProperty.call(listed, "password") ||
      Object.prototype.hasOwnProperty.call(listed, "__v")
    ) {
      throw new Error("Sensitive fields exposed");
    }
    console.log("PASSWORD AND __v PROTECTION: PASS");

    if (
      !listed.name ||
      !listed.degree ||
      !listed.bmdcNumber ||
      !listed.email ||
      !listed.nidVerification ||
      !listed.bmdcVerification
    ) {
      throw new Error("Required application information missing");
    }

    if (
      Object.prototype.hasOwnProperty.call(listed, "nidDocument") ||
      Object.prototype.hasOwnProperty.call(listed, "bmdcCertificate")
    ) {
      throw new Error("Raw document storage details exposed");
    }
    console.log("DOCTOR APPLICATION DETAILS: PASS");
    console.log("RAW DOCUMENT STORAGE DETAILS PROTECTION: PASS");

    console.log("FINAL RESULT: ALL PENDING APPLICATION TESTS PASSED");

  } catch (error) {
    console.error("TEST FAILED:", error.message);
    process.exitCode = 1;
  } finally {
    try {
      if (doctors.length) {
        await Doctor.deleteMany({
          _id: { $in: doctors.map(item => item._id) }
        });
      }
      console.log("TEMP DOCTOR DATA CLEANUP: DONE");
    } catch (error) {
      console.error("CLEANUP ERROR:", error.message);
      process.exitCode = 1;
    }

    await mongoose.disconnect();
  }
}

main();
