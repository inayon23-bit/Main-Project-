const mongoose = require("mongoose");

const documentFileSchema = new mongoose.Schema({
  public_id: { type: String, required: true },
  asset_id: { type: String, default: "" },
  resource_type: { type: String, required: true },
  type: { type: String, required: true },
  format: { type: String, default: "" },
  bytes: { type: Number, default: 0 },
  provider: {
    type: String,
    enum: ["cloudinary", "backblaze"],
    default: "cloudinary"
  },
  key: { type: String, default: "" },
  mimeType: { type: String, default: "" },
  checksumSha256: { type: String, default: "" }
}, { _id: false });

const signatureFileSchema = new mongoose.Schema({
  provider: {
    type: String,
    enum: ["cloudinary", "backblaze"],
    required: true
  },
  key: { type: String, required: true },
  providerAssetId: { type: String, default: "" },
  resourceType: { type: String, default: "raw" },
  accessType: { type: String, default: "private" },
  format: { type: String, default: "" },
  bytes: { type: Number, default: 0 },
  mimeType: { type: String, default: "" },
  checksumSha256: { type: String, default: "" }
}, { _id: false });

const documentVerificationSchema = new mongoose.Schema({
  status: {
    type: String,
    enum: ["pending", "verified", "rejected"],
    default: "pending"
  },
  note: {
    type: String,
    trim: true,
    maxlength: 500,
    default: ""
  },
  reviewedAt: { type: Date, default: null },
  reviewedBy: {
    type: mongoose.Schema.Types.ObjectId,
    ref: "Admin",
    default: null
  }
}, { _id: false });

const documentSchema = new mongoose.Schema({
  original: { type: documentFileSchema, required: true },
  compressed: { type: documentFileSchema, default: null },
  verification: {
    type: documentVerificationSchema,
    default: () => ({})
  }
}, { _id: false });

const doctorSchema = new mongoose.Schema({
  name: { type: String, required: true, trim: true },
  degree: { type: String, required: true },
  bmdcNumber: { type: String, required: true, unique: true },
  email: {
    type: String,
    required: true,
    unique: true,
    lowercase: true,
    trim: true
  },
  whatsapp: { type: String, required: true },
  password: { type: String, required: true, select: false },
  profilePhoto: { type: String, default: "" },
  signature: { type: String, default: "" },
  signatureFile: {
    type: signatureFileSchema,
    default: null
  },

  prescriptionNameplate: {
    displayName: { type: String, trim: true, maxlength: 120, default: "" },
    qualifications: { type: String, trim: true, maxlength: 300, default: "" },
    specialist: { type: String, trim: true, maxlength: 120, default: "" },
    institution: { type: String, trim: true, maxlength: 200, default: "" }
  },
  bmdcCertificate: { type: documentSchema, required: true },
  nidDocument: { type: documentSchema, required: true },
  isEmailVerified: { type: Boolean, default: false },
  otpHash: { type: String, default: null, select: false },
  otpExpiresAt: { type: Date, default: null },
  otpAttempts: { type: Number, default: 0 },
  otpLastSentAt: { type: Date, default: null },
  passwordResetOtpHash: { type: String, default: null, select: false },
  passwordResetOtpExpiresAt: { type: Date, default: null },
  passwordResetOtpAttempts: { type: Number, default: 0 },
  passwordResetOtpLastSentAt: { type: Date, default: null },
  approvalStatus: {
    type: String,
    enum: ["pending", "approved", "rejected"],
    default: "pending"
  },
  isActive: { type: Boolean, default: false },
  assignedHubs: [{
    type: mongoose.Schema.Types.ObjectId,
    ref: "Hub"
  }]
}, { timestamps: true });

module.exports = mongoose.model("Doctor", doctorSchema);
