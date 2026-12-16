const crypto = require("crypto");

const {
  S3Client,
  PutObjectCommand,
  DeleteObjectCommand,
  GetObjectCommand
} = require("@aws-sdk/client-s3");

const { getSignedUrl } = require("@aws-sdk/s3-request-presigner");

let s3Client = null;

const getB2Config = () => {
  const region = process.env.B2_REGION;
  const bucket = process.env.B2_BUCKET;
  const accessKeyId = process.env.B2_KEY_ID;
  const secretAccessKey = process.env.B2_APPLICATION_KEY;

  const endpoint =
    process.env.B2_S3_ENDPOINT ||
    (region ? `https://s3.${region}.backblazeb2.com` : "");

  if (!region || !bucket || !accessKeyId || !secretAccessKey || !endpoint) {
    throw new Error("Backblaze B2 configuration is incomplete");
  }

  let endpointUrl;

  try {
    endpointUrl = new URL(endpoint);
  } catch {
    throw new Error("Invalid Backblaze B2 S3 endpoint");
  }

  const expectedHost = `s3.${region}.backblazeb2.com`;

  if (
    endpointUrl.protocol !== "https:" ||
    endpointUrl.hostname !== expectedHost ||
    endpointUrl.port ||
    endpointUrl.username ||
    endpointUrl.password ||
    (endpointUrl.pathname !== "/" && endpointUrl.pathname !== "") ||
    endpointUrl.search ||
    endpointUrl.hash
  ) {
    throw new Error("Invalid Backblaze B2 S3 endpoint");
  }

  return {
    region,
    bucket,
    endpoint,
    accessKeyId,
    secretAccessKey
  };
};

const getS3Client = () => {
  if (s3Client) return s3Client;

  const config = getB2Config();

  s3Client = new S3Client({
    region: config.region,
    endpoint: config.endpoint,
    forcePathStyle: true,
    maxAttempts: 3,
    credentials: {
      accessKeyId: config.accessKeyId,
      secretAccessKey: config.secretAccessKey
    }
  });

  return s3Client;
};

const getFileExtension = (format, contentType) => {
  const knownTypes = {
    "application/pdf": "pdf",
    "image/jpeg": "jpg",
    "image/png": "png",
    "image/webp": "webp"
  };

  const extension = format
    ? String(format).replace(/^\./, "").toLowerCase()
    : knownTypes[contentType] || "bin";

  if (!/^[a-z0-9]{1,10}$/.test(extension)) {
    throw new Error("Invalid file extension");
  }

  return extension;
};

const sanitizeFolder = (folder) => {
  const parts = String(folder || "pulse-telemedicine/private")
    .replace(/\\/g, "/")
    .split("/")
    .filter((part) =>
      part &&
      part !== "." &&
      part !== ".." &&
      /^[a-zA-Z0-9._-]+$/.test(part)
    );

  return parts.join("/");
};

const upload = async (fileBuffer, options = {}) => {
  if (!Buffer.isBuffer(fileBuffer) || fileBuffer.length === 0) {
    throw new Error("Invalid or empty file buffer");
  }

  const config = getB2Config();
  const client = getS3Client();

  const contentType =
    options.contentType ||
    (options.format === "webp"
      ? "image/webp"
      : options.format === "pdf"
        ? "application/pdf"
        : "application/octet-stream");

  const format = getFileExtension(options.format, contentType);
  const folder = sanitizeFolder(options.folder);
  const fileName = `${crypto.randomUUID()}.${format}`;
  const key = folder ? `${folder}/${fileName}` : fileName;

  const checksumSha256 = crypto
    .createHash("sha256")
    .update(fileBuffer)
    .digest("hex");

  await client.send(
    new PutObjectCommand({
      Bucket: config.bucket,
      Key: key,
      Body: fileBuffer,
      ContentLength: fileBuffer.length,
      ContentType: contentType,
      Metadata: { checksumsha256: checksumSha256 }
    })
  );

  return {
    provider: "backblaze",
    key,
    providerAssetId: "",
    resourceType: options.resourceType || "raw",
    accessType: "private",
    format,
    bytes: fileBuffer.length,
    mimeType: contentType,
    checksumSha256
  };
};

const remove = async (file) => {
  if (!file || file.provider !== "backblaze" || !file.key) {
    throw new Error("Invalid Backblaze file reference");
  }

  const config = getB2Config();
  const client = getS3Client();

  await client.send(
    new DeleteObjectCommand({
      Bucket: config.bucket,
      Key: file.key
    })
  );

  return {
    result: "ok",
    provider: "backblaze",
    key: file.key
  };
};

const createTemporaryAccessUrl = async (file, expiresInSeconds = 300) => {
  if (!file || file.provider !== "backblaze" || !file.key) {
    throw new Error("Invalid Backblaze file reference");
  }

  if (
    !Number.isInteger(expiresInSeconds) ||
    expiresInSeconds < 1 ||
    expiresInSeconds > 3600
  ) {
    throw new Error("Invalid temporary URL expiry");
  }

  const config = getB2Config();
  const client = getS3Client();

  const command = new GetObjectCommand({
    Bucket: config.bucket,
    Key: file.key,
    ...(file.mimeType
      ? { ResponseContentType: file.mimeType }
      : {}),
    ResponseContentDisposition: "inline",
    ResponseCacheControl: "private, no-store"
  });

  const url = await getSignedUrl(client, command, {
    expiresIn: expiresInSeconds
  });

  return {
    url,
    expiresAt: Math.floor(Date.now() / 1000) + expiresInSeconds
  };
};

module.exports = {
  upload,
  remove,
  createTemporaryAccessUrl
};
