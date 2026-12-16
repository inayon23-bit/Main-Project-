
const mongoose = require("mongoose");

const footerSettingsSchema = new mongoose.Schema(
  {
    aboutUs: { type: String, default: "" },
    privacyPolicy: { type: String, default: "" },
    termsAndConditions: { type: String, default: "" },
    copyrightText: {
      type: String,
      default: "© Pulse Telemedicine Center. All rights reserved."
    },
    facebook: { type: String, default: "" },
    youtube: { type: String, default: "" },
    instagram: { type: String, default: "" },
    updatedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Admin",
      default: null
    }
  },
  { timestamps: true }
);

module.exports = mongoose.model(
  "FooterSettings",
  footerSettingsSchema
);
