const bcrypt = require("bcryptjs");
const Doctor = require("../models/Doctor");
const { recordAuditLog } = require("../services/auditLogService");

const {
  uploadDoctorSignatureImage
} = require("../services/doctorSignatureService");

const {
  deletePrivateFile
} = require("../services/cloudinaryService");

const toSafeDoctorProfile = (doctor) => {
  const data = doctor.toObject();

  data.hasSignature = Boolean(data.signatureFile?.key);

  const privateFields = [
    "signature",
    "signatureFile",
    "nidDocument",
    "bmdcCertificate",
    "password",
    "otpHash",
    "otpExpiresAt",
    "otpAttempts",
    "otpLastSentAt",
    "passwordResetOtpHash",
    "passwordResetOtpExpiresAt",
    "passwordResetOtpAttempts",
    "passwordResetOtpLastSentAt"
  ];

  for (const field of privateFields) {
    delete data[field];
  }

  return data;
};

const getDoctorProfile = async (req, res) => {
  try {
    const doctorId = req.user.id || req.user._id;

    const doctor = await Doctor.findById(doctorId)
      .select("-password")
      .populate("assignedHubs", "name address contactNumber");

    if (!doctor) {
      return res.status(404).json({
        success: false,
        message: "Doctor not found"
      });
    }

    return res.status(200).json({
      success: true,
      doctor: toSafeDoctorProfile(doctor)
    });
  } catch (error) {
    console.error("Doctor profile error:", error.message);

    return res.status(500).json({
      success: false,
      message: "Unable to load doctor profile"
    });
  }
};

const updateDoctorProfile = async (req, res) => {
  try {
    const doctorId = req.user.id || req.user._id;

    const allowedFields = [
      "name",
      "degree",
      "whatsapp",
      "profilePhoto"
    ];

    const updates = {};

    for (const field of allowedFields) {
      if (req.body[field] !== undefined) {
        updates[field] = req.body[field];
      }
    }

    if (req.body.signature !== undefined ||
        req.body.signatureFile !== undefined) {
      return res.status(400).json({
        success: false,
        message: "Use the dedicated signature upload endpoint"
      });
    }

    if (req.body.prescriptionNameplate !== undefined) {
      const nameplate = req.body.prescriptionNameplate;

      if (
        !nameplate ||
        typeof nameplate !== "object" ||
        Array.isArray(nameplate)
      ) {
        return res.status(400).json({
          success: false,
          message: "Invalid prescription nameplate"
        });
      }

      const nameplateFields = [
        "displayName",
        "qualifications",
        "specialist",
        "institution"
      ];

      const savedNameplate = {};

      for (const field of nameplateFields) {
        if (nameplate[field] !== undefined) {
          if (typeof nameplate[field] !== "string") {
            return res.status(400).json({
              success: false,
              message: "Nameplate fields must be text"
            });
          }

          savedNameplate[field] = nameplate[field].trim();
        }
      }

      if (Object.keys(savedNameplate).length === 0) {
        return res.status(400).json({
          success: false,
          message: "No valid nameplate fields provided"
        });
      }

      updates.prescriptionNameplate = savedNameplate;
    }

    if (Object.keys(updates).length === 0) {
      return res.status(400).json({
        success: false,
        message: "No valid profile fields provided"
      });
    }

    const doctor = await Doctor.findByIdAndUpdate(
      doctorId,
      { $set: updates },
      { returnDocument: "after", runValidators: true }
    )
      .select("-password")
      .populate("assignedHubs", "name address contactNumber");

    if (!doctor) {
      return res.status(404).json({
        success: false,
        message: "Doctor not found"
      });
    }

    await recordAuditLog({
      req,
      action: "DOCTOR_PROFILE_UPDATED",
      description: "Doctor profile updated",
      targetType: "doctor",
      targetId: doctor._id
    });

    return res.status(200).json({
      success: true,
      message: "Profile updated successfully",
      doctor: toSafeDoctorProfile(doctor)
    });
  } catch (error) {
    console.error("Doctor profile update error:", error.message);

    return res.status(500).json({
      success: false,
      message: "Unable to update doctor profile"
    });
  }
};

const uploadDoctorSignature = async (req, res) => {
  let uploadedSignature = null;

  try {
    const doctorId = req.user.id || req.user._id;

    if (!req.file || !Buffer.isBuffer(req.file.buffer)) {
      return res.status(400).json({
        success: false,
        message: "Signature image is required"
      });
    }

    if (!["image/jpeg", "image/png"].includes(req.file.mimetype)) {
      return res.status(400).json({
        success: false,
        message: "Only JPG and PNG signature images are allowed"
      });
    }

    const doctor = await Doctor.findById(doctorId);

    if (!doctor) {
      return res.status(404).json({
        success: false,
        message: "Doctor not found"
      });
    }

    uploadedSignature = await uploadDoctorSignatureImage(req.file);

    doctor.signatureFile = uploadedSignature;

    await doctor.save();

    await recordAuditLog({
      req,
      action: "DOCTOR_SIGNATURE_UPLOADED",
      description: "Doctor signature uploaded",
      targetType: "doctor",
      targetId: doctor._id
    });

    return res.status(200).json({
      success: true,
      message: "Doctor signature uploaded successfully",
      hasSignature: true
    });
  } catch (error) {
    console.error("Doctor signature upload error:", error.message);

    if (uploadedSignature) {
      try {
        await deletePrivateFile(uploadedSignature);
      } catch (cleanupError) {
        console.error(
          "New signature rollback failed:",
          cleanupError.message
        );
      }
    }

    return res.status(500).json({
      success: false,
      message: "Unable to upload doctor signature"
    });
  }
};

// Doctor Change Password
const changeDoctorPassword = async (req, res) => {
  try {
    const doctorId = req.user.id || req.user._id;
    const { currentPassword, newPassword } = req.body || {};

    if (
      !currentPassword ||
      typeof newPassword !== "string" ||
      newPassword.length < 8
    ) {
      return res.status(400).json({
        success: false,
        message: "Current password and a new password of at least 8 characters are required."
      });
    }

    const doctor = await Doctor.findById(doctorId).select("+password");

    if (!doctor) {
      return res.status(404).json({
        success: false,
        message: "Doctor not found."
      });
    }

    const isMatch = await bcrypt.compare(
      currentPassword,
      doctor.password
    );

    if (!isMatch) {
      return res.status(400).json({
        success: false,
        message: "Current password is incorrect."
      });
    }

    if (await bcrypt.compare(newPassword, doctor.password)) {
      return res.status(400).json({
        success: false,
        message: "New password must be different from current password."
      });
    }

    doctor.password = await bcrypt.hash(newPassword, 12);

    await doctor.save();

    await recordAuditLog({
      req,
      action: "DOCTOR_PASSWORD_CHANGED",
      description: "Doctor password changed",
      targetType: "doctor",
      targetId: doctor._id
    });

    return res.status(200).json({
      success: true,
      message: "Password changed successfully."
    });
  } catch (error) {
    console.error("Doctor password change error:", error.message);

    return res.status(500).json({
      success: false,
      message: "Unable to change password."
    });
  }
};

module.exports = {
  getDoctorProfile,
  updateDoctorProfile,
  uploadDoctorSignature,
  changeDoctorPassword
};
