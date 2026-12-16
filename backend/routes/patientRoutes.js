const express = require("express");
const router = express.Router();

const {
  createPatient,
  getPatients,
  getPatientById,
  updatePatient
} = require("../controllers/patientController");

const protect = require("../middleware/authMiddleware");
const allowRoles = require("../middleware/roleMiddleware");

// Register Patient
router.post(
  "/",
  protect,
  allowRoles("hub"),
  createPatient
);

// Patient List + Search + Pagination
router.get(
  "/",
  protect,
  allowRoles("hub", "doctor", "admin"),
  getPatients
);

// Get Patient by Patient ID
router.get(
  "/:patientId",
  protect,
  allowRoles("hub", "doctor", "admin"),
  getPatientById
);

// Update Patient
router.put(
  "/:patientId",
  protect,
  allowRoles("hub", "admin"),
  updatePatient
);

module.exports = router;