
const mongoose = require("mongoose");
const Visit = require("../models/Visit");

const {
  uploadVisitFile,
  deletePrivateFile
} = require("../services/cloudinaryService");

const {
  acquirePatientFileUploadLock,
  renewPatientFileUploadLock,
  releasePatientFileUploadLock
} = require("../services/patientFileCleanupService");

const MAX_FILES_PER_UPLOAD = 5;

// Collect new and legacy storage references
const getStoredCopies = (file) => {
  if (!file) return [];

  const copies = [];

  if (file.optimized?.provider && file.optimized?.key) {
    copies.push(file.optimized);
  }

  for (const copy of [file.original, file.compressed]) {
    if (copy?.publicId) {
      copies.push({
        public_id: copy.publicId,
        asset_id: copy.assetId || "",
        resource_type: copy.resourceType || "raw",
        type: copy.type || "authenticated",
        format: copy.format || "",
        bytes: copy.bytes || 0
      });
    }
  }

  return copies;
};

// Delete stored files safely
const cleanupUploadedFiles = async (files) => {
  for (const file of files) {
    for (const copy of getStoredCopies(file)) {
      try {
        await deletePrivateFile(copy);
      } catch (error) {
        console.error(
          "Patient file cleanup failed:",
          error.message
        );
      }
    }
  }
};

// Upload patient files to a specific Visit
const uploadVisitFiles = async (req, res) => {
  const uploadedFiles = [];
  let visitSaved = false;
  let uploadLock = null;
  let uploadLockHeartbeat = null;
  let uploadLockLost = false;
  let renewalInProgress = false;

  try {
    const { visitId } = req.params;

    if (!mongoose.isValidObjectId(visitId)) {
      return res.status(400).json({
        success: false,
        message: "Invalid visit ID"
      });
    }

    if (!req.user || req.user.role !== "hub") {
      return res.status(403).json({
        success: false,
        message: "Only authorized hub staff can upload files"
      });
    }

    if (!Array.isArray(req.files) || req.files.length === 0) {
      return res.status(400).json({
        success: false,
        message: "Please select at least one file"
      });
    }

    if (req.files.length > MAX_FILES_PER_UPLOAD) {
      return res.status(400).json({
        success: false,
        message: "Maximum 5 files are allowed per upload"
      });
    }

    const fileCategory = req.body.fileCategory || "report";

    if (!["report", "prescription", "other"].includes(fileCategory)) {
      return res.status(400).json({
        success: false,
        message: "Invalid file category"
      });
    }

    const visit = await Visit.findById(visitId);

    if (!visit) {
      return res.status(404).json({
        success: false,
        message: "Visit not found"
      });
    }

    if (String(visit.hub) !== String(req.user.id)) {
      return res.status(403).json({
        success: false,
        message: "You are not authorized to upload files to this visit"
      });
    }

    // Acquire a patient-level lock before uploading files.
    uploadLock = await acquirePatientFileUploadLock(visit.patient);

    if (!uploadLock) {
      return res.status(423).json({
        success: false,
        message: "Patient files are being cleaned up or another upload is active. Please try again shortly."
      });
    }

    // Renew the five-minute lock lease every minute.
    uploadLockHeartbeat = setInterval(async () => {
      if (!uploadLock || uploadLockLost || renewalInProgress) return;

      renewalInProgress = true;

      try {
        const renewed = await renewPatientFileUploadLock(
          visit.patient,
          uploadLock.token
        );

        if (!renewed) {
          uploadLockLost = true;
        } else {
          uploadLock.leaseUntil = renewed.leaseUntil;
        }
      } catch (renewError) {
        uploadLockLost = true;
        console.error(
          "Patient upload lock renewal failed:",
          renewError.message
        );
      } finally {
        renewalInProgress = false;
      }
    }, 60 * 1000);

    // Confirm ownership and extend the lease before each file operation.
    const confirmUploadLock = async () => {
      if (uploadLockLost) {
        const error = new Error("Patient upload lock was lost");
        error.statusCode = 423;
        throw error;
      }

      const renewed = await renewPatientFileUploadLock(
        visit.patient,
        uploadLock.token
      );

      if (!renewed) {
        uploadLockLost = true;

        const error = new Error("Patient upload lock was lost");
        error.statusCode = 423;
        throw error;
      }

      uploadLock.leaseUntil = renewed.leaseUntil;
    };

    for (const file of req.files) {
      await confirmUploadLock();

      const uploaded = await uploadVisitFile(file, {
        visitId: String(visit._id),
        fileCategory
      });

      uploadedFiles.push(uploaded);
      visit.uploadedFiles.push(uploaded);
    }

    // Confirm lock ownership immediately before saving Visit.
    await confirmUploadLock();

    await visit.save();
    visitSaved = true;

    const savedFiles = visit.uploadedFiles.slice(-uploadedFiles.length);

    const responseFiles = savedFiles.map((file) => ({
      id: file._id,
      originalName: file.originalName,
      fileCategory: file.fileCategory,
      mimeType: file.mimeType,
      optimizedSize: file.optimized?.bytes || 0,
      compressionStatus: file.compressionStatus,
      verified: file.optimized?.isVerified === true,
      uploadedAt: file.uploadedAt
    }));

    return res.status(201).json({
      success: true,
      message: "Patient files uploaded and optimized successfully",
      files: responseFiles
    });

  } catch (error) {
    console.error("Visit file upload error:", error.message);

    if (!visitSaved && uploadedFiles.length > 0) {
      await cleanupUploadedFiles(uploadedFiles);
    }

    const statusCode = error.statusCode === 423 ? 423 : 500;

    return res.status(statusCode).json({
      success: false,
      message: statusCode === 423
        ? "Patient files are being cleaned up. Please try again shortly."
        : "File upload failed. Please try again."
    });
  } finally {
    if (uploadLockHeartbeat) {
      clearInterval(uploadLockHeartbeat);
    }

    if (uploadLock) {
      try {
        await releasePatientFileUploadLock(
          uploadLock.patientId,
          uploadLock.token
        );
      } catch (releaseError) {
        console.error(
          "Patient upload lock release failed:",
          releaseError.message
        );
      }
    }
  }
};

