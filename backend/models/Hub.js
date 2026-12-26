
const mongoose = require("mongoose");

const hubSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: true,
      trim: true,
      maxlength: 120
    },

    address: {
      type: String,
      required: true,
      maxlength: 300
    },

    location: {
      type: String,
      default: "",
      maxlength: 120
    },

    contactNumber: {
      type: String,
      required: true,
      maxlength: 30
    },

    username: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      trim: true,
      maxlength: 50
    },

    password: {
      type: String,
      required: true,
      select: false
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
module.exports = mongoose.model("Hub", hubSchema);