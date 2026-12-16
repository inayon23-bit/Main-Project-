
const crypto = require("crypto");

const Patient = require("../models/Patient");
const Visit = require("../models/Visit");

const RETENTION_DAYS = 180;
const LOCK_LEASE_MS = 5 * 60 * 1000;
const DAY_IN_MS = 24 * 60 * 60 * 1000;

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

const getRetentionSettings = (options = {}) => {
  const now = options.now instanceof Date
    ? options.now
    : new Date();

  const retentionDays = Number.isInteger(options.retentionDays)
    ? options.retentionDays
    : RETENTION_DAYS;

  if (retentionDays < 1 || retentionDays > 3650) {
    throw new Error("Invalid retention period");
  }

  const cutoffDate = new Date(
    now.getTime() - retentionDays * DAY_IN_MS
  );

  return { now, retentionDays, cutoffDate };
};

// Dry Run only: no files or database records are deleted.
const previewPatientFileCleanup = async (options = {}) => {
  const { now, retentionDays, cutoffDate } =
    getRetentionSettings(options);

  const patients = await Patient.find({
    lastConsultationAt: {
      $ne: null,
      $lte: cutoffDate
    }
  }).select("_id patientId lastConsultationAt");

  if (patients.length === 0) {
    return {
      mode: "DRY_RUN",
      retentionDays,
      cutoffDate,
      eligiblePatients: 0,
      eligibleVisits: 0,
      eligibleFiles: 0,
      storedObjects: 0,
      estimatedBytes: 0,
      candidates: []
    };
  }

  const patientIds = patients.map((patient) => patient._id);

  const activePatientIds = await Visit.distinct("patient", {
    patient: { $in: patientIds },
    status: { $in: ["waiting", "in-progress"] }
  });

  const activePatientIdSet = new Set(
    activePatientIds.map((id) => String(id))
  );

  const eligiblePatients = patients.filter(
    (patient) => !activePatientIdSet.has(String(patient._id))
  );

  if (eligiblePatients.length === 0) {
    return {
      mode: "DRY_RUN",
      retentionDays,
      cutoffDate,
      eligiblePatients: 0,
      eligibleVisits: 0,
      eligibleFiles: 0,
      storedObjects: 0,
      estimatedBytes: 0,
      candidates: []
    };
  }

  const eligiblePatientIds = eligiblePatients.map(
    (patient) => patient._id
  );

  const visits = await Visit.find({
    patient: { $in: eligiblePatientIds },
    status: { $in: ["completed", "cancelled"] },
    "uploadedFiles.0": { $exists: true }
  }).select(
    "_id patient hub status visitDate uploadedFiles"
  );

  const patientMap = new Map(
    eligiblePatients.map((patient) => [
      String(patient._id),
      patient
    ])
  );

  const candidates = [];
  let eligibleFiles = 0;
  let storedObjects = 0;
  let estimatedBytes = 0;

  for (const visit of visits) {
    const patient = patientMap.get(String(visit.patient));

    if (!patient) continue;

    const visitFiles = [];

    for (const file of visit.uploadedFiles) {
      const copies = getStoredFileInfo(file);

      if (!copies) continue;

      eligibleFiles += 1;
      storedObjects += copies.length;

      const fileBytes = copies.reduce(
        (total, copy) => total + copy.bytes,
        0
      );

      estimatedBytes += fileBytes;

      visitFiles.push({
        fileId: String(file._id),
        originalName: file.originalName,
        uploadedAt: file.uploadedAt,
        storedObjects: copies.length,
        estimatedBytes: fileBytes
      });
    }

    if (visitFiles.length > 0) {
      candidates.push({
        patientId: patient.patientId,
        lastConsultationAt: patient.lastConsultationAt,
        visitId: String(visit._id),
        visitStatus: visit.status,
        fileCount: visitFiles.length,
        files: visitFiles
      });
    }
  }

  return {
    mode: "DRY_RUN",
    retentionDays,
    cutoffDate,
    eligiblePatients: eligiblePatients.length,
    eligibleVisits: candidates.length,
    eligibleFiles,
    storedObjects,
    estimatedBytes,
    candidates
  };
};

// Atomically acquire a temporary lock for one eligible patient.
const acquirePatientCleanupLock = async (
  patientId,
  options = {}
) => {
  const { now, cutoffDate } = getRetentionSettings(options);

  const leaseMs = Number.isInteger(options.leaseMs)
    ? options.leaseMs
    : LOCK_LEASE_MS;

  if (leaseMs < 1000 || leaseMs > 60 * 60 * 1000) {
    throw new Error("Invalid cleanup lock lease");
  }

  // Do not lock a patient who currently has an active visit.
  const activeVisit = await Visit.exists({
    patient: patientId,
    status: { $in: ["waiting", "in-progress"] }
  });

  if (activeVisit) return null;

  const token = crypto.randomUUID();
  const leaseUntil = new Date(now.getTime() + leaseMs);

  const patient = await Patient.findOneAndUpdate(
    {
      _id: patientId,
      lastConsultationAt: {
        $ne: null,
        $lte: cutoffDate
      },
      $and: [
        {
          $or: [
            { cleanupLockUntil: null },
            { cleanupLockUntil: { $lte: now } }
          ]
        },
        {
          $or: [
            { fileUploadLockUntil: null },
            { fileUploadLockUntil: { $lte: now } }
          ]
        }
      ]
    },
    {
      $set: {
        cleanupLockToken: token,
        cleanupLockUntil: leaseUntil
      }
    },
    {
      new: true
    }
  ).select("_id patientId lastConsultationAt cleanupLockUntil +cleanupLockToken");

  if (!patient) return null;

  // Recheck active visits after acquiring the lock.
  const activeVisitAfterLock = await Visit.exists({
    patient: patient._id,
    status: { $in: ["waiting", "in-progress"] }
  });

  if (activeVisitAfterLock) {
    await releasePatientCleanupLock(patient._id, token);
    return null;
  }

  return {
    patientId: String(patient._id),
    patientCode: patient.patientId,
    token,
    leaseUntil: patient.cleanupLockUntil
  };
};

