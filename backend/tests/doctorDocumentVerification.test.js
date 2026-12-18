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

    if (!raw.nidDocument || !raw.bmdcCertificate) {
      throw new Error("Document metadata missing from pending application");
    }

    console.log("NID AND BMDC METADATA AVAILABLE: PASS");

    if (
      raw.nidDocument.original.key !== `test/nid-${suffix}` ||
      raw.bmdcCertificate.original.key !== `test/bmdc-${suffix}`
    ) {
      throw new Error("Document metadata mismatch");
    }

    console.log("DOCUMENT STORAGE REFERENCES: PASS");

    console.log(
      "NOTE: ADMIN DOCUMENT PREVIEW / VERIFICATION ROUTES REQUIRE SEPARATE IMPLEMENTATION"
    );

    console.log("FINAL RESULT: CURRENT DOCUMENT DATA CHECKS PASSED");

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
