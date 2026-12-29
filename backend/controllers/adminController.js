
const bcrypt = require("bcryptjs");
const mongoose = require("mongoose");

const Doctor = require("../models/Doctor");
const { createTemporaryAccessUrl } = require("../services/storage/storageService");
const Hub = require("../models/Hub");
const Patient = require("../models/Patient");
const Prescription = require("../models/Prescription");
const { recordAuditLog } = require("../services/auditLogService");

// Admin Dashboard Statistics
const getDashboardStats = async (req, res) => {
  try {
    const [
      totalDoctors,
      pendingDoctors,
      approvedDoctors,
      totalHubs,
      totalPatients,
      totalPrescriptions
    ] = await Promise.all([
      Doctor.countDocuments(),
      Doctor.countDocuments({ approvalStatus: "pending" }),
      Doctor.countDocuments({ approvalStatus: "approved" }),
      Hub.countDocuments(),
      Patient.countDocuments(),
      Prescription.countDocuments()
    ]);

    return res.status(200).json({
      success: true,
      dashboard: {
        totalDoctors,
        pendingDoctors,
        approvedDoctors,
        totalHubs,
        totalPatients,
        totalPrescriptions
      }
    });
  } catch (error) {
    console.error("Dashboard Error:", error.message);

    return res.status(500).json({
      success: false,
      message: "Unable to load dashboard statistics"
    });
  }
};

// View Pending Doctors
const getPendingDoctors = async (req, res) => {
  try {
    const records = await Doctor.find({
      approvalStatus: "pending"
    })
      .select("-password -__v")
      .sort({ createdAt: -1 });

    const doctors = records.map((doctor) => {
      const data = doctor.toObject();

      const getVerificationSummary = (document) => ({
        status: document?.verification?.status || "pending",
        note: document?.verification?.note || "",
        reviewedAt: document?.verification?.reviewedAt || null,
        reviewedBy: document?.verification?.reviewedBy || null
      });

      data.nidVerification = getVerificationSummary(data.nidDocument);
      data.bmdcVerification = getVerificationSummary(data.bmdcCertificate);

      delete data.nidDocument;
      delete data.bmdcCertificate;

      return data;
    });

    return res.status(200).json({
      success: true,
      count: doctors.length,
      doctors
    });
  } catch (error) {
    console.error("Pending Doctors Error:", error.message);

    return res.status(500).json({
      success: false,
      message: "Unable to load pending doctor applications"
    });
  }
};


// Preview NID or BMDC document (Admin only)
const previewDoctorDocument = async (req, res) => {
  try {
    const { doctorId, documentType } = req.params;

    if (!mongoose.Types.ObjectId.isValid(doctorId)) {
      return res.status(400).json({
        success: false,
        message: "Invalid Doctor ID"
      });
    }

    if (!["nidDocument", "bmdcCertificate"].includes(documentType)) {
      return res.status(400).json({
        success: false,
        message: "Invalid document type"
      });
    }

    const doctor = await Doctor.findById(doctorId);

    if (!doctor) {
      return res.status(404).json({
        success: false,
        message: "Doctor not found"
      });
    }

    const document = doctor[documentType];

    if (!document || !document.original) {
      return res.status(404).json({
        success: false,
        message: "Document not found"
      });
    }

    const original = document.original;
    const file = {
      provider: original.provider || "cloudinary",
      key: original.key || original.public_id,
      providerAssetId: original.providerAssetId || original.asset_id || "",
      resourceType: original.resourceType || original.resource_type || "raw",
      accessType: original.accessType || original.type || "authenticated",
      format: original.format || "",
      bytes: original.bytes || 0,
      mimeType: original.mimeType || ""
    };

    if (!file.provider || !file.key) {
      return res.status(422).json({
        success: false,
        message: "Document storage reference is incomplete"
      });
    }

    const temporaryAccess = await createTemporaryAccessUrl(file, 300);

    return res.status(200).json({
      success: true,
      documentType,
      previewUrl: temporaryAccess.url,
      expiresAt: temporaryAccess.expiresAt
    });
  } catch (error) {
    console.error("Document Preview Error:", error.message);

    return res.status(500).json({
      success: false,
      message: "Unable to generate document preview"
    });
  }
};

