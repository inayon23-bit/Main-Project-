
const mongoose = require("mongoose");

// Legacy Cloudinary metadata (kept for existing records)
const cloudinaryFileSchema = new mongoose.Schema(
  {
    publicId: { type: String, default: "" },
    assetId: { type: String, default: "" },
    resourceType: { type: String, default: "raw" },
    type: { type: String, default: "authenticated" },
    format: { type: String, default: "" },
    bytes: { type: Number, default: 0 },
    mimeType: { type: String, default: "" }
  },
  { _id: false }
);

// Provider-independent storage metadata
const storageFileSchema = new mongoose.Schema(
  {
    provider: { type: String, required: true },
    key: { type: String, required: true },
    providerAssetId: { type: String, default: "" },
    resourceType: { type: String, default: "raw" },
    accessType: { type: String, default: "authenticated" },
    format: { type: String, default: "" },
    bytes: { type: Number, default: 0 },
    mimeType: { type: String, default: "" },
    checksumSha256: { type: String, default: "" },
    isVerified: { type: Boolean, default: false },
    verifiedAt: { type: Date, default: null }
  },
  { _id: false }
);

// Uploaded patient reference file
const uploadedFileSchema = new mongoose.Schema(
  {
    originalName: { type: String, required: true },
    fileCategory: {
      type: String,
      enum: ["report", "prescription", "other"],
      default: "report"
    },
    mimeType: { type: String, required: true },

    // Legacy fields: retained for backward compatibility
    original: {
      type: cloudinaryFileSchema,
      default: null
    },
    compressed: {
      type: cloudinaryFileSchema,
      default: null
    },

    // New verified, provider-independent stored file
    optimized: {
      type: storageFileSchema,
      default: null
    },

    compressionStatus: {
      type: String,
      enum: [
        "pending",
        "compressed",
        "optimized",
        "original-only",
        "failed"
      ],
      default: "pending"
    },

    // Safe deletion state
    deletionStatus: {
      type: String,
      enum: ["active", "pending"],
      default: "active"
    },
    deletionStartedAt: {
      type: Date,
      default: null
    },

    uploadedAt: { type: Date, default: Date.now }
  },
  { _id: true }
);

const visitSchema = new mongoose.Schema(
  {
    // Patient identity
    patient: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Patient",
      required: true,
      index: true
    },

    // Doctor and Hub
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

    // Queue connection
    queue: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Queue",
      required: true,
      unique: true
    },

    // Prescription connection
    prescription: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Prescription",
      default: null
    },

    visitType: {
      type: String,
      enum: ["new", "follow-up"],
      required: true
    },

    // Patient information snapshot (no mobile number)
    patientSnapshot: {
      name: { type: String, default: "" },
      age: { type: Number, default: null }
    },

    // Hub complaint: visible to doctor, excluded from prescription PDF
    hubComplaint: { type: String, default: "" },

    // Doctor medical-language chief complaint
    chiefComplaint: { type: String, default: "" },

    vitals: {
      bloodPressure: { type: String, default: "" },
      bp: { type: String, default: "" },
      pulseRate: { type: String, default: "" },
      diabetes: { type: String, default: "" }
    },

    // Reports and uploaded files
    uploadedFiles: [uploadedFileSchema],

    investigations: [{ type: String }],

    doctorAdvice: { type: String, default: "" },

    status: {
      type: String,
      enum: ["waiting", "in-progress", "completed", "cancelled"],
      default: "waiting"
    },

    visitDate: {
      type: Date,
      default: Date.now,
      required: true
    },

    createdBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Hub",
      required: true
    }
  },
  {
    timestamps: true
  }
);

// Patient history: newest visits first
visitSchema.index({ patient: 1, visitDate: -1 });

// Hub and doctor visit records
visitSchema.index({ hub: 1, doctor: 1, visitDate: -1 });

module.exports = mongoose.model("Visit", visitSchema);
