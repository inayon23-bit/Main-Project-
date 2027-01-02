const express = require("express");
const router = express.Router();

const {
  getSiteContact,
  updateSiteContact
} = require("../controllers/siteContactController");

const protect = require("../middleware/authMiddleware");
const allowRoles = require("../middleware/roleMiddleware");

router.get("/", getSiteContact);
router.put("/", protect, allowRoles("admin"), updateSiteContact);

module.exports = router;
