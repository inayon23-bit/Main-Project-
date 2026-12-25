const mongoose = require("mongoose");

const Prescription = require("../models/Prescription");
const Patient = require("../models/Patient");
const Doctor = require("../models/Doctor");
const Hub = require("../models/Hub");
const Visit = require("../models/Visit");
const Queue = require("../models/Queue");
const MasterSuggestion = require("../models/MasterSuggestion");
const Test = require("../models/Test");
const { savePrescriptionPdf } = require("../services/prescriptionFileService");

const createHttpError = (statusCode, message) => {
  const error = new Error(message);
  error.statusCode = statusCode;
  return error;
};

const isString = value => typeof value === "string";

const medicineForms = [
  "tablet",
  "capsule",
  "syrup",
  "cream",
  "lotion",
  "shampoo",
  "injection",
  "other"
];

const mealTimings = [
  "before-meal",
  "after-meal",
  "not-applicable"
];

const createPrescription = async (req, res) => {
  let session;

  try {
    if (!req.user || req.user.role !== "doctor") {
      return res.status(403).json({
        success: false,
        message: "Only doctors can create prescriptions"
      });
    }

    const {
      patientId,
      visitId,
      visitType,
      chiefComplaint,
      investigations,
      medicines,
      doctorAdvice,
      followUpDays
    } = req.body || {};

    if (
      !patientId ||
      !visitId ||
      !mongoose.Types.ObjectId.isValid(patientId) ||
      !mongoose.Types.ObjectId.isValid(visitId) ||
      !["new", "follow-up"].includes(visitType)
    ) {
      return res.status(400).json({
        success: false,
        message: "Valid Patient ID, Visit ID and visit type are required"
      });
    }

    if (!Array.isArray(medicines) || medicines.length > 50) {
      return res.status(400).json({
        success: false,
        message: "Medicines must be a list containing at most 50 items"
      });
    }

    if (
      chiefComplaint !== undefined &&
      (!isString(chiefComplaint) || chiefComplaint.length > 2000)
    ) {
      return res.status(400).json({
        success: false,
        message: "Invalid chief complaint"
      });
    }

    if (
      investigations !== undefined &&
      (
        !Array.isArray(investigations) ||
        investigations.length > 30 ||
        investigations.some(item => !isString(item) || item.length > 160)
      )
    ) {
      return res.status(400).json({
        success: false,
        message: "Investigations must be a list of text items"
      });
    }

    if (
      doctorAdvice !== undefined &&
      (!isString(doctorAdvice) || doctorAdvice.length > 5000)
    ) {
      return res.status(400).json({
        success: false,
        message: "Invalid doctor advice"
      });
    }

    let validatedFollowUpDays = null;

    if (
      followUpDays !== undefined &&
      followUpDays !== null &&
      followUpDays !== ""
    ) {
      validatedFollowUpDays = Number(followUpDays);

      if (
        !Number.isInteger(validatedFollowUpDays) ||
        validatedFollowUpDays < 1 ||
        validatedFollowUpDays > 365
      ) {
        return res.status(400).json({
          success: false,
          message: "Follow-up days must be between 1 and 365"
        });
      }
    }

    const normalizedMedicines = [];

    for (const medicine of medicines) {
      if (
        !medicine ||
        typeof medicine !== "object" ||
        Array.isArray(medicine) ||
        !isString(medicine.name) ||
        !medicine.name.trim() ||
        medicine.name.length > 120
      ) {
        return res.status(400).json({
          success: false,
          message: "Every medicine must have a valid name"
        });
      }

      const textFieldLimits = {
        genericName: 160,
        strength: 80,
        dosage: 80,
        duration: 80,
        instruction: 500,
        usageInstruction: 500
      };

      for (const [field, maxLength] of Object.entries(textFieldLimits)) {
        if (
          medicine[field] !== undefined &&
          (!isString(medicine[field]) || medicine[field].length > maxLength)
        ) {
          return res.status(400).json({
            success: false,
            message: `Invalid medicine field: ${field}`
          });
        }
      }

      if (medicine.isNew === true) {
        for (const field of ["dosageOptions", "mealInstructions"]) {
          const values = medicine[field];

          if (
            values !== undefined &&
            values !== null &&
            (
              !Array.isArray(values) ||
              values.length > 30 ||
              values.some(item =>
                !isString(item) || !item.trim() || item.length > 80
              )
            )
          ) {
            return res.status(400).json({
              success: false,
              message: `Invalid medicine suggestion field: ${field}`
            });
          }
        }
      }

      const dosageForm = medicine.dosageForm || "other";

      if (!medicineForms.includes(dosageForm)) {
        return res.status(400).json({
          success: false,
          message: "Invalid medicine dosage form"
        });
      }

      const isOral = [
        "tablet",
        "capsule",
        "syrup"
      ].includes(dosageForm);

      const mealTiming = isOral
        ? (medicine.mealTiming || "not-applicable")
        : "not-applicable";

      if (!mealTimings.includes(mealTiming)) {
        return res.status(400).json({
          success: false,
          message: "Invalid medicine meal timing"
        });
      }

      normalizedMedicines.push({
        name: medicine.name.trim(),
        genericName: (medicine.genericName || "").trim(),
        strength: (medicine.strength || "").trim(),
        dosageForm,
        dosage: isOral ? (medicine.dosage || "").trim() : "",
        mealTiming,
        usageInstruction: isOral
          ? ""
          : (medicine.usageInstruction || "").trim(),
        duration: (medicine.duration || "").trim(),
        instruction: (medicine.instruction || "").trim()
      });
    }

    const doctorId = req.user.id || req.user._id;

    if (!mongoose.Types.ObjectId.isValid(doctorId)) {
      return res.status(401).json({
        success: false,
        message: "Invalid doctor account"
      });
    }

    let savedPrescription = null;

    session = await mongoose.startSession();

    await session.withTransaction(async () => {
      const patient = await Patient.findById(patientId)
        .select("patientId name age hub")
        .session(session);

      if (!patient) {
        throw createHttpError(404, "Patient not found");
      }

      const doctor = await Doctor.findById(doctorId)
        .select(
          "name degree bmdcNumber signature signatureFile prescriptionNameplate approvalStatus isActive assignedHubs"
        )
        .session(session);

      if (
        !doctor ||
        doctor.approvalStatus !== "approved" ||
        !doctor.isActive
      ) {
        throw createHttpError(
          403,
          "Doctor account is not approved or active"
        );
      }

      const assignedHubs = (doctor.assignedHubs || [])
        .map(id => String(id));

      if (!assignedHubs.includes(String(patient.hub))) {
        throw createHttpError(
          403,
          "You are not assigned to this patient's hub"
        );
      }

      const hub = await Hub.findById(patient.hub)
        .select("name address contactNumber isActive")
        .session(session);

      if (!hub || !hub.isActive) {
        throw createHttpError(
          403,
          "Patient's Hub is not active"
        );
      }

      const visit = await Visit.findOne({
        _id: visitId,
        patient: patient._id,
        doctor: doctor._id,
        hub: patient.hub,
        visitType,
        status: { $in: ["waiting", "in-progress"] },
        prescription: null
      }).session(session);

      if (!visit) {
        throw createHttpError(
          404,
          "Valid open Visit not found or it is already closed"
        );
      }

      const queue = await Queue.findOne({
        _id: visit.queue,
        patient: patient._id,
        doctor: doctor._id,
        hub: patient.hub,
        visit: visit._id,
        visitType,
        status: { $in: ["waiting", "in-progress"] },
        prescription: null
      }).session(session);

      if (!queue) {
        throw createHttpError(
          409,
          "Queue and Visit information do not match"
        );
      }

      const nameplate = doctor.prescriptionNameplate || {};
      const visitVitals = visit.vitals || {};

      const patientSnapshot = {
        patientId: patient.patientId,
        name: patient.name,
        age: patient.age,
        gender: patient.gender || "",
        vitals: {
          bloodPressure: visitVitals.bloodPressure || "",
          bp: visitVitals.bp || "",
          pulseRate: visitVitals.pulseRate || "",
          diabetes: visitVitals.diabetes || ""
        }
      };

      const doctorSnapshot = {
        displayName: nameplate.displayName || doctor.name || "",
        qualifications: nameplate.qualifications || doctor.degree || "",
        specialist: nameplate.specialist || "",
        institution: nameplate.institution || "",
        bmdcNumber: doctor.bmdcNumber || "",
        signature: doctor.signature || "",
        signatureFile: doctor.signatureFile ? doctor.signatureFile.toObject() : null,
      };

      const hubSnapshot = {
        name: hub.name || "",
        address: hub.address || "",
        contactNumber: hub.contactNumber || ""
      };

      const finalChiefComplaint = (
        chiefComplaint !== undefined
          ? chiefComplaint
          : (visit.chiefComplaint || "")
      ).trim();

      let followUpDate = null;

      if (validatedFollowUpDays !== null) {
        const baseDate = new Date(visit.visitDate || Date.now());

        followUpDate = new Date(
          baseDate.getTime() +
          validatedFollowUpDays * 24 * 60 * 60 * 1000
        );
      }

      const prescriptions = await Prescription.create(
        [
          {
            patient: patient._id,
            doctor: doctor._id,
            hub: patient.hub,
            visit: visit._id,
            patientSnapshot,
            doctorSnapshot,
            hubSnapshot,
            visitType,
            chiefComplaint: finalChiefComplaint,
            investigations: investigations || [],
            medicines: normalizedMedicines,
            doctorAdvice: (doctorAdvice || "").trim(),
            followUpDays: validatedFollowUpDays,
            followUpDate,
            status: "completed",
            visitDate: visit.visitDate || new Date()
          }
        ],
        { session }
      );

      savedPrescription = prescriptions[0];

      visit.prescription = savedPrescription._id;
      visit.chiefComplaint = finalChiefComplaint;
      visit.investigations = investigations || [];
      visit.doctorAdvice = (doctorAdvice || "").trim();
      visit.status = "completed";

      await visit.save({ session });

      queue.prescription = savedPrescription._id;
      queue.status = "completed";

      await queue.save({ session });

      const consultationTime = new Date();

      const patientUpdate = await Patient.updateOne(
        {
          _id: patient._id,
          $and: [
            {
              $or: [
                { cleanupLockUntil: null },
                { cleanupLockUntil: { $lte: consultationTime } }
              ]
            },
            {
              $or: [
                { fileUploadLockUntil: null },
                { fileUploadLockUntil: { $lte: consultationTime } }
              ]
            }
          ]
        },
        {
          $set: {
            lastConsultationAt: consultationTime
          }
        },
        { session }
      );

      if (patientUpdate.matchedCount !== 1) {
        throw createHttpError(
          423,
          "Patient files are being cleaned up. Please try again shortly."
        );
      }
    });

    let suggestionsSaved = 0;
    let suggestionErrors = 0;

    for (const medicine of medicines) {
      if (!medicine || medicine.isNew !== true) continue;

      try {
        const brandName = String(medicine.name).trim();
        const genericName = String(
          medicine.genericName || ""
        ).trim();
        const strength = String(
          medicine.strength || ""
        ).trim();

        if (!genericName) {
          suggestionErrors++;
          continue;
        }

        const pending = await MasterSuggestion.findOne({
          type: "medicine",
          status: "pending",
          suggestedBy: doctorId,
          name: brandName,
          "details.genericName": genericName,
          "details.strength": strength
        });

        if (pending) continue;

        await MasterSuggestion.create({
          type: "medicine",
          name: brandName,
          details: {
            brandName,
            genericName,
            strength,
            dosageOptions: Array.isArray(medicine.dosageOptions)
              ? medicine.dosageOptions
              : [],
            mealInstructions: Array.isArray(medicine.mealInstructions)
              ? medicine.mealInstructions
              : [],
            dosageForm: medicine.dosageForm || "other"
          },
          suggestedBy: doctorId
        });

        suggestionsSaved++;

      } catch (suggestionError) {
        suggestionErrors++;

        console.error(
          "Medicine suggestion error:",
          suggestionError.message
        );
      }
    }

    let testSuggestionsSaved = 0;
    let testSuggestionErrors = 0;

    for (const investigation of investigations || []) {
      try {
        const testName = investigation.trim();

        if (!testName) continue;

        const approvedTest = await Test.findOne({
          testName,
          isApproved: true,
          isActive: true
        }).collation({ locale: "en", strength: 2 });

        if (approvedTest) continue;

        const pending = await MasterSuggestion.findOne({
          type: "test",
          status: "pending",
          suggestedBy: doctorId,
          name: testName
        }).collation({ locale: "en", strength: 2 });

        if (pending) continue;

        await MasterSuggestion.create({
          type: "test",
          name: testName,
          details: {
            category: "General",
            description: "",
            preparationInstructions: ""
          },
          suggestedBy: doctorId
        });

        testSuggestionsSaved++;

      } catch (suggestionError) {
        testSuggestionErrors++;

        console.error(
          "Test suggestion error:",
          suggestionError.message
        );
      }
    }

    let pdfSaved = false;
    let pdfSaveError = null;

    try {
      await savePrescriptionPdf(savedPrescription._id);
      pdfSaved = true;
    } catch (pdfError) {
      pdfSaveError = pdfError.message;
      console.error("Prescription PDF save failed:", pdfError.message);
    }

    return res.status(201).json({
      success: true,
      message: "Prescription saved and Visit completed",
      prescription: savedPrescription,
      pdf: {
        saved: pdfSaved,
        retryAvailable: !pdfSaved,
        error: pdfSaveError
      },
      medicineSuggestions: {
        saved: suggestionsSaved,
        errors: suggestionErrors
      },
      testSuggestions: {
        saved: testSuggestionsSaved,
        errors: testSuggestionErrors
      }
    });

  } catch (error) {
    console.error(
      "Prescription creation error:",
      error.message
    );

    return res.status(error.statusCode || 500).json({
      success: false,
      message: error.statusCode
        ? error.message
        : "Unable to create prescription"
    });

  } finally {
    if (session) {
      await session.endSession();
    }
  }
};


