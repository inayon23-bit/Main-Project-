
const mongoose = require("mongoose");

const masterSuggestionSchema = new mongoose.Schema(
  {
    type: {
      type: String,
      enum: ["medicine", "test"],
      required: true
    },

    name: {
      type: String,
      required: true,
      trim: true
    },

    details: {
      type: mongoose.Schema.Types.Mixed,
      default: {}
    },

    suggestedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Doctor",
      required: true
    },

    status: {
      type: String,
      enum: ["pending", "approved", "rejected"],
      default: "pending"
    },

    reviewedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Admin",
      default: null
    },

    reviewedAt: {
      type: Date,
      default: null
    },

    reviewNote: {
      type: String,
      default: ""
    }
  },
  {
    timestamps: true
  }
);

module.exports = mongoose.model(
  "MasterSuggestion",
  masterSuggestionSchema
);
