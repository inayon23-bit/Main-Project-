

const mongoose = require("mongoose");

const patientSnapshotSchema = new mongoose.Schema(
  {
    patientId: { type: String, default: "" },
    name: { type: String, default: "" },
    age: { type: Number, default: null },
    gender: { type: String, enum: ["male", "female", "other", ""], default: "" },
    vitals: {
      bloodPressure: { type: String, default: "" },
      bp: { type: String, default: "" },
      pulseRate: { type: String, default: "" },
      diabetes: { type: String, default: "" }
    }
  },
  { _id: false }
);

const doctorSnapshotSchema = new mongoose.Schema(
  {
    displayName: { type: String, default: "" },
    qualifications: { type: String, default: "" },
    specialist: { type: String, default: "" },
    institution: { type: String, default: "" },
    bmdcNumber: { type: String, default: "" },
    signature: { type: String, default: "" },
    signatureFile: {
      provider: {
        type: String,
        enum: ["cloudinary", "backblaze"]
      },
      key: { type: String, default: "" },
      providerAssetId: { type: String, default: "" },
      resourceType: { type: String, default: "raw" },
      accessType: { type: String, default: "private" },
      format: { type: String, default: "" },
      bytes: { type: Number, default: 0 },
      mimeType: { type: String, default: "" },
      checksumSha256: { type: String, default: "" }
    }
  },
  { _id: false }
);

const hubSnapshotSchema = new mongoose.Schema(
  {
    name: { type: String, default: "" },
    address: { type: String, default: "" },
    contactNumber: { type: String, default: "" }
  },
  { _id: false }
);

const medicineSchema = new mongoose.Schema(
  {
    name: { type: String, required: true },
    genericName: { type: String, default: "" },
    strength: { type: String, default: "" },

    dosageForm: {
      type: String,
      enum: [
        "tablet",
        "capsule",
        "syrup",
        "cream",
        "lotion",
        "shampoo",
        "injection",
        "other"
      ],
      default: "other"
    },

    dosage: { type: String, default: "" },

    mealTiming: {
      type: String,
      enum: ["before-meal", "after-meal", "not-applicable"],
      default: "not-applicable"
    },

    usageInstruction: { type: String, default: "" },

    duration: { type: String, default: "" },

    instruction: { type: String, default: "" }
  },
  { _id: false }
);

const prescriptionFileSchema = new mongoose.Schema(
  {
    provider: {
      type: String,
      enum: ["cloudinary", "backblaze"]
    },
    key: { type: String, default: "" },
    providerAssetId: { type: String, default: "" },
    resourceType: { type: String, default: "raw" },
    accessType: { type: String, default: "private" },
    format: { type: String, default: "pdf" },
    bytes: { type: Number, default: 0 },
    mimeType: { type: String, default: "application/pdf" },
    checksumSha256: { type: String, default: "" },
    isVerified: { type: Boolean, default: false },
    verifiedAt: { type: Date, default: null },
    uploadedAt: { type: Date, default: null }
  },
  { _id: false }
);

const prescriptionSchema = new mongoose.Schema(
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
      required: false,
      index: true
    },

    patientSnapshot: {
      type: patientSnapshotSchema,
      default: undefined
    },

    doctorSnapshot: {
      type: doctorSnapshotSchema,
      default: undefined
    },

    hubSnapshot: {
      type: hubSnapshotSchema,
      default: undefined
    },

    visitType: {
      type: String,
      enum: ["new", "follow-up"],
      required: true
    },

    chiefComplaint: {
      type: String,
      default: ""
    },

    investigations: [{ type: String }],

    medicines: [medicineSchema],

    doctorAdvice: {
      type: String,
      default: ""
    },

    followUpDays: {
      type: Number,
      min: 1,
      max: 365,
      default: null
    },

    followUpDate: {
      type: Date,
      default: null
    },

    prescriptionPDF: {
      type: String,
      default: ""
    },

    prescriptionFile: {
      type: prescriptionFileSchema,
      default: undefined
    },

    status: {
      type: String,
      enum: ["waiting", "completed", "cancelled"],
      default: "waiting"
    },

    visitDate: {
      type: Date,
      default: Date.now
    }
  },
  {
    timestamps: true
  }
);

module.exports = mongoose.model("Prescription", prescriptionSchema);
