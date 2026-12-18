
const mongoose = require("mongoose");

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
      default: ""
    },

    dosageOptions: [
      {
        type: String
      }
    ],

    mealInstructions: [
      {
        type: String
      }
    ],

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
    timestamps: true
  }
);

module.exports = mongoose.model("Medicine", medicineSchema);
