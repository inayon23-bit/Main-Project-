require("dotenv").config();

const mongoose = require("mongoose");
const Doctor = require("../models/Doctor");
const Admin = require("../models/Admin");
const AdminController = require("../controllers/adminController");

const run = async () => {
  let ids = [];
  let adminIds = [];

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

    const adminId = new mongoose.Types.ObjectId();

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

    const nidResponse = makeResponse();

    await AdminController.verifyDoctorDocument({
      params: {
        doctorId: String(doctor._id),
        documentType: "nidDocument"
      },
      body: {
        status: "verified",
        note: "  NID checked successfully  "
      },
      user: { id: String(adminId) }
    }, nidResponse);

    if (
      nidResponse.statusCode !== 200 ||
      nidResponse.body?.document?.status !== "verified" ||
      nidResponse.body?.document?.note !== "NID checked successfully" ||
      !nidResponse.body?.document?.reviewedAt
    ) {
      throw new Error("NID verification failed");
    }

    console.log("NID VERIFICATION: PASS");

    const bmdcResponse = makeResponse();

    await AdminController.verifyDoctorDocument({
      params: {
        doctorId: String(doctor._id),
        documentType: "bmdcCertificate"
      },
      body: {
        status: "rejected",
        note: "Certificate requires correction"
      },
      user: { id: String(adminId) }
    }, bmdcResponse);

    if (
      bmdcResponse.statusCode !== 200 ||
      bmdcResponse.body?.document?.status !== "rejected"
    ) {
      throw new Error("BMDC rejection failed");
    }

    console.log("BMDC REJECTION: PASS");

    const savedDoctor = await Doctor.findById(doctor._id);

    if (
      savedDoctor.nidDocument.verification.status !== "verified" ||
      savedDoctor.nidDocument.verification.note !== "NID checked successfully" ||
      String(savedDoctor.nidDocument.verification.reviewedBy) !== String(adminId) ||
      savedDoctor.bmdcCertificate.verification.status !== "rejected"
    ) {
      throw new Error("Verification data was not saved correctly");
    }

    console.log("DATABASE VERIFICATION SAVE: PASS");
    console.log("ADMIN REVIEWER ID: PASS");

    const invalidCases = [
      {
        params: { doctorId: String(doctor._id), documentType: "nidDocument" },
        body: { status: "pending" },
        user: { id: String(adminId) },
        expected: 400
      },
      {
        params: { doctorId: String(doctor._id), documentType: "invalidDocument" },
        body: { status: "verified" },
        user: { id: String(adminId) },
        expected: 400
      },
      {
        params: { doctorId: "invalid-id", documentType: "nidDocument" },
        body: { status: "verified" },
        user: { id: String(adminId) },
        expected: 400
      },
      {
        params: { doctorId: String(doctor._id), documentType: "nidDocument" },
        body: { status: "verified", note: "x".repeat(501) },
        user: { id: String(adminId) },
        expected: 400
      },
      {
        params: { doctorId: String(doctor._id), documentType: "nidDocument" },
        body: { status: "verified", note: 123 },
        user: { id: String(adminId) },
        expected: 400
      },
      {
        params: { doctorId: String(doctor._id), documentType: "nidDocument" },
        body: { status: "verified" },
        user: {},
        expected: 401
      }
    ];

    for (const testCase of invalidCases) {
      const testResponse = makeResponse();
      await AdminController.verifyDoctorDocument(testCase, testResponse);

      if (testResponse.statusCode !== testCase.expected) {
        throw new Error(
          "Verification validation failed: expected " + testCase.expected +
          ", received " + testResponse.statusCode
        );
      }
    }

    console.log("VERIFICATION INPUT VALIDATION: PASS");
    console.log("MISSING ADMIN ID BLOCK: PASS");

    const jwt = require("jsonwebtoken");
    const protect = require("../middleware/authMiddleware");
    const allowRoles = require("../middleware/roleMiddleware");

    const admin = await Admin.create({
      email: `security-${suffix}@example.com`,
      isActive: true
    });
    adminIds.push(admin._id);

    const securityRequest = (token) => ({
      headers: token ? { authorization: "Bearer " + token } : {}
    });

    const runMiddleware = async (middleware, req) => {
      const res = makeResponse();
      let nextCalled = false;

      await middleware(req, res, () => {
        nextCalled = true;
      });

      return { res, nextCalled };
    };

    const adminToken = jwt.sign(
      { id: String(admin._id), role: "admin" },
      process.env.JWT_SECRET,
      { expiresIn: "5m" }
    );

    const validAdmin = await runMiddleware(
      protect,
      securityRequest(adminToken)
    );

    if (!validAdmin.nextCalled || validAdmin.res.statusCode !== 200) {
      throw new Error("Active Admin authentication failed");
    }

    console.log("ACTIVE ADMIN AUTHENTICATION: PASS");

    const noToken = await runMiddleware(
      protect,
      securityRequest(null)
    );

    if (noToken.res.statusCode !== 401 || noToken.nextCalled) {
      throw new Error("Unauthenticated request was not blocked");
    }

    console.log("MISSING TOKEN BLOCK: PASS");

    const invalidToken = await runMiddleware(
      protect,
      securityRequest("invalid.token.value")
    );

    if (invalidToken.res.statusCode !== 401 || invalidToken.nextCalled) {
      throw new Error("Invalid token was not blocked");
    }

    console.log("INVALID TOKEN BLOCK: PASS");

    const doctorRoleRequest = {
      user: { id: String(doctor._id), role: "doctor" }
    };

    const doctorRoleResult = await runMiddleware(
      allowRoles("admin"),
      doctorRoleRequest
    );

    if (
      doctorRoleResult.res.statusCode !== 403 ||
      doctorRoleResult.nextCalled
    ) {
      throw new Error("Doctor role was not blocked");
    }

    console.log("DOCTOR ROLE ACCESS BLOCK: PASS");

    const hubRoleResult = await runMiddleware(
      allowRoles("admin"),
      { user: { id: String(admin._id), role: "hub" } }
    );

    if (
      hubRoleResult.res.statusCode !== 403 ||
      hubRoleResult.nextCalled
    ) {
      throw new Error("Hub role was not blocked");
    }

    console.log("HUB ROLE ACCESS BLOCK: PASS");

    await Admin.updateOne(
      { _id: admin._id },
      { $set: { isActive: false } }
    );

    const inactiveTokenResult = await runMiddleware(
      protect,
      securityRequest(adminToken)
    );

    if (
      inactiveTokenResult.res.statusCode !== 403 ||
      inactiveTokenResult.nextCalled
    ) {
      throw new Error("Inactive Admin was not blocked");
    }

    console.log("INACTIVE ADMIN ACCESS BLOCK: PASS");

    const cloudinary = require("../config/cloudinary");
    const originalPrivateDownloadUrl = cloudinary.utils.private_download_url;

    try {
      cloudinary.utils.private_download_url = (key, format, options) => {
        if (!key || !format || !options || !options.expires_at) {
          throw new Error("Invalid temporary preview URL arguments");
        }
        return "https://preview.test/" + encodeURIComponent(key) +
          "?format=" + encodeURIComponent(format);
      };

      for (const documentType of ["nidDocument", "bmdcCertificate"]) {
        const previewResponse = makeResponse();
        await AdminController.previewDoctorDocument({
          params: { doctorId: String(doctor._id), documentType }
        }, previewResponse);

        if (
          previewResponse.statusCode !== 200 ||
          previewResponse.body?.success !== true ||
          previewResponse.body?.documentType !== documentType ||
          !previewResponse.body?.previewUrl?.startsWith("https://preview.test/") ||
          !previewResponse.body?.expiresAt
        ) {
          throw new Error(documentType + " preview response failed");
        }

        console.log(documentType === "nidDocument"
          ? "CLOUDINARY NID PREVIEW: PASS"
          : "CLOUDINARY BMDC PREVIEW: PASS");
      }

      const invalidPreviewCases = [
        { doctorId: "invalid-id", documentType: "nidDocument", expected: 400 },
        { doctorId: String(doctor._id), documentType: "invalidDocument", expected: 400 },
        { doctorId: String(new mongoose.Types.ObjectId()), documentType: "nidDocument", expected: 404 }
      ];

      for (const testCase of invalidPreviewCases) {
        const previewResponse = makeResponse();
        await AdminController.previewDoctorDocument({
          params: {
            doctorId: testCase.doctorId,
            documentType: testCase.documentType
          }
        }, previewResponse);

        if (previewResponse.statusCode !== testCase.expected) {
          throw new Error("Preview validation failed: expected " +
            testCase.expected + ", received " + previewResponse.statusCode);
        }
      }

      console.log("DOCUMENT PREVIEW INPUT VALIDATION: PASS");
    } finally {
      cloudinary.utils.private_download_url = originalPrivateDownloadUrl;
    }

    console.log("FINAL RESULT: DOCUMENT SECURITY CHECKS PASSED");



  } catch (error) {
    console.error("TEST FAILED:", error.message);
    process.exitCode = 1;
  } finally {
    if (ids.length) {
      await Doctor.deleteMany({ _id: { $in: ids } });
      console.log("TEMP DOCTOR DATA CLEANUP: DONE");
    }

    if (adminIds.length) {
      await Admin.deleteMany({ _id: { $in: adminIds } });
      console.log("TEMP ADMIN DATA CLEANUP: DONE");
    }

    await mongoose.disconnect();
  }
};

run();
