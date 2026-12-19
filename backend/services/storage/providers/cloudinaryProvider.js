const cloudinary = require("../../../config/cloudinary");

const upload = async (fileBuffer, options = {}) => {
  if (!Buffer.isBuffer(fileBuffer) || fileBuffer.length === 0) {
    throw new Error("Invalid or empty file buffer");
  }

  const {
    folder = "pulse-telemedicine/private",
    resourceType = "auto",
    format,
    contentType,
    ...extraOptions
  } = options;

  return new Promise((resolve, reject) => {
    const uploadStream = cloudinary.uploader.upload_stream(
      {
        ...extraOptions,
        folder,
        resource_type: resourceType,
        type: "authenticated",
        ...(format ? { format } : {})
      },
      (error, result) => {
        if (error) return reject(error);

        if (!result || !result.public_id) {
          return reject(
            new Error("Cloudinary returned invalid upload metadata")
          );
        }

        resolve({
          provider: "cloudinary",
          key: result.public_id,
          providerAssetId: result.asset_id || "",
          resourceType: result.resource_type || resourceType,
          accessType: result.type || "authenticated",
          format: result.format || format || "",
          bytes: result.bytes || 0,
          mimeType: contentType || ""
        });
      }
    );

    uploadStream.end(fileBuffer);
  });
};

const remove = async (file) => {
  if (!file || file.provider !== "cloudinary" || !file.key) {
    throw new Error("Invalid Cloudinary file reference");
  }

  const result = await cloudinary.uploader.destroy(file.key, {
    resource_type: file.resourceType || "raw",
    type: file.accessType || "authenticated",
    invalidate: true
  });

  if (!result || !["ok", "not found"].includes(result.result)) {
    throw new Error("Cloudinary file deletion was not confirmed");
  }

  return result;
};

const createTemporaryAccessUrl = (file, expiresInSeconds = 300) => {
  const fileFormat =
    file?.format ||
    (file?.mimeType === "application/pdf" ? "pdf" : "");

  if (
    !file ||
    file.provider !== "cloudinary" ||
    !file.key ||
    !fileFormat
  ) {
    throw new Error("Invalid Cloudinary file reference");
  }

  if (
    !Number.isInteger(expiresInSeconds) ||
    expiresInSeconds < 1 ||
    expiresInSeconds > 3600
  ) {
    throw new Error("Invalid temporary URL expiry");
  }

  const expiresAt = Math.floor(Date.now() / 1000) + expiresInSeconds;

  const url = cloudinary.utils.private_download_url(
    file.key,
    fileFormat,
    {
      resource_type: file.resourceType || "raw",
      type: file.accessType || "authenticated",
      expires_at: expiresAt,
      attachment: false
    }
  );

  return { url, expiresAt };
};

module.exports = {
  upload,
  remove,
  createTemporaryAccessUrl
};
