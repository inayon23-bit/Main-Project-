
const express = require("express");
const router = express.Router();

const protect = require("../middleware/authMiddleware");
const allowRoles = require("../middleware/roleMiddleware");
const upload = require("../middleware/uploadMiddleware");

const { verifyFileTypes } = upload;

const {
  uploadVisitFiles,
  deleteVisitFile
} = require("../controllers/uploadController");

const {
  getVisitFileDownloadUrl
} = require("../controllers/fileAccessController");

// Hub: upload maximum 5 files at once
router.post(
  "/visits/:visitId/files",
  protect,
  allowRoles("hub"),
  upload.array("files", 5),
  verifyFileTypes,
  uploadVisitFiles
);

// Hub and assigned Doctor: access optimized patient files
router.get(
  "/visits/:visitId/files/:fileId",
  protect,
  allowRoles("hub", "doctor"),
  getVisitFileDownloadUrl
);

// Hub only: delete patient files
router.delete(
  "/visits/:visitId/files/:fileId",
  protect,
  allowRoles("hub"),
  deleteVisitFile
);

module.exports = router;
