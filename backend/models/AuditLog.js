
const mongoose = require("mongoose");

const auditLogSchema = new mongoose.Schema(
  {
    userType: {
      type: String,
      enum: ["admin", "doctor", "hub"],
      required: true
    },
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      required: true
    },
    action: {
      type: String,
      required: true,
      trim: true
    },
    description: {
      type: String,
      default: ""
    },
    targetType: {
      type: String,
      default: ""
    },
    targetId: {
      type: mongoose.Schema.Types.ObjectId,
      default: null
    },
    ipAddress: {
      type: String,
      default: ""
    }
  },
  { timestamps: true }
);

module.exports = mongoose.model("AuditLog", auditLogSchema);
