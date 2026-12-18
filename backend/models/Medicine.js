const mongoose = require("mongoose");

const normalize = (value) =>
  String(value ?? "").trim().replace(/\s+/g, " ").toLowerCase();

const medicineSchema = new mongoose.Schema(
  {
    brandName: {
      type: String,
      required: true,
      trim: true
    },

    genericName: {
      type: String,
      required: true,
      trim: true
    },

    strength: {
      type: String,
      default: "",
      trim: true
    },

    normalizedBrandName: {
      type: String,
      select: false
    },

    normalizedGenericName: {
      type: String,
      select: false
    },

    normalizedStrength: {
      type: String,
      select: false
    },

    dosageOptions: [{ type: String }],

    mealInstructions: [{ type: String }],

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

    suggestedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Doctor",
      default: null
    },

    isApproved: {
      type: Boolean,
      default: false
    },

    isActive: {
      type: Boolean,
      default: true
    }
  },
  {
    timestamps: true,
    autoIndex: false
  }
);

medicineSchema.pre("validate", function () {
  this.normalizedBrandName = normalize(this.brandName);
  this.normalizedGenericName = normalize(this.genericName);
  this.normalizedStrength = normalize(this.strength);
});

medicineSchema.index(
  {
    normalizedBrandName: 1,
    normalizedGenericName: 1,
    normalizedStrength: 1
  },
  {
    unique: true,
    name: "uniq_medicine_normalized_identity"
  }
);

module.exports = mongoose.model("Medicine", medicineSchema);
