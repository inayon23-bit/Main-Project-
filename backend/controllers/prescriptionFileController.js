const mongoose = require("mongoose");

const Prescription = require("../models/Prescription");
const storageService = require("../services/storage/storageService");
const {
  savePrescriptionPdf
} = require("../services/prescriptionFileService");

const getUserId = (user) => String(user.id || user._id);

const generatePrescriptionPdf = async (req, res) => {
  try {
    const { prescriptionId } = req.params;

    if (!mongoose.isValidObjectId(prescriptionId)) {
      return res.status(400).json({
        success: false,
        message: "Invalid prescription ID"
      });
    }

    if (!req.user || req.user.role !== "doctor") {
      return res.status(403).json({
        success: false,
        message: "Doctor access required"
      });
    }

    const prescription = await Prescription.findById(prescriptionId)
      .select("doctor");

    if (!prescription) {
      return res.status(404).json({
        success: false,
        message: "Prescription not found"
      });
    }

    if (String(prescription.doctor) !== getUserId(req.user)) {
      return res.status(403).json({
        success: false,
        message: "You cannot save another doctor's prescription"
      });
    }

    const result = await savePrescriptionPdf(prescriptionId);
    const file = result.prescription.prescriptionFile;

    const access = await storageService.createTemporaryAccessUrl(
      file.toObject ? file.toObject() : file,
      300
    );

    if (!access || !access.url || !access.expiresAt) {
      throw new Error("Temporary PDF link could not be generated");
    }

    return res.status(200).json({
      success: true,
      message: result.alreadySaved
        ? "Prescription PDF already saved"
        : "Prescription PDF saved successfully",
      alreadySaved: result.alreadySaved,
      file: {
        format: file.format,
        mimeType: file.mimeType,
        bytes: file.bytes,
        isVerified: file.isVerified
      },
      downloadUrl: access.url,
      expiresAt: access.expiresAt
    });

  } catch (error) {
    console.error("Prescription PDF save error:", error.message);

    return res.status(error.statusCode || 500).json({
      success: false,
      message: error.statusCode
        ? error.message
        : "Unable to save prescription PDF"
    });
  }
};

const getPrescriptionPdfDownloadUrl = async (req, res) => {
  try {
    const { prescriptionId } = req.params;

    if (!mongoose.isValidObjectId(prescriptionId)) {
      return res.status(400).json({
        success: false,
        message: "Invalid prescription ID"
      });
    }

    if (
      !req.user ||
      !["hub", "doctor"].includes(req.user.role)
    ) {
      return res.status(403).json({
        success: false,
        message: "Access denied"
      });
    }

    const prescription = await Prescription.findById(prescriptionId)
      .select("hub doctor prescriptionFile");

    if (!prescription) {
      return res.status(404).json({
        success: false,
        message: "Prescription not found"
      });
    }

    const prescriptionHubId = String(prescription.hub);
    const userId = getUserId(req.user);

    if (req.user.role === "hub" && userId !== prescriptionHubId) {
      return res.status(403).json({
        success: false,
        message: "You cannot access another hub's prescription"
      });
    }

    if (req.user.role === "doctor") {
      const assignedHubs = (req.user.assignedHubs || [])
        .map((id) => String(id));

      if (!assignedHubs.includes(prescriptionHubId)) {
        return res.status(403).json({
          success: false,
          message: "You are not assigned to this hub"
        });
      }
    }

    const file = prescription.prescriptionFile;

    if (
      !file ||
      file.isVerified !== true ||
      !file.provider ||
      !file.key ||
      file.format !== "pdf" ||
      file.mimeType !== "application/pdf"
    ) {
      return res.status(404).json({
        success: false,
        message: "Verified prescription PDF is not available"
      });
    }

    const access = await storageService.createTemporaryAccessUrl(
      file.toObject ? file.toObject() : file,
      300
    );

    if (!access || !access.url || !access.expiresAt) {
      throw new Error("Temporary PDF link could not be generated");
    }

    return res.status(200).json({
      success: true,
      message: "Temporary prescription PDF link generated",
      file: {
        format: file.format,
        mimeType: file.mimeType,
        bytes: file.bytes
      },
      downloadUrl: access.url,
      expiresAt: access.expiresAt
    });

  } catch (error) {
    console.error("Prescription PDF access error:", error.message);

    return res.status(500).json({
      success: false,
      message: "Unable to access prescription PDF"
    });
  }
};

module.exports = {
  generatePrescriptionPdf,
  getPrescriptionPdfDownloadUrl
};
