const path = require("path");

// Load environment variables from backend/.env
require("dotenv").config({
  path: path.join(__dirname, ".env")
});

const express = require("express");
const { notFound, errorHandler } = require("./middleware/errorMiddleware");
const cors = require("cors");
const helmet = require("helmet");

const connectDB = require("./config/db");
const {
  runPatientFileCleanup
} = require("./services/patientFileCleanupExecutor");

// Route Imports
const authRoutes = require("./routes/authRoutes");
const noticeRoutes = require("./routes/noticeRoutes");
const siteContactRoutes = require("./routes/siteContactRoutes");
const medicineRoutes = require("./routes/medicineRoutes");
const testRoutes = require("./routes/testRoutes");
const patientRoutes = require("./routes/patientRoutes");
const adminRoutes = require("./routes/adminRoutes");
const hubRoutes = require("./routes/hubRoutes");
const doctorRoutes = require("./routes/doctorRoutes");
const scheduleRoutes = require("./routes/scheduleRoutes");
const queueRoutes = require("./routes/queueRoutes");
const prescriptionRoutes = require("./routes/prescriptionRoutes");
const visitRoutes = require("./routes/visitRoutes");
const uploadRoutes = require("./routes/uploadRoutes");

const app = express();

// Cleanup Scheduler Settings
const CLEANUP_INTERVAL_MS = 24 * 60 * 60 * 1000;

let cleanupSchedulerStarted = false;
let cleanupIsRunning = false;

// DRY RUN only: no files or database records will be deleted.
const runCleanupDryRun = async () => {
  if (cleanupIsRunning) {
    console.log(
      "[Cleanup Scheduler] Previous DRY RUN is still running. Skipping."
    );
    return;
  }

  cleanupIsRunning = true;

  try {
    console.log("[Cleanup Scheduler] Starting DRY RUN...");

    await runPatientFileCleanup({
      dryRun: true
    });

    console.log(
      "[Cleanup Scheduler] DRY RUN completed. No files were deleted."
    );
  } catch (error) {
    console.error(
      "[Cleanup Scheduler] DRY RUN failed:",
      error.message
    );
  } finally {
    cleanupIsRunning = false;
  }
};

// Start scheduler only once, after MongoDB connection.
const startPatientFileCleanupScheduler = () => {
  if (cleanupSchedulerStarted) {
    return;
  }

  cleanupSchedulerStarted = true;

  console.log(
    "[Cleanup Scheduler] Started. Mode: DRY RUN. Interval: 24 hours."
  );

  // First DRY RUN after server startup.
  void runCleanupDryRun();

  // Repeat every 24 hours.
  const cleanupTimer = setInterval(() => {
    void runCleanupDryRun();
  }, CLEANUP_INTERVAL_MS);

  // The Express server itself keeps Node.js running.
  if (typeof cleanupTimer.unref === "function") {
    cleanupTimer.unref();
  }
};



// Security and Middleware
app.use(helmet());

// CORS: allow local development origins and explicitly configured frontend origins.
const configuredCorsOrigins = (process.env.CORS_ORIGINS || "")
  .split(",")
  .map(origin => origin.trim())
  .filter(Boolean);

const allowedCorsOrigins = new Set(configuredCorsOrigins);

app.use(cors({
  origin(origin, callback) {
    if (!origin) {
      return callback(null, true);
    }

    const isLocalDevelopmentOrigin =
      /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin);

    if (isLocalDevelopmentOrigin || allowedCorsOrigins.has(origin)) {
      return callback(null, true);
    }

    return callback(null, false);
  },
  allowedHeaders: ["Content-Type", "Authorization"],
  methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"]
}));

app.use(express.json());

// Serve the public Homepage and frontend assets.
app.use(express.static(path.join(__dirname, "../frontend")));

// Home Route
app.get("/", (req, res) => {
  res.json({
    success: true,
    message: "Pulse Telemedicine Center API is running"
  });
});

// Health Check Route
app.get("/api/health", (req, res) => {
  res.json({
    success: true,
    status: "Healthy",
    service: "Pulse Telemedicine Center"
  });
});

// API Routes
app.use("/api/auth", authRoutes);
app.use("/api/notices", noticeRoutes);
app.use("/api/site-contact", siteContactRoutes);
app.use("/api/medicines", medicineRoutes);
app.use("/api/tests", testRoutes);
app.use("/api/patients", patientRoutes);
app.use("/api/admin", adminRoutes);
app.use("/api/hubs", hubRoutes);
app.use("/api/doctors", doctorRoutes);
app.use("/api/schedules", scheduleRoutes);
app.use("/api/queues", queueRoutes);
app.use("/api/prescriptions", prescriptionRoutes);
app.use("/api/visits", visitRoutes);
app.use("/api/uploads", uploadRoutes);

// Centralized safe error handling.
app.use(notFound);
app.use(errorHandler);

// Start Server
const startServer = async () => {
  try {
    // Connect MongoDB first.
    await connectDB();

    // Start cleanup scheduler only after successful DB connection.
    startPatientFileCleanupScheduler();

    const PORT = process.env.PORT || 5000;

    app.listen(PORT, () => {
      console.log(
        `Pulse Telemedicine Center server running on port ${PORT}`
      );
    });

  } catch (error) {
    console.error("Server startup failed:", error.message);
    process.exit(1);
  }
};

startServer();
