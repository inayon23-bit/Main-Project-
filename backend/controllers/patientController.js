
const crypto = require("crypto");
const mongoose = require("mongoose");
const Patient = require("../models/Patient");
const Hub = require("../models/Hub");

const isValidText = (value, maxLength = 500) =>
  typeof value === "string" &&
  value.trim().length > 0 &&
  value.trim().length <= maxLength;

const createPatient = async (req, res) => {
  try {
    const {
      name, age, gender, mobile, bloodPressure, bp,
      pulseRate, diabetes, chiefComplaint
    } = req.body;

    if (!isValidText(name, 150) ||
        age === undefined || age === null || age === "") {
      return res.status(400).json({
        success: false,
        message: "Valid patient name and age are required"
      });
    }

    const numericAge = Number(age);

    if (!Number.isInteger(numericAge) ||
        numericAge < 0 || numericAge > 130) {
      return res.status(400).json({
        success: false,
        message: "Patient age must be between 0 and 130"
      });
    }

    const normalizedGender = gender === undefined ? "" :
      (typeof gender === "string" ? gender.trim().toLowerCase() : null);

    if (normalizedGender === null ||
        !["", "male", "female", "other"].includes(normalizedGender)) {
      return res.status(400).json({
        success: false,
        message: "Gender must be male, female, other, or empty"
      });
    }

    if (mobile !== undefined &&
        (typeof mobile !== "string" || mobile.length > 30)) {
      return res.status(400).json({
        success: false,
        message: "Invalid mobile number"
      });
    }

    if (req.user.role !== "hub") {
      return res.status(403).json({
        success: false,
        message: "Only Hub staff can register patients"
      });
    }

    const hubId = req.user.id || req.user._id;

    if (!hubId || !mongoose.Types.ObjectId.isValid(hubId)) {
      return res.status(400).json({
        success: false,
        message: "Valid Hub is required"
      });
    }

    const hub = await Hub.findById(hubId).select("_id isActive");

    if (!hub || !hub.isActive) {
      return res.status(400).json({
        success: false,
        message: "Hub not found or inactive"
      });
    }

    const textFields = {
      bloodPressure,
      bp,
      pulseRate,
      diabetes,
      chiefComplaint
    };

    for (const [field, value] of Object.entries(textFields)) {
      if (value !== undefined &&
          (typeof value !== "string" || value.length > 1000)) {
        return res.status(400).json({
          success: false,
          message: `Invalid ${field}`
        });
      }
    }

    let patient;
    let attempts = 0;

    while (!patient && attempts < 3) {
      attempts++;

      const patientId =
        "PT-" + crypto.randomBytes(5).toString("hex").toUpperCase();

      try {
        patient = await Patient.create({
          patientId,
          name: name.trim(),
          age: numericAge,
          gender: normalizedGender,
          mobile: mobile || "",
          hub: hub._id,
          bloodPressure: bloodPressure || "",
          bp: bp || "",
          pulseRate: pulseRate || "",
          diabetes: diabetes || "",
          chiefComplaint: chiefComplaint || "",
          createdBy: hub._id
        });
      } catch (error) {
        if (error.code === 11000 && attempts < 3) {
          continue;
        }
        throw error;
      }
    }

    return res.status(201).json({
      success: true,
      message: "Patient registered successfully",
      patient
    });

  } catch (error) {
    console.error("Create Patient Error:", error.message);

    return res.status(500).json({
      success: false,
      message: "Unable to register patient"
    });
  }
};


