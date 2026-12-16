const crypto = require("crypto");
const storageService = require("./storage/storageService");
const { compressDocumentImage } = require("./imageCompression");

const uploadDoctorSignatureImage = async (file) => {
  if (
    !file ||
    !Buffer.isBuffer(file.buffer) ||
    file.buffer.length === 0
  ) {
    throw new Error("Signature image is required");
  }

  if (!["image/jpeg", "image/png"].includes(file.mimetype)) {
    throw new Error("Only JPG and PNG signature images are allowed");
  }

  const optimized = await compressDocumentImage(file.buffer);

  if (
    !optimized ||
    !Buffer.isBuffer(optimized.buffer) ||
    optimized.verified !== true ||
    optimized.mimetype !== "image/webp"
  ) {
    throw new Error("Signature image optimization failed");
  }

  const checksumSha256 = crypto
    .createHash("sha256")
    .update(optimized.buffer)
    .digest("hex");

  const uploaded = await storageService.uploadFile(
    optimized.buffer,
    {
      folder: "pulse-telemedicine/private/doctor-signatures",
      resourceType: "image",
      format: "webp",
      contentType: "image/webp"
    }
  );

  if (
    !uploaded ||
    !uploaded.provider ||
    !uploaded.key ||
    uploaded.bytes !== optimized.buffer.length
  ) {
    if (uploaded && uploaded.provider && uploaded.key) {
      try {
        await storageService.deleteFile(uploaded);
      } catch (cleanupError) {
        console.error(
          "Invalid signature upload cleanup failed:",
          cleanupError.message
        );
      }
    }

    throw new Error("Signature storage verification failed");
  }

  return {
    provider: uploaded.provider,
    key: uploaded.key,
    providerAssetId: uploaded.providerAssetId || "",
    resourceType: uploaded.resourceType || "image",
    accessType: uploaded.accessType || "private",
    format: uploaded.format || "webp",
    bytes: uploaded.bytes,
    mimeType: uploaded.mimeType || "image/webp",
    checksumSha256
  };
};

module.exports = {
  uploadDoctorSignatureImage
};
