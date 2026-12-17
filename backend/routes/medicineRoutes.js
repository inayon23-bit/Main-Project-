const express = require("express");
const router = express.Router();

const {
  submitMedicineSuggestion,
  getMedicines,
  addMedicine,
  getPendingMedicineSuggestions,
  reviewMedicineSuggestion,
  editMedicine,
  deactivateMedicine,
  reactivateMedicine
} = require("../controllers/medicineController");

const protect = require("../middleware/authMiddleware");
const allowRoles = require("../middleware/roleMiddleware");

router.post(
  "/suggest",
  protect,
  allowRoles("doctor"),
  submitMedicineSuggestion
);

router.get(
  "/",
  protect,
  allowRoles("doctor", "admin"),
  getMedicines
);

router.post(
  "/",
  protect,
  allowRoles("admin"),
  addMedicine
);

router.get(
  "/suggestions/pending",
  protect,
  allowRoles("admin"),
  getPendingMedicineSuggestions
);

router.put(
  "/suggestions/:suggestionId/review",
  protect,
  allowRoles("admin"),
  reviewMedicineSuggestion
);

router.put(
  "/:medicineId",
  protect,
  allowRoles("admin"),
  editMedicine
);

router.patch(
  "/:medicineId/deactivate",
  protect,
  allowRoles("admin"),
  deactivateMedicine
);

router.patch(
  "/:medicineId/reactivate",
  protect,
  allowRoles("admin"),
  reactivateMedicine
);

module.exports = router;
