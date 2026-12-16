
const sharp = require("sharp");

const MAX_INPUT_PIXELS = 40_000_000;
const ALLOWED_FORMATS = ["jpeg", "png", "webp"];

const createImageProcessor = (fileBuffer) => {
  if (!Buffer.isBuffer(fileBuffer) || fileBuffer.length === 0) {
    throw new Error("Invalid or empty image file");
  }

  return sharp(fileBuffer, {
    limitInputPixels: MAX_INPUT_PIXELS
  });
};

// Optimize patient documents without reducing their resolution
const compressDocumentImage = async (fileBuffer) => {
  const inputMetadata =
    await createImageProcessor(fileBuffer).metadata();

  if (
    !inputMetadata.format ||
    !ALLOWED_FORMATS.includes(inputMetadata.format) ||
    !inputMetadata.width ||
    !inputMetadata.height
  ) {
    throw new Error("Unsupported or invalid document image");
  }

  // Rotate according to image orientation and preserve dimensions
  const resultBuffer = await createImageProcessor(fileBuffer)
    .rotate()
    .webp({
      quality: 95,
      effort: 6
    })
    .toBuffer();

  if (!Buffer.isBuffer(resultBuffer) || resultBuffer.length === 0) {
    throw new Error("Document optimization produced an empty file");
  }

  // Verify that the optimized file can be decoded
  const outputMetadata =
    await createImageProcessor(resultBuffer).metadata();

  if (
    outputMetadata.format !== "webp" ||
    !outputMetadata.width ||
    !outputMetadata.height
  ) {
    throw new Error("Optimized document verification failed");
  }

  const expectedWidth =
    inputMetadata.orientation >= 5 &&
    inputMetadata.orientation <= 8
      ? inputMetadata.height
      : inputMetadata.width;

  const expectedHeight =
    inputMetadata.orientation >= 5 &&
    inputMetadata.orientation <= 8
      ? inputMetadata.width
      : inputMetadata.height;

  if (
    outputMetadata.width !== expectedWidth ||
    outputMetadata.height !== expectedHeight
  ) {
    throw new Error("Optimized document dimensions do not match");
  }

  return {
    buffer: resultBuffer,
    mimetype: "image/webp",
    filename: "optimized-document.webp",
    size: resultBuffer.length,
    verified: true,
    width: outputMetadata.width,
    height: outputMetadata.height
  };
};

// General image compression
const compressImage = async (fileBuffer) => {
  const metadata = await createImageProcessor(fileBuffer).metadata();

  if (
    !metadata.format ||
    !ALLOWED_FORMATS.includes(metadata.format) ||
    !metadata.width ||
    !metadata.height
  ) {
    throw new Error("Unsupported or invalid image");
  }

  const result = await createImageProcessor(fileBuffer)
    .rotate()
    .resize({
      width: 2000,
      withoutEnlargement: true
    })
    .webp({
      quality: 85,
      effort: 5
    })
    .toBuffer();

  if (!Buffer.isBuffer(result) || result.length === 0) {
    throw new Error("Image compression returned an invalid file");
  }

  return {
    buffer: result,
    mimetype: "image/webp",
    filename: "compressed-image.webp",
    size: result.length,
    targetReached: false
  };
};

module.exports = {
  compressImage,
  compressDocumentImage
};
