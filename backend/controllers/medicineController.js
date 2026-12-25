const mongoose = require("mongoose");
const Medicine = require("../models/Medicine");
const MasterSuggestion = require("../models/MasterSuggestion");

const normalize = (value) =>
  String(value ?? "").trim().replace(/\s+/g, " ").toLowerCase();

const sameMedicine = (a, b) =>
  normalize(a.brandName) === normalize(b.brandName) &&
  normalize(a.genericName) === normalize(b.genericName) &&
  normalize(a.strength) === normalize(b.strength);

const getMedicineData = (body) => {
  const reject = (message) => {
    const error = new Error(message);
    error.statusCode = 400;
    throw error;
  };

  if (!body || typeof body !== "object" || Array.isArray(body)) {
    reject("Invalid medicine data.");
  }

  for (const [field, max] of [
    ["brandName", 120],
    ["genericName", 160],
    ["strength", 80],
  ]) {
    if (body[field] !== undefined &&
        (typeof body[field] !== "string" || body[field].length > max)) {
      reject("Invalid " + field + ".");
    }
  }

  const dosageForm = body.dosageForm ?? "other";
  const allowedForms = [
    "tablet", "capsule", "syrup", "cream",
    "lotion", "shampoo", "injection", "other"
  ];
  if (typeof dosageForm !== "string" || !allowedForms.includes(dosageForm)) {
    reject("Invalid dosage form.");
  }

  for (const field of ["dosageOptions", "mealInstructions"]) {
    const value = body[field] ?? [];
    if (!Array.isArray(value) || value.length > 30 ||
        value.some(item => typeof item !== "string" ||
          item.trim().length === 0 || item.length > 80)) {
      reject("Invalid " + field + ".");
    }
  }

  return {
    brandName: (body.brandName ?? "").trim().replace(/\s+/g, " "),
    genericName: (body.genericName ?? "").trim().replace(/\s+/g, " "),
    strength: (body.strength ?? "").trim().replace(/\s+/g, " "),
    dosageForm,
    dosageOptions: body.dosageOptions ?? [],
    mealInstructions: body.mealInstructions ?? [],
  };
};

const isAdmin = (req) => req.user?.role === "admin";
const isDoctor = (req) => req.user?.role === "doctor";
const validId = (id) => mongoose.Types.ObjectId.isValid(id);

const findMatchingMedicine = async (data, excludeId = null) => {
  const medicines = await Medicine.find({});
  return medicines.find((medicine) => {
    if (excludeId && String(medicine._id) === String(excludeId)) return false;
    return sameMedicine(medicine, data);
  });
};

const submitMedicineSuggestion = async (req, res) => {
  try {
    if (!isDoctor(req)) {
      return res.status(403).json({ message: "Doctor access required." });
    }

    const data = getMedicineData(req.body);

    if (!data.brandName || !data.genericName) {
      return res.status(400).json({ message: "Brand name and generic name are required." });
    }

    const existing = await findMatchingMedicine(data);

    if (existing) {
      if (existing.isApproved && existing.isActive) {
        return res.status(200).json({
          message: "This medicine is already approved and available.",
          alreadyApproved: true,
        });
      }

      if (!existing.isActive) {
        return res.status(409).json({
          message: "This medicine is inactive. Please ask Admin to reactivate it.",
          inactiveMedicine: true,
        });
      }

      return res.status(409).json({ message: "A matching medicine record already exists." });
    }

    const doctorId = req.user.id || req.user._id;
    const pending = await MasterSuggestion.find({
      type: "medicine",
      status: "pending",
      suggestedBy: doctorId,
    });

    const duplicatePending = pending.find((item) => {
      const details = item.details || {};
      return sameMedicine({
        brandName: details.brandName || item.name,
        genericName: details.genericName,
        strength: details.strength,
      }, data);
    });

    if (duplicatePending) {
      return res.status(200).json({
        message: "This medicine suggestion is already pending.",
        suggestionId: duplicatePending._id,
        alreadyPending: true,
      });
    }

    const suggestion = await MasterSuggestion.create({
      type: "medicine",
      name: data.brandName,
      details: data,
      suggestedBy: doctorId,
      status: "pending",
    });

    return res.status(201).json({
      message: "Medicine suggestion submitted successfully.",
      suggestionId: suggestion._id,
      suggestion,
    });
  } catch (error) {
    if (error.statusCode === 400) {
      return res.status(400).json({ message: error.message });
    }
    console.error("submitMedicineSuggestion error:", error);
    return res.status(500).json({ message: "Failed to submit medicine suggestion." });
  }
};

