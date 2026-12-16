
const multer = require("multer");

const allowedMimeTypes = [
  "image/jpeg",
  "image/png",
  "image/webp",
  "application/pdf"
];

const MAX_FILE_SIZE = 10 * 1024 * 1024;
const MAX_PDF_SIZE = 5 * 1024 * 1024;

const storage = multer.memoryStorage();

const fileFilter = (req, file, callback) => {
  if (!allowedMimeTypes.includes(file.mimetype)) {
    return callback(
      new Error("Only JPG, PNG, WEBP and PDF files are allowed")
    );
  }

  callback(null, true);
};

const upload = multer({
  storage,
  fileFilter,
  limits: {
    fileSize: MAX_FILE_SIZE,
    files: 10
  }
});

const wrapUploadMethod = (methodName) => {
  const originalMethod = upload[methodName].bind(upload);

  upload[methodName] = (...args) => {
    const middleware = originalMethod(...args);

    return (req, res, next) => {
      middleware(req, res, (error) => {
        if (!error) {
          return next();
        }

        if (res.headersSent) {
          return next(error);
        }

        if (
          error instanceof multer.MulterError &&
          error.code === "LIMIT_FILE_SIZE"
        ) {
          return res.status(413).json({
            success: false,
            message: "File is too large. Maximum allowed size is 10 MB per file."
          });
        }

        if (error instanceof multer.MulterError) {
          return res.status(400).json({
            success: false,
            message: error.message || "Invalid file upload"
          });
        }

        return res.status(400).json({
          success: false,
          message: error.message || "File upload failed"
        });
      });
    };
  };
};

wrapUploadMethod("array");
wrapUploadMethod("fields");
wrapUploadMethod("single");

const detectFileType = async (buffer) => {
  const { fileTypeFromBuffer } = await import("file-type");
  return fileTypeFromBuffer(buffer);
};

const verifyFileTypes = async (req, res, next) => {
  try {
    let files = [];

    if (Array.isArray(req.files)) {
      files = req.files;
    } else if (req.files && typeof req.files === "object") {
      files = Object.values(req.files).flat();
    }

    if (req.file) {
      files.push(req.file);
    }

    for (const file of files) {
      if (!Buffer.isBuffer(file.buffer)) {
        return res.status(400).json({
          success: false,
          message: "Invalid uploaded file data"
        });
      }

      // PDF-এর জন্য আলাদা ৫ MB সীমা
      if (
        file.mimetype === "application/pdf" &&
        file.size > MAX_PDF_SIZE
      ) {
        return res.status(413).json({
          success: false,
          message: "PDF file is too large. Maximum allowed PDF size is 5 MB."
        });
      }

      let detectedMime;

      if (
        file.mimetype === "application/pdf" &&
        file.buffer.subarray(0, 5).toString() === "%PDF-"
      ) {
        detectedMime = "application/pdf";
      } else {
        const detected = await detectFileType(file.buffer);
        detectedMime = detected?.mime || null;
      }

      if (
        !detectedMime ||
        detectedMime !== file.mimetype ||
        !allowedMimeTypes.includes(detectedMime)
      ) {
        return res.status(400).json({
          success: false,
          message: "File content does not match its file type"
        });
      }
    }

    next();

  } catch (error) {
    console.error("File verification error:", error.message);

    return res.status(400).json({
      success: false,
      message: "Unable to verify uploaded file"
    });
  }
};

module.exports = upload;
module.exports.verifyFileTypes = verifyFileTypes;
