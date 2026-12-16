const mongoose = require("mongoose");

const scheduleSchema = new mongoose.Schema(
  {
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
    date: {
      type: Date,
      required: true
    },
    startTime: {
      type: String,
      required: true
    },
    endTime: {
      type: String,
      required: true
    },
    maxPatients: {
      type: Number,
      default: 20,
      min: 1,
      validate: {
        validator: Number.isInteger,
        message: "Maximum patients must be a whole number"
      }
    },
    bookedPatients: {
      type: Number,
      default: 0,
      min: 0,
      validate: {
        validator: Number.isInteger,
        message: "Booked patients must be a whole number"
      }
    },
    isAvailable: {
      type: Boolean,
      default: true
    }
  },
  {
    timestamps: true
  }
);

module.exports = mongoose.model("Schedule", scheduleSchema);
