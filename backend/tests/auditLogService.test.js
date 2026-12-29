require("dotenv").config();

const mongoose = require("mongoose");
const AuditLog = require("../models/AuditLog");
const { recordAuditLog } = require("../services/auditLogService");

async function main() {
  const userId = new mongoose.Types.ObjectId();
  let savedLogId = null;

  try {
    if (!process.env.MONGODB_URI) {
      throw new Error("MONGODB_URI missing");
    }

    await mongoose.connect(process.env.MONGODB_URI);
    console.log("MONGODB CONNECTION: PASS");

    const valid = await recordAuditLog({
      req: {
        user: { id: userId, role: "admin" },
        ip: "127.0.0.1"
      },
      action: "TEST_AUDIT_EVENT",
      description: "Audit service security test",
      targetType: "test",
      targetId: userId
    });

    if (valid !== true) {
      throw new Error("Valid audit event was not saved");
    }

    const saved = await AuditLog.findOne({
      userId,
      action: "TEST_AUDIT_EVENT"
    });

    if (!saved) throw new Error("Audit record missing");

    savedLogId = saved._id;

    if (
      saved.userType !== "admin" ||
      saved.description !== "Audit service security test" ||
      saved.targetType !== "test" ||
      saved.ipAddress !== "127.0.0.1"
    ) {
      throw new Error("Saved audit fields mismatch");
    }
    console.log("VALID AUDIT EVENT SAVE: PASS");

    const invalidCases = [
      {
        req: { user: { id: userId, role: "patient" } },
        action: "INVALID_ROLE"
      },
      {
        req: { user: { id: "invalid-id", role: "admin" } },
        action: "INVALID_USER_ID"
      },
      {
        req: { user: { id: userId, role: "admin" } },
        action: "X".repeat(101)
      },
      {
        req: { user: { id: userId, role: "admin" } },
        action: "INVALID_TARGET",
        targetId: "invalid-id"
      }
    ];

    for (const item of invalidCases) {
      const result = await recordAuditLog(item);
      if (result !== false) {
        throw new Error("Invalid audit metadata was accepted");
      }
    }
    console.log("INVALID AUDIT METADATA BLOCK: PASS");

    const storedCount = await AuditLog.countDocuments({
      userId,
      action: { $ne: "TEST_AUDIT_EVENT" }
    });

    if (storedCount !== 0) {
      throw new Error("Invalid audit records were stored");
    }
    console.log("INVALID EVENT NOT STORED: PASS");

    const fields = Object.keys(saved.toObject());
    const forbidden = [
      "password",
      "otp",
      "token",
      "nid",
      "signature",
      "medicalData",
      "requestBody"
    ];

    if (forbidden.some(field => fields.includes(field))) {
      throw new Error("Sensitive field exists in audit record");
    }
    console.log("SENSITIVE FIELD EXCLUSION: PASS");

    console.log("FINAL RESULT: AUDIT LOG SERVICE TESTS PASSED");
  } catch (error) {
    console.error("TEST FAILED:", error.message);
    process.exitCode = 1;
  } finally {
    try {
      if (savedLogId) await AuditLog.deleteOne({ _id: savedLogId });
      console.log("TEST AUDIT DATA CLEANUP: DONE");
    } catch (error) {
      console.error("CLEANUP ERROR:", error.message);
      process.exitCode = 1;
    }

    await mongoose.disconnect();
    console.log("MONGODB DISCONNECTED");
  }
}

main();
