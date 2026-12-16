const crypto = require("crypto");

const Prescription = require("../models/Prescription");
const storageService = require("./storage/storageService");
const {
  generatePrescriptionPdf
} = require("./prescriptionPdfService");

const savePrescriptionPdf = async (prescriptionId) => {
  const prescription = await Prescription.findById(prescriptionId).populate("visit", "vitals");

  if (!prescription) {
    const error = new Error("Prescription not found");
    error.statusCode = 404;
    throw error;
  }

  if (
    prescription.prescriptionFile &&
    prescription.prescriptionFile.isVerified === true &&
    prescription.prescriptionFile.provider &&
    prescription.prescriptionFile.key
  ) {
    return {
      alreadySaved: true,
      prescription
    };
  }

  let uploadedFile = null;

  try {
    const pdfBuffer = await generatePrescriptionPdf(prescription);

    if (
      !Buffer.isBuffer(pdfBuffer) ||
      pdfBuffer.length === 0 ||
      pdfBuffer.subarray(0, 5).toString() !== "%PDF-"
    ) {
      throw new Error("Generated prescription PDF is invalid");
    }

    const checksumSha256 = crypto
      .createHash("sha256")
      .update(pdfBuffer)
      .digest("hex");

    uploadedFile = await storageService.uploadFile(pdfBuffer, {
      folder: "pulse-telemedicine/private/prescriptions",
      resourceType: "raw",
      format: "pdf",
      contentType: "application/pdf"
    });

    const verificationIssues = [];
    if (!uploadedFile) verificationIssues.push("metadata missing");
    else {
      if (!uploadedFile.provider || !uploadedFile.key) verificationIssues.push("provider/key missing");
      if (uploadedFile.format !== "pdf") verificationIssues.push("format mismatch: received " + JSON.stringify(uploadedFile.format));
      if (uploadedFile.bytes !== pdfBuffer.length) verificationIssues.push("bytes mismatch: received " + uploadedFile.bytes + ", expected " + pdfBuffer.length);
      if (uploadedFile.mimeType !== "application/pdf") verificationIssues.push("mimeType mismatch: received " + JSON.stringify(uploadedFile.mimeType));
    }
    if (verificationIssues.length) {
      throw new Error("Uploaded prescription PDF verification failed: " + verificationIssues.join("; "));
    }

    const previousFile = prescription.prescriptionFile &&
      prescription.prescriptionFile.provider &&
      prescription.prescriptionFile.key
      ? prescription.prescriptionFile.toObject()
      : null;

    prescription.prescriptionFile = {
      provider: uploadedFile.provider,
      key: uploadedFile.key,
      providerAssetId: uploadedFile.providerAssetId || "",
      resourceType: uploadedFile.resourceType || "raw",
      accessType: uploadedFile.accessType || "private",
      format: uploadedFile.format,
      bytes: uploadedFile.bytes,
      mimeType: uploadedFile.mimeType,
      checksumSha256,
      isVerified: true,
      verifiedAt: new Date(),
      uploadedAt: new Date()
    };

    await prescription.save();

    if (previousFile) {
      try {
        await storageService.deleteFile(previousFile);
      } catch (cleanupError) {
        console.error(
          "Previous prescription PDF cleanup failed:",
          cleanupError.message
        );
      }
    }

    return {
      alreadySaved: false,
      prescription
    };

  } catch (error) {
    if (uploadedFile && uploadedFile.provider && uploadedFile.key) {
      try {
        await storageService.deleteFile(uploadedFile);
      } catch (cleanupError) {
        console.error(
          "Failed prescription PDF cleanup:",
          cleanupError.message
        );
      }
    }

    throw error;
  }
};

module.exports = {
  savePrescriptionPdf
};
