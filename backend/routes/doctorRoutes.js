const express = require("express");
const router = express.Router();

const {
  getDoctorProfile,
  updateDoctorProfile,
  uploadDoctorSignature,
  changeDoctorPassword
} = require("../controllers/doctorController");

const protect = require("../middleware/authMiddleware");
const allowRoles = require("../middleware/roleMiddleware");
const upload = require("../middleware/uploadMiddleware");
const { verifyFileTypes } = require("../middleware/uploadMiddleware");

router.get("/profile", protect, allowRoles("doctor"), getDoctorProfile);

router.put("/profile", protect, allowRoles("doctor"), updateDoctorProfile);

router.put(
  "/profile/signature",
  protect,
  allowRoles("doctor"),
  upload.single("signature"),
  verifyFileTypes,
  uploadDoctorSignature
);

router.put("/change-password", protect, allowRoles("doctor"), changeDoctorPassword);

module.exports = router;
