require("dotenv").config();

const mongoose = require("mongoose");
const bcrypt = require("bcryptjs");
const Doctor = require("../models/Doctor");
const Hub = require("../models/Hub");

const {
  getDoctorProfile,
  updateDoctorProfile,
  changeDoctorPassword
} = require("../controllers/doctorController");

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

async function call(controller, user, body = {}) {
  const req = { user, body };
  const res = mockResponse();
  await controller(req, res);
  return res;
}

async function main() {
  const suffix = Date.now().toString();
  let hub;
  let doctor;

  try {
    await mongoose.connect(process.env.MONGODB_URI);
    console.log("MONGODB CONNECTION: PASS");

    hub = await Hub.create({
      name: "TEST Doctor Profile Hub",
      address: "Test Address",
      contactNumber: "000000001",
      username: `test_doctor_profile_${suffix}`,
      password: "TestPassword123"
    });

    const documentData = {
      original: {
        public_id: `test-doctor-${suffix}`,
        resource_type: "raw",
        type: "test"
      }
    };

    doctor = await Doctor.create({
      name: "TEST Doctor Profile",
      degree: "MBBS",
      bmdcNumber: `TEST-DP-${suffix}`,
      email: `test_doctor_profile_${suffix}@example.com`,
      whatsapp: "000000001",
      password: await bcrypt.hash("OldPassword123", 12),
      bmdcCertificate: documentData,
      nidDocument: documentData,
      approvalStatus: "approved",
      isActive: true,
      assignedHubs: [hub._id]
    });

    const user = {
      id: String(doctor._id),
      _id: doctor._id,
      role: "doctor"
    };

    console.log("TEST DATA CREATED: PASS");

    const profile = await call(getDoctorProfile, user);

    if (
      profile.statusCode !== 200 ||
      !profile.body?.doctor ||
      Object.prototype.hasOwnProperty.call(profile.body.doctor, "password")
    ) {
      throw new Error("Doctor profile or password privacy failed");
    }
    console.log("DOCTOR PROFILE ACCESS: PASS");
    console.log("DOCTOR PASSWORD PRIVACY: PASS");

    if (
      !profile.body.doctor.assignedHubs ||
      String(profile.body.doctor.assignedHubs[0]._id) !== String(hub._id)
    ) {
      throw new Error("Assigned Hub population failed");
    }
    console.log("ASSIGNED HUB PROFILE: PASS");

    const nameplateData = {
      displayName: "Dr. TEST Nameplate",
      qualifications: "MBBS, MRCP",
      specialist: "Dermatologist",
      institution: "TEST Healthcare, Dhaka"
    };

    const nameplateUpdate = await call(updateDoctorProfile, user, {
      prescriptionNameplate: nameplateData
    });

    if (
      nameplateUpdate.statusCode !== 200 ||
      nameplateUpdate.body.doctor.prescriptionNameplate?.displayName !== nameplateData.displayName ||
      nameplateUpdate.body.doctor.prescriptionNameplate?.qualifications !== nameplateData.qualifications ||
      nameplateUpdate.body.doctor.prescriptionNameplate?.specialist !== nameplateData.specialist ||
      nameplateUpdate.body.doctor.prescriptionNameplate?.institution !== nameplateData.institution
    ) {
      throw new Error("Doctor prescription nameplate update failed");
    }
    console.log("PRESCRIPTION NAMEPLATE UPDATE: PASS");

    const savedNameplateProfile = await call(getDoctorProfile, user);

    if (
      savedNameplateProfile.statusCode !== 200 ||
      savedNameplateProfile.body.doctor.prescriptionNameplate?.displayName !== nameplateData.displayName ||
      savedNameplateProfile.body.doctor.prescriptionNameplate?.institution !== nameplateData.institution
    ) {
      throw new Error("Saved prescription nameplate profile retrieval failed");
    }
    console.log("PRESCRIPTION NAMEPLATE PROFILE RETRIEVAL: PASS");

    const invalidNameplate = await call(updateDoctorProfile, user, {
      prescriptionNameplate: {
        displayName: 123
      }
    });

    if (invalidNameplate.statusCode !== 400) {
      throw new Error("Invalid nameplate field type was not rejected");
    }
    console.log("INVALID NAMEPLATE DATA BLOCK: PASS");

    const updated = await call(updateDoctorProfile, user, {
      name: "TEST Doctor Updated",
      whatsapp: "000000009",
      email: "unauthorized@example.com",
      bmdcNumber: "UNAUTHORIZED"
    });

    if (
      updated.statusCode !== 200 ||
      updated.body.doctor.name !== "TEST Doctor Updated" ||
      updated.body.doctor.whatsapp !== "000000009" ||
      updated.body.doctor.email !== doctor.email ||
      updated.body.doctor.bmdcNumber !== doctor.bmdcNumber
    ) {
      throw new Error("Allowed/blocked profile field update failed");
    }
    console.log("PROFILE ALLOWED FIELDS: PASS");
    console.log("PROFILE RESTRICTED FIELDS: PASS");

    const noUpdate = await call(updateDoctorProfile, user, {
      email: "another@example.com"
    });

    if (noUpdate.statusCode !== 400) {
      throw new Error("Empty valid profile update was not rejected");
    }
    console.log("INVALID PROFILE UPDATE BLOCK: PASS");

    const shortPassword = await call(changeDoctorPassword, user, {
      currentPassword: "OldPassword123",
      newPassword: "short"
    });

    if (shortPassword.statusCode !== 400) {
      throw new Error("Short password was not rejected");
    }
    console.log("SHORT PASSWORD BLOCK: PASS");

    const wrongCurrent = await call(changeDoctorPassword, user, {
      currentPassword: "WrongPassword123",
      newPassword: "NewPassword123"
    });

    if (wrongCurrent.statusCode !== 400) {
      throw new Error("Wrong current password was not rejected");
    }
    console.log("WRONG CURRENT PASSWORD BLOCK: PASS");

    const samePassword = await call(changeDoctorPassword, user, {
      currentPassword: "OldPassword123",
      newPassword: "OldPassword123"
    });

    if (samePassword.statusCode !== 400) {
      throw new Error("Same password was not rejected");
    }
    console.log("SAME PASSWORD BLOCK: PASS");

    const changed = await call(changeDoctorPassword, user, {
      currentPassword: "OldPassword123",
      newPassword: "NewPassword123"
    });

    if (changed.statusCode !== 200) {
      throw new Error("Valid password change failed: HTTP " + changed.statusCode + " - " + JSON.stringify(changed.body));
    }

    const savedDoctor = await Doctor.findById(doctor._id).select("+password");
    const newPasswordWorks = await bcrypt.compare(
      "NewPassword123",
      savedDoctor.password
    );

    if (!newPasswordWorks) {
      throw new Error("New password was not saved correctly");
    }
    console.log("PASSWORD CHANGE: PASS");
    console.log("NEW PASSWORD DATABASE VERIFICATION: PASS");

    console.log("FINAL RESULT: ALL TESTS PASSED");
  } catch (error) {
    console.error("TEST FAILED:", error.message);
    process.exitCode = 1;
  } finally {
    try {
      if (doctor) await Doctor.deleteOne({ _id: doctor._id });
      if (hub) await Hub.deleteOne({ _id: hub._id });
      console.log("TEMP TEST DATA CLEANUP: DONE");
    } catch (cleanupError) {
      console.error("CLEANUP ERROR:", cleanupError.message);
      process.exitCode = 1;
    }

    await mongoose.disconnect();
  }
}

main();
