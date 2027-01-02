const mongoose = require("mongoose");

const siteContactSchema = new mongoose.Schema(
  {
    key: {
      type: String,
      default: "homepage-contact",
      unique: true,
      immutable: true
    },
    phone: {
      type: String,
      default: "",
      trim: true,
      maxlength: 30
    },
    whatsapp: {
      type: String,
      default: "",
      trim: true,
      maxlength: 30
    },
    email: {
      type: String,
      default: "",
      trim: true,
      lowercase: true,
      maxlength: 254
    },
    address: {
      type: String,
      default: "",
      trim: true,
      maxlength: 500
    },
    officeHours: {
      type: String,
      default: "",
      trim: true,
      maxlength: 200
    },
    updatedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Admin",
      default: null
    }
  },
  { timestamps: true }
);

module.exports = mongoose.model("SiteContact", siteContactSchema);
