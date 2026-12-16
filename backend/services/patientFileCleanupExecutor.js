const Patient = require("../models/Patient");
const Visit = require("../models/Visit");

const storageService = require("./storage/storageService");

const {
  previewPatientFileCleanup,
  acquirePatientCleanupLock,
  renewPatientCleanupLock,
  releasePatientCleanupLock
} = require("./patientFileCleanupService");

const LOCK_HEARTBEAT_MS = 60 * 1000;

const getStoredFileInfo = (file) => {
  if (!file) return null;

  const copies = [];

  if (
    file.optimized?.provider &&
    file.optimized?.key &&
    file.optimized?.isVerified === true
  ) {
    copies.push({
      provider: file.optimized.provider,
      key: file.optimized.key,
      providerAssetId: file.optimized.providerAssetId || "",
      resourceType: file.optimized.resourceType || "raw",
      accessType: file.optimized.accessType || "authenticated",
      format: file.optimized.format || "",
      bytes: file.optimized.bytes || 0
    });
  }

  for (const copy of [file.original, file.compressed]) {
    if (copy?.publicId) {
      copies.push({
        provider: "cloudinary",
        key: copy.publicId,
        providerAssetId: copy.assetId || "",
        resourceType: copy.resourceType || "raw",
        accessType: copy.type || "authenticated",
        format: copy.format || "",
        bytes: copy.bytes || 0
      });
    }
  }

  return copies.length > 0 ? copies : null;
};

const createLockLostError = () => {
  const error = new Error("Patient cleanup lock was lost");
  error.code = "PATIENT_CLEANUP_LOCK_LOST";
  return error;
};

