
const express = require("express");
const router = express.Router();

const {
  submitMedicineSuggestion,
  getMedicines,
  addMedicine,
  getPendingMedicineSuggestions,
  reviewMedicineSuggestion
} = require("../controllers/medicineController");

const protect = require("../middleware/authMiddleware");
const allowRoles = require("../middleware/roleMiddleware");

// Doctor: Submit new medicine suggestion
router.post(
  "/suggest",
  protect,
  allowRoles("doctor"),
  submitMedicineSuggestion
);

// Doctor and Admin: View and search medicines
router.get(
  "/",
  protect,
  allowRoles("doctor", "admin"),
  getMedicines
);

// Admin: Add medicine directly
router.post(
  "/",
  protect,
  allowRoles("admin"),
  addMedicine
);

// Admin: View pending medicine suggestions
router.get(
  "/suggestions/pending",
  protect,
  allowRoles("admin"),
  getPendingMedicineSuggestions
);

// Admin: Approve or reject medicine suggestion
router.put(
  "/suggestions/:suggestionId/review",
  protect,
  allowRoles("admin"),
  reviewMedicineSuggestion
);

module.exports = router;
