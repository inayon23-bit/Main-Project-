const crypto = require("crypto");
const storageService = require("./storage/storageService");

const {
  compressImage,
  compressDocumentImage
} = require("./imageCompression");

const { compressPdf } = require("./pdfCompression");

const formatLegacyFile = (file) => {
  if (!file) return null;

  return {
    public_id: file.key,
    asset_id: file.providerAssetId || "",
    resource_type: file.resourceType || "raw",
    type: file.accessType || "authenticated",
    format: file.format || "",
    bytes: file.bytes || 0,
    provider: file.provider,
    key: file.key,
    mimeType: file.mimeType || "",
    checksumSha256: file.checksumSha256 || ""
  };
};

const uploadPrivateFile = async (fileBuffer, options = {}) => {
  if (!Buffer.isBuffer(fileBuffer) || fileBuffer.length === 0) {
    throw new Error("Invalid or empty file buffer");
  }

  const {
    folder = "pulse-telemedicine/private",
    resource_type = "auto",
    ...extraOptions
  } = options;

  const uploaded = await storageService.uploadFile(fileBuffer, {
    ...extraOptions,
    folder,
    resourceType: resource_type
  });

  return formatLegacyFile(uploaded);
};

const deletePrivateFile = async (file) => {
  if (!file) return;

  const storageReference =
    file.provider && file.key
      ? {
          provider: file.provider,
          key: file.key,
          providerAssetId: file.providerAssetId || file.asset_id || "",
          resourceType: file.resourceType || file.resource_type || "raw",
          accessType: file.accessType || file.type || "authenticated",
          format: file.format || "",
          bytes: file.bytes || 0,
          mimeType: file.mimeType || "",
          checksumSha256: file.checksumSha256 || ""
        }
      : {
          provider: "cloudinary",
          key: file.public_id,
          providerAssetId: file.asset_id || "",
          resourceType: file.resource_type || "raw",
          accessType: file.type || "authenticated",
          format: file.format || "",
          bytes: file.bytes || 0
        };

  if (!storageReference.key) return;

  return storageService.deleteFile(storageReference);
};

const uploadDocumentCopies = async (file, documentType) => {
  if (!file || !Buffer.isBuffer(file.buffer) || file.buffer.length === 0) {
    throw new Error("Document file is required");
  }

  if (!["nid", "bmdc"].includes(documentType)) {
    throw new Error("Invalid document type");
  }

  const folder = `pulse-telemedicine/private/${documentType}`;

  const original = await uploadPrivateFile(file.buffer, {
    folder: `${folder}/original`,
    resource_type: file.mimetype === "application/pdf" ? "raw" : "image",
    contentType: file.mimetype
  });

  let compressed = null;

  if (file.mimetype && file.mimetype.startsWith("image/")) {
    try {
      const result = await compressDocumentImage(file.buffer);

      if (
        Buffer.isBuffer(result.buffer) &&
        result.buffer.length > 0 &&
        result.buffer.length < file.buffer.length
      ) {
        compressed = await uploadPrivateFile(result.buffer, {
          folder: `${folder}/compressed`,
          resource_type: "image",
          format: "webp",
          contentType: "image/webp"
        });
      }
    } catch (error) {
      console.error(
        "Document compression failed. Original retained:",
        error.message
      );
    }
  }

  return { original, compressed };
};

const uploadVisitFile = async (file, options = {}) => {
  if (!file || !Buffer.isBuffer(file.buffer) || file.buffer.length === 0) {
    throw new Error("Patient file is required");
  }

  const allowedMimeTypes = [
    "image/jpeg",
    "image/png",
    "image/webp",
    "application/pdf"
  ];

  if (!allowedMimeTypes.includes(file.mimetype)) {
    throw new Error("Unsupported patient file type");
  }

  const fileCategory = options.fileCategory || "report";

  if (!["report", "prescription", "other"].includes(fileCategory)) {
    throw new Error("Invalid file category");
  }

  const isPdf = file.mimetype === "application/pdf";

  const result = isPdf
    ? await compressPdf(file.buffer)
    : await compressDocumentImage(file.buffer);

  if (
    !result ||
    !Buffer.isBuffer(result.buffer) ||
    result.buffer.length === 0 ||
    result.verified !== true
  ) {
    throw new Error("Patient file optimization or verification failed");
  }

  const optimizedMimeType = isPdf
    ? "application/pdf"
    : "image/webp";

  const checksumSha256 = crypto
    .createHash("sha256")
    .update(result.buffer)
    .digest("hex");

  const folder =
    `pulse-telemedicine/private/patient-visits/${options.visitId || "unassigned"}`;

  const uploaded = await storageService.uploadFile(result.buffer, {
    folder,
    resourceType: isPdf ? "raw" : "image",
    contentType: optimizedMimeType,
    ...(!isPdf ? { format: "webp" } : {})
  });

  if (
    !uploaded ||
    !uploaded.provider ||
    !uploaded.key ||
    uploaded.bytes !== result.buffer.length
  ) {
    if (uploaded && uploaded.provider && uploaded.key) {
      try {
        await storageService.deleteFile(uploaded);
      } catch (cleanupError) {
        console.error(
          "Invalid upload cleanup failed:",
          cleanupError.message
        );
      }
    }

    throw new Error("Stored patient file verification failed");
  }

  return {
    originalName: file.originalname || "patient-file",
    fileCategory,
    mimeType: optimizedMimeType,
    optimized: {
      provider: uploaded.provider,
      key: uploaded.key,
      providerAssetId: uploaded.providerAssetId || "",
      resourceType: uploaded.resourceType || (isPdf ? "raw" : "image"),
      accessType: uploaded.accessType || "authenticated",
      format: uploaded.format || "",
      bytes: uploaded.bytes,
      mimeType: optimizedMimeType,
      checksumSha256,
      isVerified: true,
      verifiedAt: new Date()
    },
    compressionStatus: "optimized"
  };
};

const uploadCompressedImage = async (fileBuffer, options = {}) => {
  const result = await compressImage(fileBuffer);

  if (!Buffer.isBuffer(result.buffer) || result.buffer.length === 0) {
    throw new Error("Image compression returned an invalid file");
  }

  const uploaded = await uploadPrivateFile(result.buffer, {
    folder: options.folder || "pulse-telemedicine/private/images",
    resource_type: "image",
    format: "webp",
    contentType: "image/webp"
  });

  return {
    ...uploaded,
    targetReached: result.targetReached
  };
};

module.exports = {
  uploadPrivateFile,
  deletePrivateFile,
  uploadDocumentCopies,
  uploadCompressedImage,
  uploadVisitFile
};