const getMedicines = async (req, res) => {
  try {
    if (!isAdmin(req) && !isDoctor(req)) {
      return res.status(403).json({ message: "Access denied." });
    }

    const filter = {};

    if (isDoctor(req)) {
      filter.isApproved = true;
      filter.isActive = true;
    } else {
      if (req.query.status === "pending") filter.isApproved = false;
      if (req.query.status === "approved") filter.isApproved = true;
      if (req.query.active === "true") filter.isActive = true;
      if (req.query.active === "false") filter.isActive = false;
    }

    let medicines = await Medicine.find(filter).sort({ brandName: 1 });

    if (req.query.search !== undefined) {
      if (
        typeof req.query.search !== "string" ||
        req.query.search.trim().length > 100
      ) {
        return res.status(400).json({ message: "Invalid search value." });
      }

      const search = normalize(req.query.search.trim());
      if (search) {
        medicines = medicines.filter((medicine) =>
          normalize(medicine.brandName).includes(search) ||
          normalize(medicine.genericName).includes(search) ||
          normalize(medicine.strength).includes(search)
        );
      }
    }

    return res.status(200).json({ medicines });
  } catch (error) {
    console.error("getMedicines error:", error);
    return res.status(500).json({ message: "Failed to load medicines." });
  }
};

const addMedicine = async (req, res) => {
  try {
    if (!isAdmin(req)) {
      return res.status(403).json({ message: "Admin access required." });
    }

    const data = getMedicineData(req.body);

    if (!data.brandName || !data.genericName) {
      return res.status(400).json({ message: "Brand name and generic name are required." });
    }

    const existing = await findMatchingMedicine(data);

    if (existing) {
      return res.status(409).json({
        message: existing.isActive
          ? "This medicine already exists."
          : "This medicine exists but is inactive. Reactivate the existing record instead.",
      });
    }

    const medicine = await Medicine.create({
      ...data,
      isApproved: true,
      isActive: true,
    });

    return res.status(201).json({
      message: "Medicine added successfully.",
      medicine,
    });
  } catch (error) {
    if (error.statusCode === 400) {
      return res.status(400).json({ message: error.message });
    }
    console.error("addMedicine error:", error);

    if (error.code === 11000) {
      return res.status(409).json({ message: "A duplicate medicine record already exists." });
    }

    return res.status(500).json({ message: "Failed to add medicine." });
  }
};

const getPendingMedicineSuggestions = async (req, res) => {
  try {
    if (!isAdmin(req)) {
      return res.status(403).json({ message: "Admin access required." });
    }

    const suggestions = await MasterSuggestion.find({
      type: "medicine",
      status: "pending",
    })
      .populate("suggestedBy", "name email")
      .sort({ createdAt: -1 });

    return res.status(200).json({ suggestions });
  } catch (error) {
    console.error("getPendingMedicineSuggestions error:", error);
    return res.status(500).json({ message: "Failed to load pending medicine suggestions." });
  }
};

const reviewMedicineSuggestion = async (req, res) => {
  try {
    if (!isAdmin(req)) {
      return res.status(403).json({ message: "Admin access required." });
    }

    const { status, reviewNote } = req.body;

    if (reviewNote !== undefined &&
        (typeof reviewNote !== "string" || reviewNote.length > 1000)) {
      return res.status(400).json({ message: "Invalid review note." });
    }

    if (!["approved", "rejected"].includes(status)) {
      return res.status(400).json({ message: "Review status must be approved or rejected." });
    }

    const suggestion = await MasterSuggestion.findOne({
      _id: req.params.suggestionId,
      type: "medicine",
      status: "pending",
    });

    if (!suggestion) {
      return res.status(404).json({ message: "Pending medicine suggestion not found." });
    }

    if (status === "approved") {
      const details = getMedicineData(suggestion.details || {});
      if (!details.brandName) details.brandName = String(suggestion.name || "").trim();

      if (!details.brandName || !details.genericName) {
        return res.status(400).json({ message: "The suggestion is missing required medicine details." });
      }

      const existing = await findMatchingMedicine(details);

      if (existing && !existing.isActive) {
        return res.status(409).json({
          message: "A matching inactive medicine exists. Reactivate it separately before approving this suggestion.",
          inactiveMedicine: true,
        });
      }

      if (existing && !existing.isApproved) {
        return res.status(409).json({
          message: "A matching unapproved medicine record already exists. Please review that record first.",
        });
      }

      if (!existing) {
        await Medicine.create({
          ...details,
          isApproved: true,
          isActive: true,
          suggestedBy: suggestion.suggestedBy || null,
        });
      }
    }

    suggestion.status = status;
    suggestion.reviewedBy = req.user.id || req.user._id;
    suggestion.reviewedAt = new Date();
    suggestion.reviewNote = reviewNote || "";
    await suggestion.save();

    return res.status(200).json({
      message: `Medicine suggestion ${status} successfully.`,
      suggestion,
    });
  } catch (error) {
    if (error.statusCode === 400) {
      return res.status(400).json({ message: error.message });
    }
    console.error("reviewMedicineSuggestion error:", error);

    if (error.code === 11000) {
      return res.status(409).json({ message: "A duplicate medicine record already exists." });
    }

    return res.status(500).json({ message: "Failed to review medicine suggestion." });
  }
};

