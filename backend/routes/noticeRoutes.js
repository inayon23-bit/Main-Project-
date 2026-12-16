
const express = require("express");
const router = express.Router();

const {
  getPublishedNotices,
  getAllNotices,
  createNotice,
  updateNotice,
  deleteNotice,
} = require("../controllers/noticeController");

const protect = require("../middleware/authMiddleware");
const allowRoles = require("../middleware/roleMiddleware");

// Public: Get all published notices
router.get("/published", getPublishedNotices);

// Admin: Get all notices
router.get("/", protect, allowRoles("admin"), getAllNotices);

// Admin: Create a new notice
router.post("/", protect, allowRoles("admin"), createNotice);

// Admin: Update a notice
router.put("/:id", protect, allowRoles("admin"), updateNotice);

// Admin: Delete a notice
router.delete("/:id", protect, allowRoles("admin"), deleteNotice);

module.exports = router;
