
const crypto = require("crypto");
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");

const Doctor = require("../models/Doctor");
const Hub = require("../models/Hub");
const Admin = require("../models/Admin");

const { sendOTPEmail, sendPasswordResetOTPEmail } = require("../config/email");

const {
  uploadDocumentCopies,
  deletePrivateFile
} = require("../services/cloudinaryService");

// Admin email
const ADMIN_EMAIL = (
  process.env.ADMIN_EMAIL || "inayon23@gmail.com"
).trim().toLowerCase();

// Generate 6 digit OTP
const generateOTP = () => {
  return crypto.randomInt(100000, 1000000).toString();
};

// Hash OTP
const hashOTP = (otp) => {
  return crypto
    .createHash("sha256")
    .update(String(otp))
    .digest("hex");
};

// Delete private Cloudinary document copies
const deletePrivateDocument = async (document) => {
  if (!document) return;

  const files = [
    document.original,
    document.compressed
  ].filter(Boolean);

  for (const file of files) {
    if (!file || !file.public_id) continue;

    try {
      await deletePrivateFile(file);
    } catch (error) {
      console.error(
        "Private document cleanup error:",
        error.message
      );
    }
  }
};

// Doctor Registration
const registerDoctor = async (req, res) => {
  let nidDocument = null;
  let bmdcCertificate = null;
  let savedDoctorId = null;

  try {
    const {
      name,
      degree,
      bmdcNumber,
      email,
      whatsapp,
      password
    } = req.body || {};

    if (
      !name ||
      !degree ||
      !bmdcNumber ||
      !email ||
      !whatsapp ||
      !password
    ) {
      return res.status(400).json({
        success: false,
        message: "All required fields must be provided"
      });
    }

    if (
      typeof password !== "string" ||
      password.length < 8
    ) {
      return res.status(400).json({
        success: false,
        message: "Password must be at least 8 characters"
      });
    }

    const nidFile = req.files?.nidDocument?.[0];
    const bmdcFile = req.files?.bmdcCertificate?.[0];

    if (!nidFile || !bmdcFile) {
      return res.status(400).json({
        success: false,
        message: "NID and BMDC documents are required"
      });
    }

    const normalizedEmail = email.trim().toLowerCase();
    const normalizedBMDC = bmdcNumber.trim();

    const existingDoctor = await Doctor.findOne({
      $or: [
        { email: normalizedEmail },
        { bmdcNumber: normalizedBMDC }
      ]
    });

    if (existingDoctor) {
      return res.status(409).json({
        success: false,
        message: "Email or BMDC number already registered"
      });
    }

    const hashedPassword = await bcrypt.hash(password, 12);

    nidDocument = await uploadDocumentCopies(
      nidFile,
      "nid"
    );

    bmdcCertificate = await uploadDocumentCopies(
      bmdcFile,
      "bmdc"
    );

    const otp = generateOTP();

    const doctor = new Doctor({
      name: name.trim(),
      degree: degree.trim(),
      bmdcNumber: normalizedBMDC,
      email: normalizedEmail,
      whatsapp: whatsapp.trim(),
      password: hashedPassword,
      nidDocument,
      bmdcCertificate,
      isEmailVerified: false,
      otpHash: hashOTP(otp),
      otpExpiresAt: new Date(Date.now() + 5 * 60 * 1000),
      otpAttempts: 0,
      otpLastSentAt: new Date(),
      approvalStatus: "pending",
      isActive: false
    });

    await doctor.save();
    savedDoctorId = doctor._id;

    try {
      await sendOTPEmail(normalizedEmail, otp);
    } catch (emailError) {
      await Doctor.findByIdAndDelete(doctor._id);

      await deletePrivateDocument(nidDocument);
      await deletePrivateDocument(bmdcCertificate);

      return res.status(500).json({
        success: false,
        message: "Unable to send verification email"
      });
    }

    return res.status(201).json({
      success: true,
      message: "Registration successful. Please verify your email."
    });

  } catch (error) {
    if (savedDoctorId) {
      try {
        await Doctor.findByIdAndDelete(savedDoctorId);
      } catch (cleanupError) {
        console.error(cleanupError.message);
      }
    }

    await deletePrivateDocument(nidDocument);
    await deletePrivateDocument(bmdcCertificate);

    console.error(
      "Doctor Registration Error:",
      error.message
    );

    return res.status(500).json({
      success: false,
      message: "Doctor registration failed"
    });
  }
};