const editMedicine = async (req, res) => {
  try {
    if (!isAdmin(req)) {
      return res.status(403).json({ message: "Admin access required." });
    }

    const { medicineId } = req.params;
    if (!validId(medicineId)) {
      return res.status(400).json({ message: "Invalid medicine ID." });
    }

    const medicine = await Medicine.findById(medicineId);
    if (!medicine) {
      return res.status(404).json({ message: "Medicine not found." });
    }

    const data = getMedicineData(req.body);
    if (!data.brandName || !data.genericName) {
      return res.status(400).json({ message: "Brand name and generic name are required." });
    }

    const duplicate = await findMatchingMedicine(data, medicineId);
    if (duplicate) {
      return res.status(409).json({
        message: "Another medicine with the same Brand, Generic and Strength already exists.",
      });
    }

    medicine.brandName = data.brandName;
    medicine.genericName = data.genericName;
    medicine.strength = data.strength;
    medicine.dosageForm = data.dosageForm;
    medicine.dosageOptions = data.dosageOptions;
    medicine.mealInstructions = data.mealInstructions;

    await medicine.save();

    return res.status(200).json({
      message: "Medicine updated successfully.",
      medicine,
    });
  } catch (error) {
    if (error.statusCode === 400) {
      return res.status(400).json({ message: error.message });
    }
    console.error("editMedicine error:", error);

    if (error.code === 11000) {
      return res.status(409).json({
        message: "A duplicate medicine record already exists."
      });
    }

    return res.status(500).json({ message: "Failed to update medicine." });
  }
};

const deactivateMedicine = async (req, res) => {
  try {
    if (!isAdmin(req)) {
      return res.status(403).json({ message: "Admin access required." });
    }

    const { medicineId } = req.params;
    if (!validId(medicineId)) {
      return res.status(400).json({ message: "Invalid medicine ID." });
    }

    const medicine = await Medicine.findById(medicineId);
    if (!medicine) {
      return res.status(404).json({ message: "Medicine not found." });
    }

    medicine.isActive = false;
    await medicine.save();

    return res.status(200).json({
      message: "Medicine deactivated successfully.",
      medicine,
    });
  } catch (error) {
    console.error("deactivateMedicine error:", error);
    return res.status(500).json({ message: "Failed to deactivate medicine." });
  }
};

const reactivateMedicine = async (req, res) => {
  try {
    if (!isAdmin(req)) {
      return res.status(403).json({ message: "Admin access required." });
    }

    const { medicineId } = req.params;
    if (!validId(medicineId)) {
      return res.status(400).json({ message: "Invalid medicine ID." });
    }

    const medicine = await Medicine.findById(medicineId);
    if (!medicine) {
      return res.status(404).json({ message: "Medicine not found." });
    }

    if (!medicine.isApproved) {
      return res.status(409).json({ message: "An unapproved medicine cannot be reactivated." });
    }

    const duplicate = await findMatchingMedicine({
      brandName: medicine.brandName,
      genericName: medicine.genericName,
      strength: medicine.strength,
    }, medicineId);

    if (duplicate) {
      return res.status(409).json({
        message: "Another matching medicine record exists. Resolve the duplicate first.",
      });
    }

    medicine.isActive = true;
    await medicine.save();

    return res.status(200).json({
      message: "Medicine reactivated successfully.",
      medicine,
    });
  } catch (error) {
    console.error("reactivateMedicine error:", error);
    return res.status(500).json({ message: "Failed to reactivate medicine." });
  }
};

module.exports = {
  submitMedicineSuggestion,
  getMedicines,
  addMedicine,
  getPendingMedicineSuggestions,
  reviewMedicineSuggestion,
  editMedicine,
  deactivateMedicine,
  reactivateMedicine,
};