// Patient List + Search + Pagination
const getPatients = async (req, res) => {
  try {
    const role = req.user.role;
    const userId = req.user.id || req.user._id;

    const parsePositiveInteger = (value, fallback) => {
      if (value === undefined || value === "") return fallback;
      if (typeof value !== "string" && typeof value !== "number") return null;
      const raw = String(value);
      if (!/^[1-9]\d*$/.test(raw)) return null;
      const parsed = Number(raw);
      return Number.isSafeInteger(parsed) ? parsed : null;
    };

    const requestedPage = parsePositiveInteger(req.query.page, 1);
    const requestedLimit = parsePositiveInteger(req.query.limit, 20);

    if (requestedPage === null || requestedLimit === null) {
      return res.status(400).json({
        success: false,
        message: "Invalid pagination parameters"
      });
    }

    const page = requestedPage;
    const limit = Math.min(100, requestedLimit);

    if ((page - 1) * limit > 1000000) {
      return res.status(400).json({
        success: false,
        message: "Pagination offset is too large"
      });
    }

    const filter = {};

    if (role === "hub") {
      filter.hub = userId;
    }

    if (role === "doctor") {
      const assignedHubs = (req.user.assignedHubs || [])
        .map(id => String(id));

      if (assignedHubs.length === 0) {
        return res.status(200).json({
          success: true,
          total: 0,
          page,
          limit,
          totalPages: 0,
          patients: []
        });
      }

      filter.hub = { $in: assignedHubs };
    }

    if (role === "admin" && req.query.hub) {
      if (!mongoose.Types.ObjectId.isValid(req.query.hub)) {
        return res.status(400).json({
          success: false,
          message: "Invalid Hub ID"
        });
      }

      filter.hub = req.query.hub;
    }

    if (req.query.q !== undefined && typeof req.query.q !== "string") {
      return res.status(400).json({
        success: false,
        message: "Invalid search query"
      });
    }

    const search = (req.query.q || "").trim();

    if (search.length > 100) {
      return res.status(400).json({
        success: false,
        message: "Search text is too long"
      });
    }

    if (search) {
      const escapedSearch = search.replace(
        /[.*+?^${}()|[\]\\]/g,
        "\\$&"
      );

      const searchConditions = [
        { patientId: { $regex: escapedSearch, $options: "i" } },
        { name: { $regex: escapedSearch, $options: "i" } }
      ];

      // Only the patient's own Hub can search by mobile.
      if (role === "hub") {
        searchConditions.push({
          mobile: { $regex: escapedSearch, $options: "i" }
        });
      }

      filter.$or = searchConditions;
    }

    const skip = (page - 1) * limit;

    let query = Patient.find(filter)
      .select("-mobile")
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limit)
      .populate("hub", "name address");

    // Only Hub staff can see their own patients' mobile numbers.
    if (role === "hub") {
      query = Patient.find(filter)
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limit)
        .populate("hub", "name address");
    }

    const [patients, total] = await Promise.all([
      query,
      Patient.countDocuments(filter)
    ]);

    return res.status(200).json({
      success: true,
      total,
      page,
      limit,
      totalPages: Math.ceil(total / limit),
      patients
    });

  } catch (error) {
    console.error("Get Patients Error:", error.message);

    return res.status(500).json({
      success: false,
      message: "Unable to load patients"
    });
  }
};


// Get Patient by Patient ID
const getPatientById = async (req, res) => {
  try {
    const { patientId } = req.params;

    const patient = await Patient.findOne({ patientId })
      .populate("hub", "name address");

    if (!patient) {
      return res.status(404).json({
        success: false,
        message: "Patient not found"
      });
    }

    if (!patient.hub) {
      return res.status(404).json({
        success: false,
        message: "Patient hub information not found"
      });
    }

    const role = req.user.role;
    const userId = String(req.user.id || req.user._id);
    const patientHubId = String(patient.hub._id);

    if (role === "hub" && userId !== patientHubId) {
      return res.status(403).json({
        success: false,
        message: "You cannot access another hub's patient"
      });
    }

    if (role === "doctor") {
      const assignedHubs = (req.user.assignedHubs || [])
        .map(id => String(id));

      if (!assignedHubs.includes(patientHubId)) {
        return res.status(403).json({
          success: false,
          message: "You are not assigned to this patient's hub"
        });
      }
    } else if (role !== "hub" && role !== "admin") {
      return res.status(403).json({
        success: false,
        message: "Access denied"
      });
    }

    const patientData = patient.toObject();

    // Mobile number is visible only to the patient's own Hub.
    if (role !== "hub") {
      delete patientData.mobile;
    }

    return res.status(200).json({
      success: true,
      patient: patientData
    });

  } catch (error) {
    console.error("Get Patient Error:", error.message);

    return res.status(500).json({
      success: false,
      message: "Unable to load patient"
    });
  }
};


