
const mongoose = require("mongoose");
const Visit = require("../models/Visit");
const storageService = require("../services/storage/storageService");

// Generate a temporary private download link
const getVisitFileDownloadUrl = async (req, res) => {
  try {
    const { visitId, fileId } = req.params;

    if (
      !mongoose.isValidObjectId(visitId) ||
      !mongoose.isValidObjectId(fileId)
    ) {
      return res.status(400).json({
        success: false,
        message: "Invalid visit or file ID"
      });
    }

    if (!req.user) {
      return res.status(401).json({
        success: false,
        message: "Authentication required"
      });
    }

    const role = req.user.role;
    const userId = String(req.user.id || req.user._id);

    if (!["hub", "doctor"].includes(role)) {
      return res.status(403).json({
        success: false,
        message: "Access denied"
      });
    }

    const visit = await Visit.findById(visitId)
      .select("hub uploadedFiles");

    if (!visit) {
      return res.status(404).json({
        success: false,
        message: "Visit not found"
      });
    }

    const visitHubId = String(visit.hub);

    // Hub can access only its own files
    if (role === "hub" && userId !== visitHubId) {
      return res.status(403).json({
        success: false,
        message: "You cannot access another hub's files"
      });
    }

    // Doctor must be assigned to the visit's hub
    if (role === "doctor") {
      const assignedHubs = (req.user.assignedHubs || [])
        .map((id) => String(id));

      if (!assignedHubs.includes(visitHubId)) {
        return res.status(403).json({
          success: false,
          message: "You are not assigned to this hub"
        });
      }
    }

    const file = visit.uploadedFiles.id(fileId);

    if (!file) {
      return res.status(404).json({
        success: false,
        message: "File not found"
      });
    }

    // Files pending deletion must not be accessible
    if (file.deletionStatus === "pending") {
      return res.status(404).json({
        success: false,
        message: "File not found"
      });
    }

    // Only verified optimized files are accessible
    const asset = file.optimized;

    if (
      !asset ||
      asset.isVerified !== true ||
      !asset.provider ||
      !asset.key
    ) {
      return res.status(404).json({
        success: false,
        message: "Verified optimized file is not available"
      });
    }

    const access = await storageService.createTemporaryAccessUrl(
      asset.toObject ? asset.toObject() : asset,
      300
    );

    if (!access || !access.url || !access.expiresAt) {
      throw new Error("Temporary file access could not be generated");
    }

    return res.status(200).json({
      success: true,
      message: "Temporary file link generated",
      file: {
        id: file._id,
        originalName: file.originalName,
        mimeType: file.mimeType,
        fileCategory: file.fileCategory,
        optimizedSize: asset.bytes
      },
      downloadUrl: access.url,
      expiresAt: access.expiresAt
    });

  } catch (error) {
    console.error("Private file access error:", error.message);

    return res.status(500).json({
      success: false,
      message: "Unable to access this file"
    });
  }
};

module.exports = {
  getVisitFileDownloadUrl
};
