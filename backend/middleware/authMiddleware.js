const jwt = require("jsonwebtoken");

const Doctor = require("../models/Doctor");
const Hub = require("../models/Hub");
const Admin = require("../models/Admin");

const protect = async (req, res, next) => {
  try {
    const authHeader = req.headers.authorization;

    if (!authHeader || !authHeader.startsWith("Bearer ")) {
      return res.status(401).json({
        success: false,
        message: "Authentication required"
      });
    }

    const match = /^Bearer ([^\s]+)$/.exec(authHeader);
    if (!match) {
      return res.status(401).json({
        success: false,
        message: "Authentication required"
      });
    }
    const token = match[1];

    if (!process.env.JWT_SECRET) {
      return res.status(500).json({
        success: false,
        message: "Server authentication is not configured"
      });
    }

    const decoded = jwt.verify(
      token,
      process.env.JWT_SECRET,
      { algorithms: ["HS256"] }
    );

    if (!decoded.id || !decoded.role) {
      return res.status(401).json({
        success: false,
        message: "Invalid authentication token"
      });
    }

    // Verify doctor approval and account status
    if (decoded.role === "doctor") {
      const doctor = await Doctor.findById(decoded.id)
        .select("approvalStatus isActive assignedHubs");

      if (!doctor) {
        return res.status(401).json({
          success: false,
          message: "Doctor account not found"
        });
      }

      if (doctor.approvalStatus !== "approved") {
        return res.status(403).json({
          success: false,
          message: "Your account is waiting for admin approval"
        });
      }

      if (!doctor.isActive) {
        return res.status(403).json({
          success: false,
          message: "Your account is inactive"
        });
      }

      req.user = {
        ...decoded,
        assignedHubs: doctor.assignedHubs
      };

    // Verify Hub account status on every request
    } else if (decoded.role === "hub") {
      const hub = await Hub.findById(decoded.id)
        .select("-password");

      if (!hub) {
        return res.status(401).json({
          success: false,
          message: "Hub account not found"
        });
      }

      if (!hub.isActive) {
        return res.status(403).json({
          success: false,
          message: "Hub account is inactive"
        });
      }

      req.user = {
        id: hub._id,
        role: "hub",
        name: hub.name
      };

    // Verify Admin account status on every request
    } else if (decoded.role === "admin") {
      const admin = await Admin.findById(decoded.id)
        .select("email isActive");

      if (!admin) {
        return res.status(401).json({
          success: false,
          message: "Admin account not found"
        });
      }

      if (!admin.isActive) {
        return res.status(403).json({
          success: false,
          message: "Admin account is inactive"
        });
      }

      req.user = {
        id: admin._id,
        role: "admin",
        email: admin.email
      };

    } else {
      return res.status(401).json({
        success: false,
        message: "Invalid user role"
      });
    }

    next();

  } catch (error) {
    if (
      error.name === "JsonWebTokenError" ||
      error.name === "TokenExpiredError"
      || error.name === "CastError"
    ) {
      return res.status(401).json({
        success: false,
        message: "Invalid or expired token"
      });
    }

    console.error("Authentication Error:", error.message);

    return res.status(500).json({
      success: false,
      message: "Authentication failed"
    });
  }
};

module.exports = protect;