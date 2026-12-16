const express = require("express");
const router = express.Router();
const { createPrescription, getPatientPrescriptions } = require("../controllers/prescriptionController");
const { generatePrescriptionPdf, getPrescriptionPdfDownloadUrl } = require("../controllers/prescriptionFileController");
const protect = require("../middleware/authMiddleware");
const allowRoles = require("../middleware/roleMiddleware");

router.post("/", protect, allowRoles("doctor"), createPrescription);
router.get("/patient/:patientId", protect, allowRoles("hub", "doctor"), getPatientPrescriptions);
router.post("/:prescriptionId/pdf", protect, allowRoles("doctor"), generatePrescriptionPdf);
router.get("/:prescriptionId/pdf", protect, allowRoles("hub", "doctor"), getPrescriptionPdfDownloadUrl);

module.exports = router;
