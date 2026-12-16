
const express = require("express");
const router = express.Router();

const {
  getPatientVisitHistory
} = require("../controllers/visitController");

const protect = require("../middleware/authMiddleware");
const allowRoles = require("../middleware/roleMiddleware");

// Get complete patient visit history
router.get(
  "/patient/:patientId",
  protect,
  allowRoles("hub", "doctor"),
  getPatientVisitHistory
);

module.exports = router;