// Verify or reject NID/BMDC document (Admin only)
const verifyDoctorDocument = async (req, res) => {
  try {
    const { doctorId, documentType } = req.params;
    const { status, note } = req.body || {};

    if (!mongoose.Types.ObjectId.isValid(doctorId)) {
      return res.status(400).json({
        success: false,
        message: "Invalid Doctor ID"
      });
    }

    if (!["nidDocument", "bmdcCertificate"].includes(documentType)) {
      return res.status(400).json({
        success: false,
        message: "Invalid document type"
      });
    }

    if (!["verified", "rejected"].includes(status)) {
      return res.status(400).json({
        success: false,
        message: "Status must be verified or rejected"
      });
    }

    if (note !== undefined && typeof note !== "string") {
      return res.status(400).json({
        success: false,
        message: "Note must be a string"
      });
    }

    const cleanNote = (note || "").trim();

    if (cleanNote.length > 500) {
      return res.status(400).json({
        success: false,
        message: "Note cannot exceed 500 characters"
      });
    }

    const doctor = await Doctor.findById(doctorId);

    if (!doctor) {
      return res.status(404).json({
        success: false,
        message: "Doctor not found"
      });
    }

    const document = doctor[documentType];

    if (!document || !document.original) {
      return res.status(404).json({
        success: false,
        message: "Document not found"
      });
    }

    const adminId = req.user && (req.user.id || req.user._id);

    if (!adminId || !mongoose.Types.ObjectId.isValid(adminId)) {
      return res.status(401).json({
        success: false,
        message: "Admin identity is unavailable"
      });
    }

    document.verification = {
      status,
      note: cleanNote,
      reviewedAt: new Date(),
      reviewedBy: adminId
    };

    await doctor.save();

    await recordAuditLog({
      req,
      action: "DOCTOR_DOCUMENT_VERIFICATION",
      description: `${documentType} ${status}`,
      targetType: "doctor",
      targetId: doctor._id
    });

    return res.status(200).json({
      success: true,
      message: "Document verification updated",
      document: {
        documentType,
        status: document.verification.status,
        note: document.verification.note,
        reviewedAt: document.verification.reviewedAt,
        reviewedBy: document.verification.reviewedBy
      }
    });
  } catch (error) {
    console.error("Document Verification Error:", error.message);

    return res.status(500).json({
      success: false,
      message: "Unable to update document verification"
    });
  }
};

// Approve or Reject Doctor
const reviewDoctorApplication = async (req, res) => {
  try {
    const { doctorId } = req.params;
    const { status } = req.body || {};

    // Validate Doctor ID before database query
    if (!mongoose.Types.ObjectId.isValid(doctorId)) {
      return res.status(400).json({
        success: false,
        message: "Invalid Doctor ID"
      });
    }

    if (!["approved", "rejected"].includes(status)) {
      return res.status(400).json({
        success: false,
        message: "Status must be approved or rejected"
      });
    }

    const doctor = await Doctor.findById(doctorId);

    if (!doctor) {
      return res.status(404).json({
        success: false,
        message: "Doctor not found"
      });
    }

    doctor.approvalStatus = status;
    doctor.isActive = status === "approved";

    await doctor.save();

    await recordAuditLog({
      req,
      action: "DOCTOR_APPLICATION_REVIEW",
      description: `Doctor application ${status}`,
      targetType: "doctor",
      targetId: doctor._id
    });

    return res.status(200).json({
      success: true,
      message: `Doctor application ${status}`,
      doctor: {
        id: doctor._id,
        name: doctor.name,
        approvalStatus: doctor.approvalStatus,
        isActive: doctor.isActive
      }
    });
  } catch (error) {
    console.error("Doctor Review Error:", error.message);

    return res.status(500).json({
      success: false,
      message: "Unable to review doctor application"
    });
  }
};