const getPatientPrescriptions = async (req, res) => {
  try {
    const patientId = req.params.patientId;

    if (!mongoose.Types.ObjectId.isValid(patientId)) {
      return res.status(400).json({
        success: false,
        message: "Invalid Patient ID"
      });
    }

    const patient = await Patient.findById(patientId)
      .select("patientId name age hub");

    if (!patient) {
      return res.status(404).json({
        success: false,
        message: "Patient not found"
      });
    }

    const role = req.user.role;
    const userId = String(req.user.id || req.user._id);

    if (role === "hub" && userId !== String(patient.hub)) {
      return res.status(403).json({
        success: false,
        message: "Access denied"
      });
    }

    if (role === "doctor") {
      const assignedHubs = (req.user.assignedHubs || [])
        .map(id => String(id));

      if (!assignedHubs.includes(String(patient.hub))) {
        return res.status(403).json({
          success: false,
          message: "You are not assigned to this patient's hub"
        });
      }
    } else if (role !== "hub") {
      return res.status(403).json({
        success: false,
        message: "Access denied"
      });
    }

    const prescriptions = await Prescription.find({
      patient: patient._id,
      hub: patient.hub
    })
      .populate("doctor", "name degree")
      .populate("visit", "visitType visitDate status")
      .select("-prescriptionFile -doctorSnapshot.signatureFile")
      .sort({ createdAt: -1 });

    return res.status(200).json({
      success: true,
      count: prescriptions.length,
      prescriptions
    });

  } catch (error) {
    console.error(
      "Get Prescriptions Error:",
      error.message
    );

    return res.status(500).json({
      success: false,
      message: "Unable to load prescriptions"
    });
  }
};


module.exports = {
  createPrescription,
  getPatientPrescriptions
};
