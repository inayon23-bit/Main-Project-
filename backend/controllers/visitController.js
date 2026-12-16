
const Patient = require("../models/Patient");
const Visit = require("../models/Visit");

const getPatientVisitHistory = async (req, res) => {
  try {
    const { patientId } = req.params;

    if (!patientId) {
      return res.status(400).json({
        success: false,
        message: "Patient ID is required"
      });
    }

    // Find patient without selecting private mobile number
    const patient = await Patient.findOne({ patientId })
      .select("patientId name age hub");

    if (!patient) {
      return res.status(404).json({
        success: false,
        message: "Patient not found"
      });
    }

    const role = req.user.role;
    const userId = String(req.user.id || req.user._id);
    const patientHubId = String(patient.hub);

    // Only the patient's own hub can access its history
    if (role === "hub" && userId !== patientHubId) {
      return res.status(403).json({
        success: false,
        message: "You cannot access another hub's patient history"
      });
    }

    // Doctors must be assigned to the patient's hub
    if (role === "doctor") {
      const assignedHubs = (req.user.assignedHubs || [])
        .map(id => String(id));

      if (!assignedHubs.includes(patientHubId)) {
        return res.status(403).json({
          success: false,
          message: "You are not assigned to this patient's hub"
        });
      }
    }

    // Admin does not get unrestricted clinical history access
    if (!["hub", "doctor"].includes(role)) {
      return res.status(403).json({
        success: false,
        message: "Access denied"
      });
    }

    // Load all visits belonging to this patient
    const visits = await Visit.find({
      patient: patient._id,
      hub: patient.hub
    })
      .populate("doctor", "name degree")
      .populate({
        path: "prescription",
        select: "visitType chiefComplaint investigations medicines doctorAdvice prescriptionPDF status visitDate"
      })
      .sort({ visitDate: -1 });

    // Hide private Cloudinary identifiers from the history response
    const safeVisits = visits.map(visit => {
      const data = visit.toObject();

      const visibleFiles = (data.uploadedFiles || []).filter(file => {
        // Doctors must not see files pending deletion.
        // The patient's own Hub can see them to retry deletion.
        return role !== "doctor" || file.deletionStatus !== "pending";
      });

      data.uploadedFiles = visibleFiles.map(file => ({
        _id: file._id,
        originalName: file.originalName,
        fileCategory: file.fileCategory,
        mimeType: file.mimeType,
        compressionStatus: file.compressionStatus,
        uploadedAt: file.uploadedAt,
        ...(role === "hub"
          ? { deletionStatus: file.deletionStatus || "active" }
          : {})
      }));

      return data;
    });

    return res.status(200).json({
      success: true,
      patient: {
        patientId: patient.patientId,
        name: patient.name,
        age: patient.age
      },
      totalVisits: safeVisits.length,
      hasPreviousHistory: safeVisits.length > 1,
      visits: safeVisits
    });

  } catch (error) {
    console.error("Get Patient Visit History Error:", error.message);

    return res.status(500).json({
      success: false,
      message: "Unable to load patient visit history"
    });
  }
};

module.exports = {
  getPatientVisitHistory
};