// Create New Hub
const createHub = async (req, res) => {
  try {
    const {
      name,
      address,
      location,
      contactNumber,
      username,
      password
    } = req.body || {};

    const requiredFields = {
      name,
      address,
      contactNumber,
      username,
      password
    };

    for (const [field, value] of Object.entries(requiredFields)) {
      if (
        typeof value !== "string" ||
        value.trim().length === 0
      ) {
        return res.status(400).json({
          success: false,
          message: `${field} is required and must be valid text`
        });
      }
    }

    if (
      location !== undefined &&
      typeof location !== "string"
    ) {
      return res.status(400).json({
        success: false,
        message: "Location must be valid text"
      });
    }

    const cleanName = name.trim();
    const cleanAddress = address.trim();
    const cleanContactNumber = contactNumber.trim();
    const cleanUsername = username.trim().toLowerCase();
    const cleanLocation = location ? location.trim() : "";

    const hubFieldLimits = {
      name: 120,
      address: 300,
      location: 120,
      contactNumber: 30,
      username: 50
    };

    const hubValues = {
      name: cleanName,
      address: cleanAddress,
      location: cleanLocation,
      contactNumber: cleanContactNumber,
      username: cleanUsername
    };

    for (const [field, maxLength] of Object.entries(hubFieldLimits)) {
      if (hubValues[field].length > maxLength) {
        return res.status(400).json({
          success: false,
          message: `${field} cannot exceed ${maxLength} characters`
        });
      }
    }

    if (password.length < 8 || password.length > 128) {
      return res.status(400).json({
        success: false,
        message: "Password must be between 8 and 128 characters"
      });
    }

    const existingHub = await Hub.findOne({
      username: cleanUsername
    });

    if (existingHub) {
      return res.status(409).json({
        success: false,
        message: "This username is already in use"
      });
    }

    const hashedPassword = await bcrypt.hash(password, 12);

    const hub = await Hub.create({
      name: cleanName,
      address: cleanAddress,
      location: cleanLocation,
      contactNumber: cleanContactNumber,
      username: cleanUsername,
      password: hashedPassword
    });

    await recordAuditLog({
      req,
      action: "HUB_CREATED",
      description: "New Hub created",
      targetType: "hub",
      targetId: hub._id
    });

    return res.status(201).json({
      success: true,
      message: "Hub created successfully",
      hub: {
        id: hub._id,
        name: hub.name,
        address: hub.address,
        location: hub.location,
        contactNumber: hub.contactNumber,
        username: hub.username,
        isActive: hub.isActive
      }
    });
  } catch (error) {
    console.error("Create Hub Error:", error.message);

    if (error.code === 11000) {
      return res.status(409).json({
        success: false,
        message: "This username is already in use"
      });
    }

    return res.status(500).json({
      success: false,
      message: "Unable to create hub"
    });
  }
};

// View All Hubs
const getAllHubs = async (req, res) => {
  try {
    const hubs = await Hub.find()
      .select("-password -__v")
      .sort({ createdAt: -1 });

    return res.status(200).json({
      success: true,
      count: hubs.length,
      hubs
    });
  } catch (error) {
    console.error("Get Hubs Error:", error.message);

    return res.status(500).json({
      success: false,
      message: "Unable to load hubs"
    });
  }
};

