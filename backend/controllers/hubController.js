const Hub = require("../models/Hub");
const Prescription = require("../models/Prescription");
const { recordAuditLog } = require("../services/auditLogService");

const getHubProfile = async (req, res) => {
  try {
    const hubId = req.user.id || req.user._id;

    const hub = await Hub.findById(hubId)
      .select("-password");

    if (!hub) {
      return res.status(404).json({
        success: false,
        message: "Hub not found"
      });
    }

    if (!hub.isActive) {
      return res.status(403).json({
        success: false,
        message: "Hub account is inactive"
      });
    }

    return res.status(200).json({
      success: true,
      hub
    });

  } catch (error) {
    console.error("Get Hub Profile Error:", error.message);

    return res.status(500).json({
      success: false,
      message: "Unable to load hub profile"
    });
  }
};

const updateHubProfile = async (req, res) => {
  try {
    const hubId = req.user.id || req.user._id;

    const hub = await Hub.findById(hubId)
      .select("-password");

    if (!hub) {
      return res.status(404).json({
        success: false,
        message: "Hub not found"
      });
    }

    if (!hub.isActive) {
      return res.status(403).json({
        success: false,
        message: "Hub account is inactive"
      });
    }

    const allowedFields = [
      "name",
      "address",
      "location",
      "contactNumber"
    ];

    let hasUpdates = false;

    for (const field of allowedFields) {
      if (req.body[field] !== undefined) {
        if (typeof req.body[field] !== "string") {
          return res.status(400).json({
            success: false,
            message: `Invalid ${field}`
          });
        }

        if (
          field !== "location" &&
          req.body[field].trim().length === 0
        ) {
          return res.status(400).json({
            success: false,
            message: `Invalid ${field}`
          });
        }

        hub[field] = req.body[field].trim();
        hasUpdates = true;
      }
    }

    if (!hasUpdates) {
      return res.status(400).json({
        success: false,
        message: "No valid profile fields provided"
      });
    }

    await hub.save();

    await recordAuditLog({
      req,
      action: "HUB_PROFILE_UPDATED",
      description: "Hub profile updated",
      targetType: "hub",
      targetId: hub._id
    });

    return res.status(200).json({
      success: true,
      message: "Hub profile updated successfully",
      hub
    });

  } catch (error) {
    console.error("Update Hub Profile Error:", error.message);

    return res.status(500).json({
      success: false,
      message: "Unable to update hub profile"
    });
  }
};

const getHubPrescriptions = async (req, res) => {
  try {
    const hubId = req.user.id || req.user._id;

    const hub = await Hub.findById(hubId)
      .select("_id isActive");

    if (!hub) {
      return res.status(404).json({
        success: false,
        message: "Hub not found"
      });
    }

    if (!hub.isActive) {
      return res.status(403).json({
        success: false,
        message: "Hub account is inactive"
      });
    }

    const prescriptions = await Prescription.find({
      hub: hub._id
    })
      .select(
        "patient doctor visit patientSnapshot.patientId patientSnapshot.name doctorSnapshot.displayName doctorSnapshot.qualifications visitType status visitDate followUpDate createdAt prescriptionFile.isVerified"
      )
      .populate("patient", "patientId name age gender")
      .populate("doctor", "name degree")
      .populate("visit", "visitType visitDate status")
      .sort({ createdAt: -1 })
      .limit(100)
      .lean();

    const totalCount = await Prescription.countDocuments({
      hub: hub._id
    });

    return res.status(200).json({
      success: true,
      count: prescriptions.length,
      totalCount,
      prescriptions
    });

  } catch (error) {
    console.error("Get Hub Prescriptions Error:", error.message);

    return res.status(500).json({
      success: false,
      message: "Unable to load hub prescriptions"
    });
  }
};

module.exports = {
  getHubProfile,
  updateHubProfile,
  getHubPrescriptions
};
