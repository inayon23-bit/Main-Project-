
const mongoose = require("mongoose");

const queueSchema = new mongoose.Schema(
  {
    patient: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Patient",
      required: true
    },

    doctor: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Doctor",
      required: true
    },

    hub: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Hub",
      required: true
    },

    visit: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Visit",
      default: null
    },

    prescription: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Prescription",
      default: null
    },

    serialNumber: {
      type: Number,
      required: true
    },

    // Local calendar date: YYYY-MM-DD
    serialDate: {
      type: String,
      required: true
    },

    visitType: {
      type: String,
      enum: ["new", "follow-up"],
      required: true
    },

    status: {
      type: String,
      enum: ["waiting", "in-progress", "completed", "cancelled"],
      default: "waiting"
    },

    visitDate: {
      type: Date,
      required: true
    },

    cancelledAt: {
      type: Date,
      default: null
    }
  },
  {
    timestamps: true
  }
);

// Prevent duplicate serial numbers for the same doctor,
// hub and local calendar date.
// Legacy records without serialDate are excluded.
queueSchema.index(
  {
    doctor: 1,
    hub: 1,
    serialDate: 1,
    serialNumber: 1
  },
  {
    unique: true,
    partialFilterExpression: {
      serialDate: { $type: "string" }
    }
  }
);

module.exports = mongoose.model("Queue", queueSchema);
