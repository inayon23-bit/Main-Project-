require("dotenv").config();

const mongoose = require("mongoose");
const crypto = require("crypto");
const Module = require("module");
const bcrypt = require("bcryptjs");

let capturedOtp = null;
let uploadCount = 0;

const originalLoad = Module._load;

Module._load = function(request, parent, isMain) {
  if (parent && parent.filename.endsWith("/controllers/authController.js")) {
    if (request === "../services/cloudinaryService") {
      return {
        uploadDocumentCopies: async (file, folder) => {
          uploadCount++;
          return {
            original: {
              public_id: `mock-${folder}-${Date.now()}-${uploadCount}`,
              resource_type: "raw",
              type: "upload",
              format: "pdf",
              bytes: 1000
            }
          };
        },
        deletePrivateFile: async () => {}
      };
    }

    if (request === "../config/email") {
      return {
        sendOTPEmail: async (email, otp) => {
          capturedOtp = otp;
        },
        sendPasswordResetOTPEmail: async () => {}
      };
    }
  }

  return originalLoad.apply(this, arguments);
};

const Doctor = require("../models/Doctor");
const {
  registerDoctor,
  verifyDoctorOTP
} = require("../controllers/authController");

Module._load = originalLoad;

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

async function call(handler, body, files) {
  const req = { body, files };
  const res = mockResponse();
  await handler(req, res);
  return res;
}

function hashOTP(otp) {
  return crypto.createHash("sha256").update(otp).digest("hex");
}

async function main() {
  const suffix = Date.now().toString();
  let doctor;

  try {
    await mongoose.connect(process.env.MONGODB_URI);
    console.log("MONGODB CONNECTION: PASS");

    const missingFiles = await call(registerDoctor, {
      name: "Test Doctor",
      degree: "MBBS",
      bmdcNumber: `TEST-REG-${suffix}`,
      email: `test_reg_${suffix}@example.com`,
      whatsapp: "000000001",
      password: "TestPassword123"
    }, {});

    if (missingFiles.statusCode !== 400) {
      throw new Error("Missing documents were not rejected");
    }
    console.log("MISSING DOCUMENT BLOCK: PASS");

    const shortPassword = await call(registerDoctor, {
      name: "Test Doctor",
      degree: "MBBS",
      bmdcNumber: `TEST-SHORT-${suffix}`,
      email: `test_short_${suffix}@example.com`,
      whatsapp: "000000001",
      password: "123"
    }, {
      nidDocument: [{ originalname: "nid.pdf" }],
      bmdcCertificate: [{ originalname: "bmdc.pdf" }]
    });

    if (shortPassword.statusCode !== 400) {
      throw new Error("Short password was not rejected");
    }
    console.log("SHORT PASSWORD BLOCK: PASS");

    const email = `test_registration_${suffix}@example.com`;

    const registration = await call(registerDoctor, {
      name: "Test Registration Doctor",
      degree: "MBBS",
      bmdcNumber: `TEST-REG-${suffix}`,
      email,
      whatsapp: "000000001",
      password: "TestPassword123"
    }, {
      nidDocument: [{ originalname: "nid.pdf" }],
      bmdcCertificate: [{ originalname: "bmdc.pdf" }]
    });

    if (registration.statusCode !== 201 || !capturedOtp) {
      throw new Error(
        "Registration failed: " +
        registration.statusCode +
        " " +
        JSON.stringify(registration.body)
      );
    }
    console.log("DOCTOR REGISTRATION: PASS");
    console.log("MOCK DOCUMENT UPLOADS:", uploadCount);

    doctor = await Doctor.findOne({ email }).select("+password +otpHash");

    if (!doctor) throw new Error("Doctor was not saved");
    console.log("DOCTOR DATABASE SAVE: PASS");

    if (
      !(await bcrypt.compare("TestPassword123", doctor.password))
    ) {
      throw new Error("Password was not hashed correctly");
    }
    console.log("PASSWORD HASHING: PASS");

    if (
      doctor.isEmailVerified !== false ||
      doctor.approvalStatus !== "pending" ||
      doctor.isActive !== false
    ) {
      throw new Error("Initial doctor status is incorrect");
    }
    console.log("INITIAL ACCOUNT STATUS: PASS");

    const wrongOtp = await call(verifyDoctorOTP, {
      email,
      otp: "111111"
    });

    if (wrongOtp.statusCode !== 400) {
      throw new Error("Wrong OTP was not rejected");
    }

    doctor = await Doctor.findById(doctor._id).select("+otpHash");

    if (doctor.otpAttempts !== 1) {
      throw new Error("Wrong OTP attempt was not recorded");
    }
    console.log("WRONG OTP AND ATTEMPT COUNTER: PASS");

    doctor.otpExpiresAt = new Date(Date.now() - 60000);
    await doctor.save();

    const expiredOtp = await call(verifyDoctorOTP, {
      email,
      otp: capturedOtp
    });

    if (expiredOtp.statusCode !== 400) {
      throw new Error("Expired OTP was not rejected");
    }
    console.log("EXPIRED OTP BLOCK: PASS");

    doctor.otpHash = hashOTP(capturedOtp);
    doctor.otpExpiresAt = new Date(Date.now() + 300000);
    doctor.otpAttempts = 0;
    await doctor.save();

    const verified = await call(verifyDoctorOTP, {
      email,
      otp: capturedOtp
    });

    if (verified.statusCode !== 200) {
      throw new Error(
        "Valid OTP failed: " +
        verified.statusCode +
        " " +
        JSON.stringify(verified.body)
      );
    }
    console.log("VALID OTP VERIFICATION: PASS");

    doctor = await Doctor.findById(doctor._id).select("+otpHash");

    if (
      doctor.isEmailVerified !== true ||
      doctor.otpHash ||
      doctor.otpExpiresAt ||
      doctor.otpAttempts !== 0
    ) {
      throw new Error("OTP verification data was not cleared");
    }
    console.log("OTP DATA CLEARANCE: PASS");

    const repeated = await call(verifyDoctorOTP, {
      email,
      otp: capturedOtp
    });

    if (repeated.statusCode !== 400) {
      throw new Error("Repeated OTP verification was not blocked");
    }
    console.log("REPEATED OTP BLOCK: PASS");

    console.log("FINAL RESULT: ALL TESTS PASSED");

  } catch (error) {
    console.error("TEST FAILED:", error.message);
    process.exitCode = 1;
  } finally {
    try {
      if (doctor) {
        await Doctor.deleteOne({ _id: doctor._id });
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