// Update Patient
const updatePatient = async (req, res) => {
  try {
    const patient = await Patient.findOne({
      patientId: req.params.patientId
    });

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
        message: "You cannot update another hub's patient"
      });
    }

    if (role !== "hub" && role !== "admin") {
      return res.status(403).json({
        success: false,
        message: "Only hubs and admins can update patient details"
      });
    }

    const allowedFields = [
      "name", "age", "gender", "mobile", "bloodPressure", "bp",
      "pulseRate", "diabetes", "chiefComplaint"
    ];

    for (const field of allowedFields) {
      if (req.body[field] === undefined) continue;

      if (field === "mobile") {
        if (role !== "hub") {
          return res.status(403).json({
            success: false,
            message: "Only the patient's own Hub can update mobile"
          });
        }

        if (typeof req.body.mobile !== "string" ||
            req.body.mobile.length > 30) {
          return res.status(400).json({
            success: false,
            message: "Invalid mobile number"
          });
        }

        patient.mobile = req.body.mobile;
        continue;
      }

      if (field === "gender") {
        if (typeof req.body.gender !== "string") {
          return res.status(400).json({
            success: false,
            message: "Invalid patient gender"
          });
        }

        const gender = req.body.gender.trim().toLowerCase();
        if (!["", "male", "female", "other"].includes(gender)) {
          return res.status(400).json({
            success: false,
            message: "Gender must be male, female, other, or empty"
          });
        }

        patient.gender = gender;
        continue;
      }

      if (field === "age") {
        const age = Number(req.body.age);

        if (!Number.isInteger(age) || age < 0 || age > 130) {
          return res.status(400).json({
            success: false,
            message: "Invalid patient age"
          });
        }

        patient.age = age;
        continue;
      }

      if (field === "name") {
        if (!isValidText(req.body.name, 150)) {
          return res.status(400).json({
            success: false,
            message: "Invalid patient name"
          });
        }

        patient.name = req.body.name.trim();
        continue;
      }

      if (typeof req.body[field] !== "string" ||
          req.body[field].length > 1000) {
        return res.status(400).json({
          success: false,
          message: `Invalid ${field}`
        });
      }

      patient[field] = req.body[field];
    }

    // Only Admin can activate or deactivate a patient.
    if (req.body.isActive !== undefined) {
      if (role !== "admin") {
        return res.status(403).json({
          success: false,
          message: "Only Admin can change patient status"
        });
      }

      if (typeof req.body.isActive !== "boolean") {
        return res.status(400).json({
          success: false,
          message: "Patient status must be true or false"
        });
      }

      patient.isActive = req.body.isActive;
    }

    // Reports are managed through the Upload System.
    if (req.body.reports !== undefined) {
      return res.status(400).json({
        success: false,
        message: "Reports must be managed through the Upload System"
      });
    }

    await patient.save();

    const patientData = patient.toObject();

    if (role !== "hub") {
      delete patientData.mobile;
    }

    return res.status(200).json({
      success: true,
      message: "Patient updated successfully",
      patient: patientData
    });

  } catch (error) {
    console.error("Update Patient Error:", error.message);

    return res.status(500).json({
      success: false,
      message: "Unable to update patient"
    });
  }
};


module.exports = {
  createPatient,
  getPatients,
  getPatientById,
  updatePatient
};