// Securely delete a patient file (Hub only)
const deleteVisitFile = async (req, res) => {
  let uploadLock = null;
  let lockedPatientId = null;
  let uploadLockHeartbeat = null;
  let uploadLockLost = false;
  let renewalInProgress = false;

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

    if (!req.user || req.user.role !== "hub") {
      return res.status(403).json({
        success: false,
        message: "Only authorized hub staff can delete files"
      });
    }

    const visit = await Visit.findById(visitId)
      .select("patient hub uploadedFiles");

    if (!visit) {
      return res.status(404).json({
        success: false,
        message: "Visit not found"
      });
    }

    if (String(visit.hub) !== String(req.user.id)) {
      return res.status(403).json({
        success: false,
        message: "You cannot delete files from another hub"
      });
    }

    const file = visit.uploadedFiles.id(fileId);

    if (!file) {
      return res.status(404).json({
        success: false,
        message: "File not found"
      });
    }

    // Acquire the same patient-level lock used by uploads.
    lockedPatientId = visit.patient;
    uploadLock = await acquirePatientFileUploadLock(lockedPatientId);

    if (!uploadLock) {
      return res.status(423).json({
        success: false,
        message: "Patient files are being cleaned up or another file operation is active. Please try again shortly."
      });
    }

    // Renew the five-minute lease every minute.
    uploadLockHeartbeat = setInterval(async () => {
      if (!uploadLock || uploadLockLost || renewalInProgress) return;

      renewalInProgress = true;

      try {
        const renewed = await renewPatientFileUploadLock(
          visit.patient,
          uploadLock.token
        );

        if (!renewed) {
          uploadLockLost = true;
        } else {
          uploadLock.leaseUntil = renewed.leaseUntil;
        }
      } catch (renewError) {
        uploadLockLost = true;
        console.error(
          "Patient delete lock renewal failed:",
          renewError.message
        );
      } finally {
        renewalInProgress = false;
      }
    }, 60 * 1000);

    // Verify lock ownership and renew before each destructive operation.
    const confirmDeleteLock = async () => {
      if (uploadLockLost) {
        const error = new Error("Patient file lock was lost");
        error.code = "PATIENT_FILE_LOCK_LOST";
        throw error;
      }

      const renewed = await renewPatientFileUploadLock(
        visit.patient,
        uploadLock.token
      );

      if (!renewed) {
        uploadLockLost = true;
        const error = new Error("Patient file lock was lost");
        error.code = "PATIENT_FILE_LOCK_LOST";
        throw error;
      }

      uploadLock.leaseUntil = renewed.leaseUntil;
    };

    // Step 1: Save pending state before deleting storage objects.
    if (file.deletionStatus !== "pending") {
      await confirmDeleteLock();

      file.deletionStatus = "pending";
      file.deletionStartedAt = new Date();

      await visit.save();

      console.log("File marked pending deletion:", String(file._id));
    }

    // Step 2: Delete all current and legacy storage copies.
    const copies = getStoredCopies(file);

    for (const copy of copies) {
      await confirmDeleteLock();
      await deletePrivateFile(copy);
    }

    // Step 3: Remove MongoDB metadata only after storage deletion succeeds.
    await confirmDeleteLock();

    file.deleteOne();
    await visit.save();

    return res.status(200).json({
      success: true,
      message: "Patient file deleted successfully"
    });

  } catch (error) {
    if (error.code === "PATIENT_FILE_LOCK_LOST") {
      return res.status(423).json({
        success: false,
        message: "Patient file operation lock was lost. Please retry."
      });
    }

    console.error("Visit file deletion error:", error.message);

    return res.status(500).json({
      success: false,
      message: "File deletion failed. Please try again."
    });

  } finally {
    if (uploadLockHeartbeat) {
      clearInterval(uploadLockHeartbeat);
    }

    if (uploadLock) {
      try {
        await releasePatientFileUploadLock(
          lockedPatientId,
          uploadLock.token
        );
      } catch (releaseError) {
        console.error(
          "Patient delete lock release failed:",
          releaseError.message
        );
      }
    }
  }
};
module.exports = {
  uploadVisitFiles,
  deleteVisitFile
};
