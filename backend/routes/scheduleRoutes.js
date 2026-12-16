
const express = require("express");
const router = express.Router();

const {
  createSchedule,
  getDoctorSchedules,
  getHubSchedules
} = require("../controllers/scheduleController");

const protect = require("../middleware/authMiddleware");
const allowRoles = require("../middleware/roleMiddleware");

// Create Schedule
router.post("/", protect, allowRoles("admin"), createSchedule);

// Get Doctor Schedules
router.get("/doctor/:doctorId", protect, allowRoles("doctor", "admin", "hub"), getDoctorSchedules);

// Get Hub Schedules
router.get("/hub/:hubId", protect, allowRoles("hub", "admin", "doctor"), getHubSchedules);

module.exports = router;