// Verify Doctor OTP
const verifyDoctorOTP = async (req, res) => {
  try {
    const { email, otp } = req.body || {};

    if (
      typeof email !== "string" ||
      typeof otp !== "string" ||
      !/^\d{6}$/.test(otp)
    ) {
      return res.status(400).json({
        success: false,
        message: "Valid email and 6-digit OTP are required"
      });
    }

    const normalizedEmail = email.trim().toLowerCase();

    const doctor = await Doctor.findOne({
      email: normalizedEmail
    }).select("+otpHash");

    if (!doctor) {
      return res.status(404).json({
        success: false,
        message: "Doctor account not found"
      });
    }

    if (doctor.isEmailVerified) {
      return res.status(400).json({
        success: false,
        message: "Email is already verified"
      });
    }

    if (!doctor.otpHash || !doctor.otpExpiresAt) {
      return res.status(400).json({
        success: false,
        message: "OTP not found. Please register again."
      });
    }

    if (doctor.otpAttempts >= 5) {
      return res.status(429).json({
        success: false,
        message: "Maximum OTP attempts exceeded"
      });
    }

    if (doctor.otpExpiresAt < new Date()) {
      return res.status(400).json({
        success: false,
        message: "OTP has expired"
      });
    }

    doctor.otpAttempts += 1;

    if (hashOTP(otp) !== doctor.otpHash) {
      await doctor.save();

      return res.status(400).json({
        success: false,
        message: "Invalid OTP"
      });
    }

    doctor.isEmailVerified = true;
    doctor.otpHash = null;
    doctor.otpExpiresAt = null;
    doctor.otpAttempts = 0;

    await doctor.save();

    return res.status(200).json({
      success: true,
      message: "Email verified successfully. Waiting for admin approval."
    });

  } catch (error) {
    console.error(
      "OTP Verification Error:",
      error.message
    );

    return res.status(500).json({
      success: false,
      message: "OTP verification failed"
    });
  }
};

// Doctor Login
const loginDoctor = async (req, res) => {
  try {
    const { email, password } = req.body || {};

    if (
      typeof email !== "string" ||
      typeof password !== "string" ||
      !email.trim() ||
      !password
    ) {
      return res.status(400).json({
        success: false,
        message: "Email and password are required"
      });
    }

    const normalizedEmail = email.trim().toLowerCase();

    const doctor = await Doctor.findOne({
      email: normalizedEmail
    }).select("+password");

    if (!doctor) {
      return res.status(401).json({
        success: false,
        message: "Invalid email or password"
      });
    }

    const isPasswordValid = await bcrypt.compare(
      password,
      doctor.password
    );

    if (!isPasswordValid) {
      return res.status(401).json({
        success: false,
        message: "Invalid email or password"
      });
    }

    if (!doctor.isEmailVerified) {
      return res.status(403).json({
        success: false,
        message: "Please verify your email first"
      });
    }

    if (doctor.approvalStatus !== "approved") {
      return res.status(403).json({
        success: false,
        message: doctor.approvalStatus === "rejected"
          ? "Your registration has been rejected by admin"
          : "Your account is waiting for admin approval"
      });
    }

    if (!doctor.isActive) {
      return res.status(403).json({
        success: false,
        message: "Your account is inactive"
      });
    }

    if (!process.env.JWT_SECRET) {
      return res.status(500).json({
        success: false,
        message: "Server authentication is not configured"
      });
    }

    const token = jwt.sign(
      {
        id: doctor._id,
        role: "doctor"
      },
      process.env.JWT_SECRET,
      {
        expiresIn: "7d"
      }
    );

    return res.status(200).json({
      success: true,
      message: "Doctor login successful",
      token,
      doctor: {
        id: doctor._id,
        name: doctor.name,
        degree: doctor.degree,
        email: doctor.email,
        assignedHubs: doctor.assignedHubs
      }
    });

  } catch (error) {
    console.error(
      "Doctor Login Error:",
      error.message
    );

    return res.status(500).json({
      success: false,
      message: "Doctor login failed"
    });
  }
};

