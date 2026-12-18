
const mongoose = require("mongoose");

const testSchema = new mongoose.Schema(
  {
    testName: {
      type: String,
      required: true,
      trim: true,
      unique: true
    },

    category: {
      type: String,
      default: "General"
    },

    description: {
      type: String,
      default: ""
    },

    preparationInstructions: {
      type: String,
      default: ""
    },

    isApproved: {
      type: Boolean,
      default: false
    },

    isActive: {
      type: Boolean,
      default: true
    },

    suggestedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Doctor",
      default: null
    }
  },
  {
    timestamps: true
  }
);

module.exports = mongoose.model("Test", testSchema);
