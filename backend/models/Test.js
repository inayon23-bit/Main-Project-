const mongoose = require("mongoose");

const testSchema = new mongoose.Schema(
  {
    testName: {
      type: String,
      required: true,
      trim: true
    },

    normalizedTestName: {
      type: String,
      required: true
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
    timestamps: true,
    autoIndex: false
  }
);

testSchema.pre("validate", function () {
  if (this.testName) {
    this.normalizedTestName = this.testName
      .trim()
      .toLowerCase()
      .replace(/\s+/g, " ");
  }
});

testSchema.index(
  { normalizedTestName: 1 },
  {
    unique: true,
    name: "uniq_test_normalized_name"
  }
);

module.exports = mongoose.model("Test", testSchema);