const executePatientCleanup = async (patientCode, options = {}) => {
  const patient = await Patient.findOne({
    patientId: patientCode
  }).select("_id patientId lastConsultationAt");

  if (!patient) {
    return {
      patientCode,
      status: "skipped",
      reason: "Patient not found"
    };
  }

  const lock = await acquirePatientCleanupLock(
    patient._id,
    {
      retentionDays: options.retentionDays || 180
    }
  );

  if (!lock) {
    return {
      patientCode,
      status: "skipped",
      reason: "Patient is locked or not eligible"
    };
  }

  let heartbeat = null;
  let heartbeatTask = null;
  let renewalPromise = null;
  let lockLost = false;

  const renewLock = async () => {
    if (lockLost) throw createLockLostError();

    if (!renewalPromise) {
      renewalPromise = renewPatientCleanupLock(
        lock.patientId,
        lock.token
      ).finally(() => {
        renewalPromise = null;
      });
    }

    const renewed = await renewalPromise;

    if (!renewed) {
      lockLost = true;
      throw createLockLostError();
    }

    return true;
  };

  const ensureLock = async () => {
    if (lockLost) throw createLockLostError();
    await renewLock();
  };

  const stopHeartbeat = async () => {
    if (heartbeat) {
      clearInterval(heartbeat);
      heartbeat = null;
    }

    if (heartbeatTask) {
      await heartbeatTask;
    }
  };

  const result = {
    patientCode,
    status: "completed",
    deletedFiles: 0,
    failedFiles: 0,
    errors: []
  };

  try {
    // Keep the lock alive during long cleanup operations.
    heartbeat = setInterval(() => {
      if (heartbeatTask || lockLost) return;

      heartbeatTask = ensureLock()
        .catch((error) => {
          lockLost = true;
          console.error(
            "Cleanup heartbeat failed:",
            error.message
          );
        })
        .finally(() => {
          heartbeatTask = null;
        });
    }, LOCK_HEARTBEAT_MS);

    if (typeof heartbeat.unref === "function") {
      heartbeat.unref();
    }

    await ensureLock();

    const latestPatient = await Patient.findById(
      patient._id
    ).select("_id patientId lastConsultationAt");

    if (!latestPatient || !latestPatient.lastConsultationAt) {
      return {
        ...result,
        status: "skipped",
        reason: "Patient consultation history unavailable"
      };
    }

    const retentionDays = options.retentionDays || 180;

    const cutoffDate = new Date(
      Date.now() - retentionDays * 24 * 60 * 60 * 1000
    );

    if (latestPatient.lastConsultationAt > cutoffDate) {
      return {
        ...result,
        status: "skipped",
        reason: "Patient is no longer eligible"
      };
    }

    await ensureLock();

    const activeVisit = await Visit.exists({
      patient: patient._id,
      status: {
        $in: ["waiting", "in-progress"]
      }
    });

    if (activeVisit) {
      return {
        ...result,
        status: "skipped",
        reason: "Patient has an active visit"
      };
    }

    const visits = await Visit.find({
      patient: patient._id,
      status: {
        $in: ["completed", "cancelled"]
      },
      "uploadedFiles.0": {
        $exists: true
      }
    }).select("_id uploadedFiles");

    for (const visit of visits) {
      for (const file of visit.uploadedFiles) {
        const copies = getStoredFileInfo(file);

        if (!copies) continue;

        await ensureLock();

        // Mark the file pending before external deletion.
        const marked = await Visit.updateOne(
          {
            _id: visit._id,
            patient: patient._id,
            "uploadedFiles._id": file._id
          },
          {
            $set: {
              "uploadedFiles.$.deletionStatus": "pending",
              "uploadedFiles.$.deletionStartedAt": new Date()
            }
          }
        );

        if (marked.matchedCount !== 1) {
          continue;
        }

        try {
          // Delete all stored copies.
          // A retry can safely handle already deleted objects
          // because the Cloudinary adapter accepts "not found".
          for (const copy of copies) {
            await ensureLock();
            await storageService.deleteFile(copy);
          }

          // Remove MongoDB metadata only after all copies
          // have been successfully deleted.
          await ensureLock();

          const removed = await Visit.updateOne(
            {
              _id: visit._id,
              patient: patient._id,
              uploadedFiles: {
                $elemMatch: {
                  _id: file._id,
                  deletionStatus: "pending"
                }
              }
            },
            {
              $pull: {
                uploadedFiles: {
                  _id: file._id
                }
              }
            }
          );

          if (removed.modifiedCount === 1) {
            result.deletedFiles++;
          }

        } catch (error) {
          if (error.code === "PATIENT_CLEANUP_LOCK_LOST") {
            throw error;
          }

          result.failedFiles++;

          result.errors.push({
            visitId: String(visit._id),
            fileId: String(file._id),
            message: error.message
          });

          console.error(
            "Patient file cleanup failed:",
            error.message
          );

          // Keep the file metadata in pending state.
          // A future cleanup run can retry it.
        }
      }
    }

    if (result.failedFiles > 0) {
      result.status = "partially_completed";
    }

    return result;

  } catch (error) {
    result.status = "failed";

    result.errors.push({
      message: error.message
    });

    console.error(
      "Patient cleanup execution error:",
      error.message
    );

    return result;

  } finally {
    await stopHeartbeat();

    try {
      await releasePatientCleanupLock(
        lock.patientId,
        lock.token
      );
    } catch (error) {
      console.error(
        "Cleanup lock release failed:",
        error.message
      );
    }
  }
};

// Safe default: DRY RUN.
// Real deletion requires explicit dryRun: false.
const runPatientFileCleanup = async (options = {}) => {
  const dryRun = options.dryRun !== false;

  const preview = await previewPatientFileCleanup({
    retentionDays: options.retentionDays || 180
  });

  if (dryRun) {
    return {
      ...preview,
      executed: false,
      message: "DRY RUN: No files or database records were deleted"
    };
  }

  const patientCodes = [
    ...new Set(
      preview.candidates.map(item => item.patientId)
    )
  ];

  const results = [];

  for (const patientCode of patientCodes) {
    const result = await executePatientCleanup(
      patientCode,
      options
    );

    results.push(result);
  }

  return {
    mode: "EXECUTION",
    retentionDays: preview.retentionDays,
    candidatePatients: patientCodes.length,
    deletedFiles: results.reduce(
      (total, item) => total + (item.deletedFiles || 0),
      0
    ),
    failedFiles: results.reduce(
      (total, item) => total + (item.failedFiles || 0),
      0
    ),
    results
  };
};

module.exports = {
  runPatientFileCleanup
};
