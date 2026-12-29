const mongoose = require("mongoose");
const AuditLog = require("../models/AuditLog");

const recordAuditLog = async ({
  req,
  action,
  description = "",
  targetType = "",
  targetId = null
}) => {
  try {
    const userId = req?.user?.id || req?.user?._id;
    const userType = req?.user?.role;

    if (
      !userId ||
      !mongoose.Types.ObjectId.isValid(userId) ||
      !["admin", "doctor", "hub"].includes(userType) ||
      typeof action !== "string" ||
      !action.trim() ||
      action.trim().length > 100 ||
      typeof description !== "string" ||
      description.length > 200 ||
      typeof targetType !== "string" ||
      targetType.length > 50 ||
      (targetId !== null && !mongoose.Types.ObjectId.isValid(targetId))
    ) {
      console.error("AUDIT LOG REJECTED: Invalid audit event metadata");
      return false;
    }

    await AuditLog.create({
      userType,
      userId,
      action: action.trim(),
      description: description.trim(),
      targetType: targetType.trim(),
      targetId,
      ipAddress: typeof req.ip === "string" ? req.ip.slice(0, 64) : ""
    });

    return true;
  } catch (error) {
    console.error("AUDIT LOG WRITE FAILED:", error.message);
    return false;
  }
};

module.exports = { recordAuditLog };
