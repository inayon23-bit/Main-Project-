const cloudinaryProvider = require("./providers/cloudinaryProvider");
const backblazeProvider = require("./providers/backblazeProvider");

// Registered storage providers.
const providers = {
  cloudinary: cloudinaryProvider,
  backblaze: backblazeProvider
};

// Select the active storage provider.
const getActiveProvider = () => {
  const providerName = (
    process.env.STORAGE_PROVIDER || "cloudinary"
  ).trim().toLowerCase();

  const provider = providers[providerName];

  if (!provider) {
    throw new Error(
      `Storage provider "${providerName}" is not configured`
    );
  }

  return {
    name: providerName,
    adapter: provider
  };
};

// Upload a file through the active provider.
const uploadFile = async (fileBuffer, options = {}) => {
  const { name, adapter } = getActiveProvider();

  const uploadedFile = await adapter.upload(fileBuffer, options);

  if (
    !uploadedFile ||
    uploadedFile.provider !== name ||
    !uploadedFile.key
  ) {
    throw new Error("Storage provider returned invalid file metadata");
  }

  return uploadedFile;
};

// Delete a file using its original provider.
const deleteFile = async (file) => {
  if (!file || !file.provider || !file.key) {
    throw new Error("Invalid storage file reference");
  }

  const provider = providers[file.provider];

  if (!provider) {
    throw new Error(
      `Storage provider "${file.provider}" is not configured`
    );
  }

  return provider.remove(file);
};

// Generate a temporary access URL using the file's provider.
const createTemporaryAccessUrl = async (
  file,
  expiresInSeconds = 300
) => {
  if (!file || !file.provider || !file.key) {
    throw new Error("Invalid storage file reference");
  }

  const provider = providers[file.provider];

  if (!provider) {
    throw new Error(
      `Storage provider "${file.provider}" is not configured`
    );
  }

  return provider.createTemporaryAccessUrl(
    file,
    expiresInSeconds
  );
};

module.exports = {
  uploadFile,
  deleteFile,
  createTemporaryAccessUrl,
  getActiveProvider
};
