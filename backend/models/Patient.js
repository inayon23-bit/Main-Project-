const mongoose = require("mongoose");

const patientSchema = new mongoose.Schema({
  patientId: {
    type: String,
    required: true,
    unique: true,
    index: true
  },

  name: {
    type: String,
    required: true,
    trim: true
  },

  age: {
    type: Number,
    required: true,
    min: 0
  },

  gender: {
    type: String,
    enum: ["male", "female", "other", ""],
    default: ""
  },

  mobile: {
    type: String,
    default: ""
  },

  hub: {
    type: mongoose.Schema.Types.ObjectId,
    ref: "Hub",
    required: true
  },

  bloodPressure: {
    type: String,
    default: ""
  },

  bp: {
    type: String,
    default: ""
  },

  pulseRate: {
    type: String,
    default: ""
  },

  diabetes: {
    type: String,
    default: ""
  },

  chiefComplaint: {
    type: String,
    default: ""
  },

  lastConsultationAt: {
    type: Date,
    default: null
  },

  // Temporary lock while patient files are being cleaned.
  cleanupLockUntil: {
    type: Date,
    default: null
  },

  cleanupLockToken: {
    type: String,
    default: "",
    select: false
  },

  // Temporary lock while Hub files are being uploaded.
  fileUploadLockUntil: {
    type: Date,
    default: null
  },

  fileUploadLockToken: {
    type: String,
    default: "",
    select: false
  },

  reports: [{
    type: String
  }],

  previousPrescriptions: [{
    type: mongoose.Schema.Types.ObjectId,
    ref: "Prescription"
  }],

  createdBy: {
    type: mongoose.Schema.Types.ObjectId,
    ref: "Hub",
    required: true
  },

  isActive: {
    type: Boolean,
    default: true
  }

}, {
  timestamps: true
});

module.exports = mongoose.model("Patient", patientSchema);
