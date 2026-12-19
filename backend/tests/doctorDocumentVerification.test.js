require("dotenv").config();

const mongoose = require("mongoose");
const Doctor = require("../models/Doctor");
const AdminController = require("../controllers/adminController");

const run = async () => {
  let ids = [];

  try {
    if (!process.env.MONGODB_URI) {
      throw new Error("MONGODB_URI is missing");
    }

    await mongoose.connect(process.env.MONGODB_URI);
    console.log("MONGODB CONNECTION: PASS");

    const suffix = `${Date.now()}${Math.floor(Math.random() * 1000)}`;

    const doctor = await Doctor.create({
      name: "Temporary Document Review Doctor",
      degree: "MBBS",
      bmdcNumber: `DOC${suffix}`,
      email: `doc${suffix}@example.com`,
      whatsapp: `+230${String(suffix).slice(-8)}`,
      password: "TemporaryPassword123!",
      bmdcCertificate: {
        original: {
          provider: "cloudinary",
          key: `test/bmdc-${suffix}`,
          public_id: `test/bmdc-${suffix}`,
          resource_type: "raw",
          type: "private",
          format: "pdf",
          mimeType: "application/pdf"
        }
      },
      nidDocument: {
        original: {
          provider: "cloudinary",
          key: `test/nid-${suffix}`,
          public_id: `test/nid-${suffix}`,
          resource_type: "image",
          type: "private",
          format: "jpg",
          mimeType: "image/jpeg"
        }
      },
      isEmailVerified: true,
      approvalStatus: "pending",
      isActive: false
    });

    ids.push(doctor._id);
    console.log("TEMP DOCTOR CREATION: PASS");

    const response = {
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

    await AdminController.getPendingDoctors({}, response);

    if (response.statusCode !== 200 || !response.body?.success) {
      throw new Error("Pending doctor list failed");
    }

    const found = response.body.doctors.find(
      item => String(item._id) === String(doctor._id)
    );

    if (!found) {
      throw new Error("Temporary doctor not found in pending list");
    }

    console.log("PENDING DOCTOR RETRIEVAL: PASS");

    const raw = found.toObject ? found.toObject() : found;

    if (raw.password || raw.__v !== undefined) {
      throw new Error("Sensitive field exposed");
    }

    console.log("PASSWORD AND __v PROTECTION: PASS");

    if (raw.nidDocument !== undefined || raw.bmdcCertificate !== undefined) {
      throw new Error("Raw document storage metadata exposed");
    }

    console.log("RAW NID STORAGE METADATA PROTECTION: PASS");
    console.log("RAW BMDC STORAGE METADATA PROTECTION: PASS");

    if (
      raw.nidVerification?.status !== "pending" ||
      raw.bmdcVerification?.status !== "pending"
    ) {
      throw new Error("Document verification summary is incorrect");
    }

    console.log("NID VERIFICATION SUMMARY: PASS");
    console.log("BMDC VERIFICATION SUMMARY: PASS");

    if (
      raw.nidVerification.note !== "" ||
      raw.bmdcVerification.note !== "" ||
      raw.nidVerification.reviewedAt !== null ||
      raw.bmdcVerification.reviewedAt !== null
    ) {
      throw new Error("Default verification details are incorrect");
    }

    console.log("DEFAULT VERIFICATION DETAILS: PASS");
    console.log("FINAL RESULT: PENDING DOCTOR PRIVACY CHECKS PASSED");

  } catch (error) {
    console.error("TEST FAILED:", error.message);
    process.exitCode = 1;
  } finally {
    if (ids.length) {
      await Doctor.deleteMany({ _id: { $in: ids } });
      console.log("TEMP DOCTOR DATA CLEANUP: DONE");
    }

    await mongoose.disconnect();
  }
};

run();