// Extend the lease only if this process still owns the lock.
const renewPatientCleanupLock = async (
  patientId,
  token,
  options = {}
) => {
  if (!patientId || !token) {
    throw new Error("Patient ID and lock token are required");
  }

  const now = options.now instanceof Date
    ? options.now
    : new Date();

  const leaseMs = Number.isInteger(options.leaseMs)
    ? options.leaseMs
    : LOCK_LEASE_MS;

  if (leaseMs < 1000 || leaseMs > 60 * 60 * 1000) {
    throw new Error("Invalid cleanup lock lease");
  }

  const leaseUntil = new Date(now.getTime() + leaseMs);

  const patient = await Patient.findOneAndUpdate(
    {
      _id: patientId,
      cleanupLockToken: token,
      cleanupLockUntil: { $gt: now }
    },
    {
      $set: {
        cleanupLockUntil: leaseUntil
      }
    },
    {
      new: true
    }
  ).select("_id cleanupLockUntil");

  if (!patient) return null;

  return {
    patientId: String(patient._id),
    leaseUntil: patient.cleanupLockUntil
  };
};

// Release only the lock owned by the supplied token.
const releasePatientCleanupLock = async (
  patientId,
  token
) => {
  if (!patientId || !token) {
    throw new Error("Patient ID and lock token are required");
  }

  const result = await Patient.updateOne(
    {
      _id: patientId,
      cleanupLockToken: token
    },
    {
      $set: {
        cleanupLockUntil: null,
        cleanupLockToken: ""
      }
    }
  );

  return result.modifiedCount === 1;
};

// Atomically acquire a temporary lock before Hub file upload.
const acquirePatientFileUploadLock = async (
  patientId,
  options = {}
) => {
  const now = options.now instanceof Date
    ? options.now
    : new Date();

  const leaseMs = Number.isInteger(options.leaseMs)
    ? options.leaseMs
    : LOCK_LEASE_MS;

  if (leaseMs < 1000 || leaseMs > 60 * 60 * 1000) {
    throw new Error("Invalid upload lock lease");
  }

  const token = crypto.randomUUID();
  const leaseUntil = new Date(now.getTime() + leaseMs);

  const patient = await Patient.findOneAndUpdate(
    {
      _id: patientId,
      $and: [
        {
          $or: [
            { cleanupLockUntil: null },
            { cleanupLockUntil: { $lte: now } }
          ]
        },
        {
          $or: [
            { fileUploadLockUntil: null },
            { fileUploadLockUntil: { $lte: now } }
          ]
        }
      ]
    },
    {
      $set: {
        fileUploadLockToken: token,
        fileUploadLockUntil: leaseUntil
      }
    },
    {
      new: true
    }
  ).select("_id fileUploadLockUntil");

  if (!patient) return null;

  return {
    patientId: String(patient._id),
    token,
    leaseUntil: patient.fileUploadLockUntil
  };
};

// Renew an upload lock only while this process still owns it.
const renewPatientFileUploadLock = async (
  patientId,
  token,
  options = {}
) => {
  if (!patientId || !token) {
    throw new Error("Patient ID and upload lock token are required");
  }

  const now = options.now instanceof Date
    ? options.now
    : new Date();

  const leaseMs = Number.isInteger(options.leaseMs)
    ? options.leaseMs
    : LOCK_LEASE_MS;

  if (leaseMs < 1000 || leaseMs > 60 * 60 * 1000) {
    throw new Error("Invalid upload lock lease");
  }

  const leaseUntil = new Date(now.getTime() + leaseMs);

  const patient = await Patient.findOneAndUpdate(
    {
      _id: patientId,
      fileUploadLockToken: token,
      fileUploadLockUntil: { $gt: now }
    },
    {
      $set: {
        fileUploadLockUntil: leaseUntil
      }
    },
    {
      new: true
    }
  ).select("_id fileUploadLockUntil");

  if (!patient) return null;

  return {
    patientId: String(patient._id),
    leaseUntil: patient.fileUploadLockUntil
  };
};

// Release only the upload lock owned by the supplied token.
const releasePatientFileUploadLock = async (
  patientId,
  token
) => {
  if (!patientId || !token) {
    throw new Error("Patient ID and upload lock token are required");
  }

  const result = await Patient.updateOne(
    {
      _id: patientId,
      fileUploadLockToken: token
    },
    {
      $set: {
        fileUploadLockUntil: null,
        fileUploadLockToken: ""
      }
    }
  );

  return result.modifiedCount === 1;
};

module.exports = {
  previewPatientFileCleanup,
  acquirePatientCleanupLock,
  renewPatientCleanupLock,
  releasePatientCleanupLock,
  acquirePatientFileUploadLock,
  renewPatientFileUploadLock,
  releasePatientFileUploadLock
};
