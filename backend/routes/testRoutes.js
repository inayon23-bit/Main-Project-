
const express = require("express");
const router = express.Router();

const protect = require("../middleware/authMiddleware");
const allowRoles = require("../middleware/roleMiddleware");

const {
  submitTestSuggestion,
  getTests,
  addTest,
  getPendingTestSuggestions,
  reviewTestSuggestion
} = require("../controllers/testController");

// Doctor নতুন Test-এর প্রস্তাব পাঠাবেন
router.post(
  "/suggestions",
  protect,
  allowRoles("doctor"),
  submitTestSuggestion
);

// Admin এবং Doctor Test-এর তালিকা দেখবেন
router.get(
  "/",
  protect,
  allowRoles("admin", "doctor"),
  getTests
);

// Admin সরাসরি নতুন Test যোগ করবেন
router.post(
  "/",
  protect,
  allowRoles("admin"),
  addTest
);

// Admin Pending Test Suggestions দেখবেন
router.get(
  "/suggestions/pending",
  protect,
  allowRoles("admin"),
  getPendingTestSuggestions
);

// Admin Test Suggestion Approve অথবা Reject করবেন
router.patch(
  "/suggestions/:suggestionId",
  protect,
  allowRoles("admin"),
  reviewTestSuggestion
);

module.exports = router;
