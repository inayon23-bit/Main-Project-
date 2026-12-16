
const mongoose = require("mongoose");

const contactSettingsSchema = new mongoose.Schema(
  {
    phone: {
      type: String,
      default: ""
    },
    whatsapp: {
      type: String,
      default: ""
    },
    email: {
      type: String,
      default: ""
    },
    address: {
      type: String,
      default: ""
    },
    facebook: {
      type: String,
      default: ""
    },
    website: {
      type: String,
      default: ""
    },
    updatedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Admin",
      default: null
    }
  },
  { timestamps: true }
);

module.exports = mongoose.model(
  "ContactSettings",
  contactSettingsSchema
);
