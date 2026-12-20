require("dotenv").config();

const express = require("express");
const mongoose = require("mongoose");
const jwt = require("jsonwebtoken");

const Admin = require("../models/Admin");
const Doctor = require("../models/Doctor");
const Hub = require("../models/Hub");
const Patient = require("../models/Patient");
const Queue = require("../models/Queue");
const Visit = require("../models/Visit");

const storage = require("../services/cloudinaryService");
const deleted = [];
const failing = new Set();

storage.deletePrivateFile = async (copy) => {
  const key = copy.key || copy.public_id;
  deleted.push(key);
  if (failing.has(key)) throw new Error("Simulated storage failure");
  return true;
};

const routes = require("../routes/uploadRoutes");

async function run() {
  const ids = {
    admins: [], doctors: [], hubs: [],
    patients: [], queues: [], visits: []
  };
  let server;

  const check = (ok, name) => {
    if (!ok) throw new Error(name);
    console.log(`${name}: PASS`);
  };

  try {
    if (!process.env.MONGODB_URI || !process.env.JWT_SECRET) {
      throw new Error("MONGODB_URI or JWT_SECRET missing");
    }

    await mongoose.connect(process.env.MONGODB_URI);
    console.log("MONGODB CONNECTION: PASS");

    const s = `${Date.now()}${Math.floor(Math.random() * 1000)}`;

    const hubA = await Hub.create({
      name: "Delete Test Hub A",
      address: "Temporary Address A",
      contactNumber: `+230${String(s).slice(-8)}`,
      username: `delA${s}`,
      password: "TemporaryHubPassword123!",
      isActive: true
    });
    ids.hubs.push(hubA._id);

    const hubB = await Hub.create({
      name: "Delete Test Hub B",
      address: "Temporary Address B",
      contactNumber: `+230${String(Number(s) + 1).slice(-8)}`,
      username: `delB${s}`,
      password: "TemporaryHubPassword123!",
      isActive: true
    });
    ids.hubs.push(hubB._id);

    const doctor = await Doctor.create({
      name: "Delete Test Doctor",
      degree: "MBBS",
      bmdcNumber: `DEL${s}`,
      email: `del-doctor-${s}@example.com`,
      whatsapp: `+230${String(Number(s) + 2).slice(-8)}`,
      password: "TemporaryDoctorPassword123!",
      bmdcCertificate: { original: {
        public_id: `del-bmdc-${s}`,
        resource_type: "raw",
        type: "private"
      }},
      nidDocument: { original: {
        public_id: `del-nid-${s}`,
        resource_type: "image",
        type: "private"
      }},
      isEmailVerified: true,
      approvalStatus: "approved",
      isActive: true,
      assignedHubs: [hubA._id]
    });
    ids.doctors.push(doctor._id);

    const admin = await Admin.create({
      email: `del-admin-${s}@example.com`,
      isActive: true
    });
    ids.admins.push(admin._id);

    async function patient(code, hub) {
      const p = await Patient.create({
        patientId: `DEL-${code}-${s}`,
        name: `Delete Patient ${code}`,
        age: 32,
        gender: "male",
        mobile: "23055550201",
        hub: hub._id,
        createdBy: hub._id
      });
      ids.patients.push(p._id);
      return p;
    }

    async function visit(p, hub, serial, file) {
      const date = new Date();
      const q = await Queue.create({
        patient: p._id,
        doctor: doctor._id,
        hub: hub._id,
        serialNumber: serial,
        serialDate: `2098-02-${String(serial).padStart(2, "0")}`,
        visitType: "new",
        status: "completed",
        visitDate: date
      });
      ids.queues.push(q._id);

      const v = await Visit.create({
        patient: p._id,
        doctor: doctor._id,
        hub: hub._id,
        queue: q._id,
        visitType: "new",
        patientSnapshot: { name: p.name, age: p.age },
        chiefComplaint: "Temporary deletion test",
        status: "completed",
        visitDate: date,
        createdBy: hub._id,
        uploadedFiles: [file]
      });
      ids.visits.push(v._id);
      await Queue.updateOne({ _id: q._id }, { $set: { visit: v._id } });
      return v;
    }

    function file(name, key, legacy = false) {
      return {
        originalName: name,
        fileCategory: "report",
        mimeType: "application/pdf",
        compressionStatus: "optimized",
        deletionStatus: "active",
        optimized: {
          provider: "cloudinary",
          key,
          mimeType: "application/pdf",
          isVerified: true
        },
        ...(legacy ? {
          original: {
            publicId: `${key}-original`,
            resourceType: "raw",
            type: "authenticated",
            format: "pdf"
          },
          compressed: {
            publicId: `${key}-compressed`,
            resourceType: "raw",
            type: "authenticated",
            format: "pdf"
          }
        } : {})
      };
    }

    const pA = await patient("A", hubA);
    const pB = await patient("B", hubB);
    const pFail = await patient("FAIL", hubA);
    const pLock = await patient("LOCK", hubA);

    const vA = await visit(
      pA, hubA, 1, file("success.pdf", `del-success-${s}`, true)
    );
    const fA = vA.uploadedFiles[0]._id;

    const vB = await visit(
      pB, hubB, 2, file("other.pdf", `del-other-${s}`)
    );
    const fB = vB.uploadedFiles[0]._id;

    const vFail = await visit(
      pFail, hubA, 3, file("retry.pdf", `del-retry-${s}`)
    );
    const fFail = vFail.uploadedFiles[0]._id;
    const failKey = `del-retry-${s}`;
    failing.add(failKey);

    const vLock = await visit(
      pLock, hubA, 4, file("locked.pdf", `del-locked-${s}`)
    );
    const fLock = vLock.uploadedFiles[0]._id;

    console.log("TEMP TEST ACCOUNTS, PATIENTS, VISITS AND FILES: PASS");

    const app = express();
    app.use("/api/uploads", routes);

    server = await new Promise((resolve, reject) => {
      const x = app.listen(0, "127.0.0.1", () => resolve(x));
      x.once("error", reject);
    });

    const base = `http://127.0.0.1:${server.address().port}`;
    const token = (id, role) => jwt.sign(
      { id: String(id), role },
      process.env.JWT_SECRET,
      { expiresIn: "5m" }
    );

    const del = (vid, fid, t) => {
      const headers = {};
      if (t) headers.authorization = `Bearer ${t}`;
      return fetch(`${base}/api/uploads/visits/${vid}/files/${fid}`, {
        method: "DELETE",
        headers
      });
    };

    let r = await del(vA._id, fA, null);
    check(r.status === 401, "MISSING TOKEN BLOCK");

    r = await del(vA._id, fA, token(doctor._id, "doctor"));
    check(r.status === 403, "DOCTOR FILE DELETION BLOCKED");

    r = await del(vA._id, fA, token(admin._id, "admin"));
    check(r.status === 403, "ADMIN FILE DELETION BLOCKED");

    check(deleted.length === 0, "UNAUTHORIZED REQUESTS DO NOT REACH STORAGE");

    r = await del("invalid-id", fA, token(hubA._id, "hub"));
    check(r.status === 400, "INVALID VISIT ID REJECTED");

    r = await del(vA._id, "invalid-id", token(hubA._id, "hub"));
    check(r.status === 400, "INVALID FILE ID REJECTED");

    r = await del(new mongoose.Types.ObjectId(), fA, token(hubA._id, "hub"));
    check(r.status === 404, "UNKNOWN VISIT REJECTED");

    r = await del(vA._id, new mongoose.Types.ObjectId(), token(hubA._id, "hub"));
    check(r.status === 404, "UNKNOWN FILE REJECTED");

    r = await del(vB._id, fB, token(hubA._id, "hub"));
    check(r.status === 403, "OTHER HUB FILE DELETION BLOCKED");
    check(!deleted.includes(`del-other-${s}`), "CROSS-HUB REQUEST DOES NOT REACH STORAGE");

    await Patient.updateOne({ _id: pLock._id }, { $set: {
      fileUploadLockToken: "active-test-lock",
      fileUploadLockUntil: new Date(Date.now() + 300000)
    }});

    r = await del(vLock._id, fLock, token(hubA._id, "hub"));
    check(r.status === 423, "ACTIVE FILE OPERATION LOCK BLOCKS DELETION");

    const locked = await Visit.findById(vLock._id);
    check(Boolean(locked.uploadedFiles.id(fLock)), "LOCKED FILE METADATA REMAINS INTACT");
    check(!deleted.includes(`del-locked-${s}`), "LOCKED REQUEST DOES NOT REACH STORAGE");

    r = await del(vA._id, fA, token(hubA._id, "hub"));
    check(r.status === 200, "OWN HUB CAN DELETE ITS FILE");

    check(
      deleted.includes(`del-success-${s}`) &&
      deleted.includes(`del-success-${s}-original`) &&
      deleted.includes(`del-success-${s}-compressed`),
      "ALL CURRENT AND LEGACY STORAGE COPIES DELETED"
    );

    const after = await Visit.findById(vA._id);
    check(!after.uploadedFiles.id(fA), "FILE METADATA REMOVED AFTER STORAGE DELETION");

    const pAfter = await Patient.findById(pA._id).select("+fileUploadLockToken");
    check(
      pAfter.fileUploadLockUntil == null && pAfter.fileUploadLockToken === "",
      "DELETE LOCK RELEASED AFTER SUCCESS"
    );

    r = await del(vFail._id, fFail, token(hubA._id, "hub"));
    check(r.status === 500, "STORAGE FAILURE RETURNS SAFE ERROR");

    const failedVisit = await Visit.findById(vFail._id);
    const pending = failedVisit.uploadedFiles.id(fFail);
    check(
      Boolean(pending) &&
      pending.deletionStatus === "pending" &&
      pending.deletionStartedAt instanceof Date,
      "FAILED DELETION PRESERVES PENDING STATE AND FILE METADATA"
    );

    const pFailAfter = await Patient.findById(pFail._id).select("+fileUploadLockToken");
    check(
      pFailAfter.fileUploadLockUntil == null &&
      pFailAfter.fileUploadLockToken === "",
      "DELETE LOCK RELEASED AFTER STORAGE FAILURE"
    );

    failing.delete(failKey);
    r = await del(vFail._id, fFail, token(hubA._id, "hub"));
    check(r.status === 200, "PENDING FILE CAN BE SAFELY RETRIED");

    const retry = await Visit.findById(vFail._id);
    check(!retry.uploadedFiles.id(fFail), "RETRIED FILE METADATA REMOVED AFTER STORAGE SUCCESS");

    console.log("FINAL RESULT: FILE DELETION SECURITY TESTS PASSED");

  } catch (e) {
    console.error("FILE DELETION SECURITY TEST FAILED:", e.message);
    process.exitCode = 1;
  } finally {
    if (server) {
      await new Promise(resolve => server.close(resolve));
      console.log("LOCAL HTTP SERVER CLOSED: DONE");
    }
    if (ids.visits.length) {
      await Visit.deleteMany({ _id: { $in: ids.visits } });
      console.log("TEMP VISIT CLEANUP: DONE");
    }
    if (ids.queues.length) {
      await Queue.deleteMany({ _id: { $in: ids.queues } });
      console.log("TEMP QUEUE CLEANUP: DONE");
    }
    if (ids.patients.length) {
      await Patient.deleteMany({ _id: { $in: ids.patients } });
      console.log("TEMP PATIENT CLEANUP: DONE");
    }
    if (ids.doctors.length) {
      await Doctor.deleteMany({ _id: { $in: ids.doctors } });
      console.log("TEMP DOCTOR CLEANUP: DONE");
    }
    if (ids.hubs.length) {
      await Hub.deleteMany({ _id: { $in: ids.hubs } });
      console.log("TEMP HUB CLEANUP: DONE");
    }
    if (ids.admins.length) {
      await Admin.deleteMany({ _id: { $in: ids.admins } });
      console.log("TEMP ADMIN CLEANUP: DONE");
    }
    if (mongoose.connection.readyState !== 0) {
      await mongoose.disconnect();
      console.log("MONGODB DISCONNECTED: DONE");
    }
  }
}

run();
