const SiteContact = require("../models/SiteContact");
const { recordAuditLog } = require("../services/auditLogService");

const CONTACT_FIELDS = {
  phone: 30,
  whatsapp: 30,
  email: 254,
  address: 500,
  officeHours: 200
};

// Public: Homepage Contact Information দেখবে
const getSiteContact = async (req, res) => {
  try {
    const contact = await SiteContact.findOne({ key: "homepage-contact" })
      .select("phone whatsapp email address officeHours updatedAt");

    return res.status(200).json({
      success: true,
      contact: contact || {
        phone: "",
        whatsapp: "",
        email: "",
        address: "",
        officeHours: ""
      }
    });
  } catch (error) {
    return res.status(500).json({
      success: false,
      message: "Unable to load contact information"
    });
  }
};

// Admin only: Homepage Contact Information পরিবর্তন করবে
const updateSiteContact = async (req, res) => {
  try {
    if (
      !req.body ||
      typeof req.body !== "object" ||
      Array.isArray(req.body)
    ) {
      return res.status(400).json({
        success: false,
        message: "Invalid contact information"
      });
    }

    const fields = Object.keys(req.body);

    if (!fields.length || fields.some(field => !Object.hasOwn(CONTACT_FIELDS, field))) {
      return res.status(400).json({
        success: false,
        message: "Invalid or missing contact fields"
      });
    }

    const updates = {};

    for (const field of fields) {
      const value = req.body[field];

      if (typeof value !== "string") {
        return res.status(400).json({
          success: false,
          message: `Invalid ${field}`
        });
      }

      const cleanValue = value.trim();

      if (cleanValue.length > CONTACT_FIELDS[field]) {
        return res.status(400).json({
          success: false,
          message: `${field} exceeds maximum length`
        });
      }

      updates[field] = field === "email"
        ? cleanValue.toLowerCase()
        : cleanValue;
    }

    if (
      updates.email &&
      !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(updates.email)
    ) {
      return res.status(400).json({
        success: false,
        message: "Invalid email address"
      });
    }

    let contact = await SiteContact.findOne({ key: "homepage-contact" });

    if (!contact) {
      contact = new SiteContact({ key: "homepage-contact" });
    }

    Object.assign(contact, updates);
    contact.updatedBy = req.user.id;

    await contact.save();

    await recordAuditLog({
      req,
      action: "UPDATE_SITE_CONTACT",
      description: "Homepage contact information updated",
      targetType: "site-contact",
      targetId: contact._id
    });

    return res.status(200).json({
      success: true,
      message: "Contact information updated successfully",
      contact: {
        phone: contact.phone,
        whatsapp: contact.whatsapp,
        email: contact.email,
        address: contact.address,
        officeHours: contact.officeHours,
        updatedAt: contact.updatedAt
      }
    });
  } catch (error) {
    return res.status(500).json({
      success: false,
      message: "Unable to update contact information"
    });
  }
};

module.exports = {
  getSiteContact,
  updateSiteContact
};
