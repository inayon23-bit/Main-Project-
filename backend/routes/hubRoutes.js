const express = require("express");
const router = express.Router();

const {
  getHubProfile,
  updateHubProfile,
  getHubPrescriptions
} = require("../controllers/hubController");

const protect = require("../middleware/authMiddleware");
const allowRoles = require("../middleware/roleMiddleware");

// Hub: View own profile
router.get(
  "/profile",
  protect,
  allowRoles("hub"),
  getHubProfile
);

// Hub: Update own profile
router.put(
  "/profile",
  protect,
  allowRoles("hub"),
  updateHubProfile
);

// Hub: View prescriptions belonging to own Hub
router.get(
  "/prescriptions",
  protect,
  allowRoles("hub"),
  getHubPrescriptions
);

module.exports = router;