// Update Hub Information
const updateHub = async (req, res) => {
  try {
    const { hubId } = req.params;

    if (!mongoose.Types.ObjectId.isValid(hubId)) {
      return res.status(400).json({
        success: false,
        message: "Invalid Hub ID"
      });
    }

    const allowedFields = [
      "name",
      "address",
      "location",
      "contactNumber"
    ];

    const updates = {};
    const hubFieldLimits = {
      name: 120,
      address: 300,
      location: 120,
      contactNumber: 30
    };

    for (const field of allowedFields) {
      if (req.body?.[field] !== undefined) {
        if (
          typeof req.body[field] !== "string" ||
          (field !== "location" && !req.body[field].trim())
        ) {
          return res.status(400).json({
            success: false,
            message: `Invalid ${field}`
          });
        }

        const cleanValue = req.body[field].trim();

        if (cleanValue.length > hubFieldLimits[field]) {
          return res.status(400).json({
            success: false,
            message: `${field} cannot exceed ${hubFieldLimits[field]} characters`
          });
        }

        updates[field] = cleanValue;
      }
    }

    if (Object.keys(updates).length === 0) {
      return res.status(400).json({
        success: false,
        message: "No valid information provided for update"
      });
    }

    const hub = await Hub.findByIdAndUpdate(
      hubId,
      { $set: updates },
      { returnDocument: "after", runValidators: true }
    ).select("-password -__v");

    if (!hub) {
      return res.status(404).json({
        success: false,
        message: "Hub not found"
      });
    }

    await recordAuditLog({
      req,
      action: "HUB_INFORMATION_UPDATED",
      description: "Hub information updated",
      targetType: "hub",
      targetId: hub._id
    });

    return res.status(200).json({
      success: true,
      message: "Hub information updated successfully",
      hub
    });
  } catch (error) {
    console.error("Update Hub Error:", error.message);

    return res.status(500).json({
      success: false,
      message: "Unable to update hub information"
    });
  }
};

// Reset Hub Password
const resetHubPassword = async (req, res) => {
  try {
    const { hubId } = req.params;
    const { newPassword } = req.body || {};

    if (!mongoose.Types.ObjectId.isValid(hubId)) {
      return res.status(400).json({
        success: false,
        message: "Invalid Hub ID"
      });
    }

    if (
      typeof newPassword !== "string" ||
      newPassword.length < 8 ||
      newPassword.length > 128
    ) {
      return res.status(400).json({
        success: false,
        message: "New password must be between 8 and 128 characters"
      });
    }

    const hub = await Hub.findById(hubId).select("+password");

    if (!hub) {
      return res.status(404).json({
        success: false,
        message: "Hub not found"
      });
    }

    hub.password = await bcrypt.hash(newPassword, 12);
    await hub.save();

    await recordAuditLog({
      req,
      action: "HUB_PASSWORD_RESET",
      description: "Hub password reset",
      targetType: "hub",
      targetId: hub._id
    });

    return res.status(200).json({
      success: true,
      message: "Hub password reset successfully"
    });
  } catch (error) {
    console.error("Reset Hub Password Error:", error.message);

    return res.status(500).json({
      success: false,
      message: "Unable to reset Hub password"
    });
  }
};

// Activate or Deactivate Hub
const toggleHubStatus = async (req, res) => {
  try {
    const { hubId } = req.params;
    const { isActive } = req.body || {};

    if (!mongoose.Types.ObjectId.isValid(hubId)) {
      return res.status(400).json({
        success: false,
        message: "Invalid Hub ID"
      });
    }

    if (typeof isActive !== "boolean") {
      return res.status(400).json({
        success: false,
        message: "isActive must be true or false"
      });
    }

    const hub = await Hub.findByIdAndUpdate(
      hubId,
      { $set: { isActive } },
      { returnDocument: "after", runValidators: true }
    ).select("-password -__v");

    if (!hub) {
      return res.status(404).json({
        success: false,
        message: "Hub not found"
      });
    }

    await recordAuditLog({
      req,
      action: "HUB_STATUS_CHANGED",
      description: `Hub ${isActive ? "activated" : "deactivated"}`,
      targetType: "hub",
      targetId: hub._id
    });

    return res.status(200).json({
      success: true,
      message: `Hub ${isActive ? "activated" : "deactivated"} successfully`,
      hub
    });
  } catch (error) {
    console.error("Toggle Hub Status Error:", error.message);

    return res.status(500).json({
      success: false,
      message: "Unable to update Hub status"
    });
  }
};

module.exports = {
  previewDoctorDocument,
  verifyDoctorDocument,
  getDashboardStats,
  getPendingDoctors,
  reviewDoctorApplication,
  createHub,
  getAllHubs,
  updateHub,
  resetHubPassword,
  toggleHubStatus
};