// Hub Login
const loginHub = async (req, res) => {
  try {
    const { username, password } = req.body || {};

    if (
      typeof username !== "string" ||
      typeof password !== "string" ||
      !username.trim() ||
      !password
    ) {
      return res.status(400).json({
        success: false,
        message: "Username and password are required"
      });
    }

    const normalizedUsername = username.trim().toLowerCase();

    const hub = await Hub.findOne({
      username: normalizedUsername
    }).select("+password");

    if (!hub) {
      return res.status(401).json({
        success: false,
        message: "Invalid username or password"
      });
    }

    if (!hub.isActive) {
      return res.status(403).json({
        success: false,
        message: "Hub account is inactive"
      });
    }

    const isPasswordValid = await bcrypt.compare(
      password,
      hub.password
    );

    if (!isPasswordValid) {
      return res.status(401).json({
        success: false,
        message: "Invalid username or password"
      });
    }

    if (!process.env.JWT_SECRET) {
      return res.status(500).json({
        success: false,
        message: "Server authentication is not configured"
      });
    }

    const token = jwt.sign(
      {
        id: hub._id,
        role: "hub"
      },
      process.env.JWT_SECRET,
      {
        expiresIn: "7d"
      }
    );

    return res.status(200).json({
      success: true,
      message: "Hub login successful",
      token,
      hub: {
        id: hub._id,
        name: hub.name,
        username: hub.username,
        address: hub.address,
        location: hub.location
      }
    });

  } catch (error) {
    console.error(
      "Hub Login Error:",
      error.message
    );

    return res.status(500).json({
      success: false,
      message: "Hub login failed"
    });
  }
};

// Request Admin Login OTP
const requestAdminOTP = async (req, res) => {
  try {
    if (!ADMIN_EMAIL) {
      return res.status(500).json({
        success: false,
        message: "Admin email is not configured"
      });
    }

    const existingAdmin = await Admin.findOne({
      email: ADMIN_EMAIL
    });

    if (existingAdmin && !existingAdmin.isActive) {
      return res.status(403).json({
        success: false,
        message: "Admin account is inactive"
      });
    }

    const otp = generateOTP();

    const admin = await Admin.findOneAndUpdate(
      { email: ADMIN_EMAIL },
      {
        $set: {
          otpHash: hashOTP(otp),
          otpExpiresAt: new Date(Date.now() + 5 * 60 * 1000),
          otpAttempts: 0
        }
      },
      {
        returnDocument: "after",
        upsert: true,
        setDefaultsOnInsert: true
      }
    );

    try {
      await sendOTPEmail(ADMIN_EMAIL, otp);
    } catch (emailError) {
      console.error(
        "ADMIN EMAIL ERROR:",
        emailError.message
      );

      admin.otpHash = null;
      admin.otpExpiresAt = null;
      admin.otpAttempts = 0;

      await admin.save();

      return res.status(500).json({
        success: false,
        message: "Unable to send Admin verification email"
      });
    }

    return res.status(200).json({
      success: true,
      message: "Admin OTP sent successfully"
    });

  } catch (error) {
    console.error(
      "Admin OTP Request Error:",
      error.message
    );

    return res.status(500).json({
      success: false,
      message: "Unable to request Admin OTP"
    });
  }
};

// Verify Admin Login OTP
const verifyAdminOTP = async (req, res) => {
  try {
    const { otp } = req.body || {};

    if (
      typeof otp !== "string" ||
      !/^\d{6}$/.test(otp)
    ) {
      return res.status(400).json({
        success: false,
        message: "A valid 6-digit OTP is required"
      });
    }

    const admin = await Admin.findOne({
      email: ADMIN_EMAIL
    }).select("+otpHash");

    if (!admin || !admin.isActive) {
      return res.status(401).json({
        success: false,
        message: "Admin account not found or inactive"
      });
    }

    if (!admin.otpHash || !admin.otpExpiresAt) {
      return res.status(400).json({
        success: false,
        message: "Please request a new OTP"
      });
    }

    if (admin.otpAttempts >= 5) {
      return res.status(429).json({
        success: false,
        message: "Maximum OTP attempts exceeded. Request a new OTP."
      });
    }

    if (admin.otpExpiresAt < new Date()) {
      admin.otpHash = null;
      admin.otpExpiresAt = null;
      admin.otpAttempts = 0;

      await admin.save();

      return res.status(400).json({
        success: false,
        message: "OTP has expired. Please request a new OTP."
      });
    }

    admin.otpAttempts += 1;

    if (hashOTP(otp) !== admin.otpHash) {
      await admin.save();

      return res.status(400).json({
        success: false,
        message: "Invalid OTP"
      });
    }

    if (!process.env.JWT_SECRET) {
      return res.status(500).json({
        success: false,
        message: "Server authentication is not configured"
      });
    }

    admin.otpHash = null;
    admin.otpExpiresAt = null;
    admin.otpAttempts = 0;
    admin.lastLoginAt = new Date();

    await admin.save();

    const token = jwt.sign(
      {
        id: admin._id,
        role: "admin"
      },
      process.env.JWT_SECRET,
      {
        expiresIn: "7d"
      }
    );

    return res.status(200).json({
      success: true,
      message: "Admin login successful",
      token,
      admin: {
        id: admin._id,
        email: admin.email
      }
    });

  } catch (error) {
    console.error(
      "Admin OTP Verification Error:",
      error.message
    );

    return res.status(500).json({
      success: false,
      message: "Admin login failed"
    });
  }
};

