
const bcrypt = require("bcryptjs");
const mongoose = require("mongoose");

const Doctor = require("../models/Doctor");
const Hub = require("../models/Hub");
const Patient = require("../models/Patient");
const Prescription = require("../models/Prescription");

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
    const doctors = await Doctor.find({
      approvalStatus: "pending"
    })
      .select("-password -__v")
      .sort({ createdAt: -1 });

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

        updates[field] = req.body[field].trim();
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
  getDashboardStats,
  getPendingDoctors,
  reviewDoctorApplication,
  createHub,
  getAllHubs,
  updateHub,
  resetHubPassword,
  toggleHubStatus
};
