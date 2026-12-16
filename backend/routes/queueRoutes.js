
const express = require("express");
const router = express.Router();

const {
  createQueueEntry,
  getWaitingList,
  updateQueueStatus
} = require("../controllers/queueController");

const protect = require("../middleware/authMiddleware");
const allowRoles = require("../middleware/roleMiddleware");

// Create a new queue entry and Visit record
router.post(
  "/",
  protect,
  allowRoles("hub", "admin"),
  createQueueEntry
);

// Get waiting list
router.get(
  "/",
  protect,
  allowRoles("hub", "doctor", "admin"),
  getWaitingList
);

// Update queue status
router.put(
  "/:queueId/status",
  protect,
  allowRoles("hub", "doctor", "admin"),
  updateQueueStatus
);

module.exports = router;
