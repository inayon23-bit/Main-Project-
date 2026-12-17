const express = require("express");
const router = express.Router();

const protect = require("../middleware/authMiddleware");
const allowRoles = require("../middleware/roleMiddleware");

const {
  submitTestSuggestion,
  getTests,
  addTest,
  getPendingTestSuggestions,
  reviewTestSuggestion,
  editTest,
  deactivateTest,
  reactivateTest
} = require("../controllers/testController");

router.post(
  "/suggestions",
  protect,
  allowRoles("doctor"),
  submitTestSuggestion
);

router.get(
  "/",
  protect,
  allowRoles("admin", "doctor"),
  getTests
);

router.post(
  "/",
  protect,
  allowRoles("admin"),
  addTest
);

router.get(
  "/suggestions/pending",
  protect,
  allowRoles("admin"),
  getPendingTestSuggestions
);

router.patch(
  "/suggestions/:suggestionId",
  protect,
  allowRoles("admin"),
  reviewTestSuggestion
);

router.put(
  "/:testId",
  protect,
  allowRoles("admin"),
  editTest
);

router.patch(
  "/:testId/deactivate",
  protect,
  allowRoles("admin"),
  deactivateTest
);

router.patch(
  "/:testId/reactivate",
  protect,
  allowRoles("admin"),
  reactivateTest
);

module.exports = router;