module.exports = {
  registerDoctor,
  verifyDoctorOTP,
  loginDoctor,
  loginHub,
  requestAdminOTP,
  verifyAdminOTP
};

// Doctor Password Reset - Request OTP
module.exports.requestDoctorPasswordResetOTP = async (req, res) => {
  try {
    const email = String(req.body?.email || "").trim().toLowerCase();

    if (!email) {
      return res.status(400).json({
        success: false,
        message: "Email is required"
      });
    }

    const doctor = await Doctor.findOne({
      email,
      isEmailVerified: true,
      approvalStatus: { $ne: "rejected" }
    });

    if (!doctor) {
      return res.status(200).json({
        success: true,
        message: "If the account exists, a password reset OTP has been sent."
      });
    }

    const otp = generateOTP();

    const otpHash = hashOTP(otp);

    doctor.passwordResetOtpHash = otpHash;
    doctor.passwordResetOtpExpiresAt = new Date(Date.now() + 5 * 60 * 1000);
    doctor.passwordResetOtpAttempts = 0;
    doctor.passwordResetOtpLastSentAt = new Date();

    await doctor.save();

    try {
      await sendPasswordResetOTPEmail(email, otp);
    } catch (emailError) {
      try {
        await Doctor.updateOne(
          {
            _id: doctor._id,
            passwordResetOtpHash: otpHash
          },
          {
            $set: {
              passwordResetOtpHash: null,
              passwordResetOtpExpiresAt: null,
              passwordResetOtpAttempts: 0,
              passwordResetOtpLastSentAt: null
            }
          }
        );
      } catch (cleanupError) {
        console.error(
          "Password reset OTP cleanup error:",
          cleanupError.message
        );
      }

      throw emailError;
    }

    return res.status(200).json({
      success: true,
      message: "Password reset OTP sent successfully."
    });
  } catch (error) {
    console.error("Doctor password reset OTP error:", error.message);
    return res.status(500).json({
      success: false,
      message: "Unable to process password reset request."
    });
  }
};

// Doctor Password Reset - Verify OTP and Set New Password
module.exports.resetDoctorPassword = async (req, res) => {
  try {
    const email = String(req.body?.email || "").trim().toLowerCase();
    const otp = String(req.body?.otp || "").trim();
    const newPassword = req.body?.newPassword;

    if (!email || !/^\d{6}$/.test(otp) ||
        typeof newPassword !== "string" || newPassword.length < 8) {
      return res.status(400).json({
        success: false,
        message: "Valid email, 6-digit OTP and password of at least 8 characters are required."
      });
    }

    const doctor = await Doctor.findOne({ email })
      .select("+passwordResetOtpHash");

    if (!doctor || !doctor.passwordResetOtpHash ||
        !doctor.passwordResetOtpExpiresAt ||
        doctor.passwordResetOtpExpiresAt.getTime() < Date.now()) {
      return res.status(400).json({
        success: false,
        message: "Invalid or expired password reset OTP."
      });
    }

    if (doctor.passwordResetOtpAttempts >= 5) {
      doctor.passwordResetOtpHash = null;
      doctor.passwordResetOtpExpiresAt = null;
      doctor.passwordResetOtpAttempts = 0;
      await doctor.save();

      return res.status(429).json({
        success: false,
        message: "Too many OTP attempts. Request a new OTP."
      });
    }

    doctor.passwordResetOtpAttempts += 1;

    if (hashOTP(otp) !== doctor.passwordResetOtpHash) {
      if (doctor.passwordResetOtpAttempts >= 5) {
        doctor.passwordResetOtpHash = null;
        doctor.passwordResetOtpExpiresAt = null;
        doctor.passwordResetOtpAttempts = 0;
      }

      await doctor.save();

      return res.status(400).json({
        success: false,
        message: "Invalid or expired password reset OTP."
      });
    }

    doctor.password = await bcrypt.hash(newPassword, 12);
    doctor.passwordResetOtpHash = null;
    doctor.passwordResetOtpExpiresAt = null;
    doctor.passwordResetOtpAttempts = 0;
    doctor.passwordResetOtpLastSentAt = null;

    await doctor.save();

    return res.status(200).json({
      success: true,
      message: "Password reset successfully. You can now log in."
    });
  } catch (error) {
    console.error("Doctor password reset error:", error.message);
    return res.status(500).json({
      success: false,
      message: "Password reset failed."
    });
  }
};
