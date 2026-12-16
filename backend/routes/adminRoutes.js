const express = require("express");
const router = express.Router();

const {
getDashboardStats,
getPendingDoctors,
reviewDoctorApplication,
createHub,
getAllHubs,
updateHub,
resetHubPassword,
toggleHubStatus
} = require("../controllers/adminController");

const protect = require("../middleware/authMiddleware");
const allowRoles = require("../middleware/roleMiddleware");

router.get("/dashboard", protect, allowRoles("admin"), getDashboardStats);

router.get("/doctors/pending", protect, allowRoles("admin"), getPendingDoctors);

router.put("/doctors/:doctorId/review", protect, allowRoles("admin"), reviewDoctorApplication);

router.post("/hubs", protect, allowRoles("admin"), createHub);

router.get("/hubs", protect, allowRoles("admin"), getAllHubs);

router.put("/hubs/:hubId", protect, allowRoles("admin"), updateHub);

router.put("/hubs/:hubId/reset-password", protect, allowRoles("admin"), resetHubPassword);

// Activate or Deactivate Hub
router.put("/hubs/:hubId/status", protect, allowRoles("admin"), toggleHubStatus);

module.exports = router;
