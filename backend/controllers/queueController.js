
const mongoose = require("mongoose");

const Queue = require("../models/Queue");
const QueueCounter = require("../models/QueueCounter");
const Patient = require("../models/Patient");
const Doctor = require("../models/Doctor");
const Visit = require("../models/Visit");

const {
  acquirePatientFileUploadLock,
  renewPatientFileUploadLock,
  releasePatientFileUploadLock
} = require("../services/patientFileCleanupService");

const createHttpError = (message, statusCode) => {
  const error = new Error(message);
  error.statusCode = statusCode;
  return error;
};

// Mauritius server-local calendar date: YYYY-MM-DD
const getLocalSerialDate = date => {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");

  return `${year}-${month}-${day}`;
};

const createQueueEntry = async (req, res) => {
  let patientLock = null;
  let lockHeartbeat = null;
  let lockLost = false;
  let renewingLock = false;

  const confirmPatientLock = async () => {
    if (!patientLock || lockLost) {
      throw createHttpError("Patient operation lock lost", 423);
    }

    const renewed = await renewPatientFileUploadLock(
      patientLock.patientId,
      patientLock.token
    );

    if (!renewed) {
      lockLost = true;
      throw createHttpError("Patient operation lock lost", 423);
    }

    return true;
  };

  try {
    const { patientId, doctorId, visitType, hubComplaint } = req.body;

    if (
      hubComplaint !== undefined &&
      (typeof hubComplaint !== "string" || hubComplaint.length > 1000)
    ) {
      return res.status(400).json({
        success: false,
        message: "Invalid hub complaint"
      });
    }

    if (
      !patientId ||
      !doctorId ||
      !["new", "follow-up"].includes(visitType)
    ) {
      return res.status(400).json({
        success: false,
        message: "Patient, doctor and valid visit type are required"
      });
    }

    if (!["hub", "admin"].includes(req.user.role)) {
      return res.status(403).json({
        success: false,
        message: "Only hubs and admins can create queue entries"
      });
    }

    if (
      !mongoose.isValidObjectId(patientId) ||
      !mongoose.isValidObjectId(doctorId)
    ) {
      return res.status(400).json({
        success: false,
        message: "Invalid patient or doctor ID"
      });
    }

    const patient = await Patient.findById(patientId);

    if (!patient) {
      return res.status(404).json({
        success: false,
        message: "Patient not found"
      });
    }

    const hubId =
      req.user.role === "hub"
        ? (req.user.id || req.user._id)
        : req.body.hubId;

    if (
      !hubId ||
      !mongoose.isValidObjectId(hubId) ||
      String(patient.hub) !== String(hubId)
    ) {
      return res.status(403).json({
        success: false,
        message: "Patient does not belong to this hub"
      });
    }

    const doctor = await Doctor.findById(doctorId);

    if (
      !doctor ||
      doctor.approvalStatus !== "approved" ||
      !doctor.isActive
    ) {
      return res.status(400).json({
        success: false,
        message: "Doctor is not approved or active"
      });
    }

    if (
      !(doctor.assignedHubs || []).some(
        id => String(id) === String(hubId)
      )
    ) {
      return res.status(403).json({
        success: false,
        message: "Doctor is not assigned to this hub"
      });
    }

    patientLock = await acquirePatientFileUploadLock(patient._id);

    if (!patientLock) {
      return res.status(423).json({
        success: false,
        message: "Patient is temporarily locked. Please try again shortly."
      });
    }

    lockHeartbeat = setInterval(async () => {
      if (renewingLock || lockLost) return;

      renewingLock = true;

      try {
        const renewed = await renewPatientFileUploadLock(
          patientLock.patientId,
          patientLock.token
        );

        if (!renewed) {
          lockLost = true;
          console.error("Patient operation lock renewal failed");
        }
      } catch (error) {
        lockLost = true;
        console.error(
          "Patient operation lock heartbeat error:",
          error.message
        );
      } finally {
        renewingLock = false;
      }
    }, 60 * 1000);

    if (typeof lockHeartbeat.unref === "function") {
      lockHeartbeat.unref();
    }

    await confirmPatientLock();

    const now = new Date();
    const serialDate = getLocalSerialDate(now);

    const dayStart = new Date(now);
    dayStart.setHours(0, 0, 0, 0);

    const dayEnd = new Date(now);
    dayEnd.setHours(23, 59, 59, 999);

    const counterId = `${doctorId}:${hubId}:${serialDate}`;

    let createdQueue = null;
    let createdVisit = null;

    // Retry if concurrent requests initialize the same counter.
    for (let attempt = 1; attempt <= 3; attempt++) {
      const session = await mongoose.startSession();

      try {
        await session.withTransaction(async () => {
          await confirmPatientLock();

          let counter = await QueueCounter.findById(counterId)
            .session(session);

          // Initialize from existing queue entries for this
          // doctor, hub and local calendar day.
          // Legacy entries without serialDate are included.
          if (!counter) {
            const lastEntry = await Queue.findOne({
              doctor: doctorId,
              hub: hubId,
              visitDate: {
                $gte: dayStart,
                $lte: dayEnd
              }
            })
              .sort({ serialNumber: -1 })
              .select("serialNumber")
              .session(session)
              .lean();

            const initialSequence = lastEntry
              ? Number(lastEntry.serialNumber)
              : 0;

            await QueueCounter.create(
              [{
                _id: counterId,
                sequence: initialSequence
              }],
              { session }
            );
          }

          await confirmPatientLock();

          // Atomic increment: concurrent requests receive
          // different sequence numbers.
          const updatedCounter = await QueueCounter.findOneAndUpdate(
            { _id: counterId },
            { $inc: { sequence: 1 } },
            {
              returnDocument: "after",
              session,
              runValidators: true
            }
          );

          if (!updatedCounter) {
            throw new Error("Unable to generate queue serial number");
          }

          const serialNumber = updatedCounter.sequence;

          await confirmPatientLock();

          const [queue] = await Queue.create(
            [{
              patient: patient._id,
              doctor: doctorId,
              hub: hubId,
              serialNumber,
              serialDate,
              visitType,
              visitDate: now
            }],
            { session }
          );

          await confirmPatientLock();

          const [visit] = await Visit.create(
            [{
              patient: patient._id,
              doctor: doctorId,
              hub: hubId,
              queue: queue._id,
              visitType,
              patientSnapshot: {
                name: patient.name,
                age: patient.age
              },
              hubComplaint: (hubComplaint || "").trim(),
              chiefComplaint: "",
              vitals: {
                bloodPressure: patient.bloodPressure || "",
                bp: patient.bp || "",
                pulseRate: patient.pulseRate || "",
                diabetes: patient.diabetes || ""
              },
              status: "waiting",
              visitDate: now,
              createdBy: hubId
            }],
            { session }
          );

          queue.visit = visit._id;
          await queue.save({ session });

          createdQueue = queue;
          createdVisit = visit;
        });

        // Transaction committed successfully.
        break;

      } catch (error) {
        // A concurrent request may have created the counter
        // after this transaction checked that it did not exist.
        if (error.code === 11000 && attempt < 3) {
          continue;
        }

        throw error;

      } finally {
        await session.endSession();
      }
    }

    if (!createdQueue || !createdVisit) {
      throw new Error("Queue transaction did not complete");
    }

    return res.status(201).json({
      success: true,
      message: "Patient added to waiting list and visit created",
      queue: createdQueue,
      visit: createdVisit
    });

  } catch (error) {
    console.error("Create Queue and Visit Error:", error.message);

    return res.status(error.statusCode || 500).json({
      success: false,
      message: error.statusCode === 423
        ? "Patient is temporarily locked. Please try again shortly."
        : "Unable to create queue entry and visit"
    });

  } finally {
    if (lockHeartbeat) {
      clearInterval(lockHeartbeat);
    }

    if (patientLock) {
      try {
        await releasePatientFileUploadLock(
          patientLock.patientId,
          patientLock.token
        );
      } catch (releaseError) {
        console.error(
          "Patient operation lock release error:",
          releaseError.message
        );
      }
    }
  }
};

const getWaitingList = async (req, res) => {
  try {
    const { hubId, doctorId, date } = req.query;

    if (
      (hubId && !mongoose.isValidObjectId(hubId)) ||
      (doctorId && !mongoose.isValidObjectId(doctorId))
    ) {
      return res.status(400).json({
        success: false,
        message: "Invalid hub or doctor ID"
      });
    }

    const filter = {};

    if (req.user.role === "hub") {
      filter.hub = req.user.id || req.user._id;

    } else if (req.user.role === "doctor") {
      filter.doctor = req.user.id || req.user._id;

      const assignedHubs = (req.user.assignedHubs || [])
        .map(id => String(id));

      if (hubId && !assignedHubs.includes(String(hubId))) {
        return res.status(403).json({
          success: false,
          message: "You are not assigned to this hub"
        });
      }

      if (hubId) {
        filter.hub = hubId;
      }

    } else if (req.user.role === "admin") {
      if (hubId) filter.hub = hubId;
      if (doctorId) filter.doctor = doctorId;

    } else {
      return res.status(403).json({
        success: false,
        message: "Access denied"
      });
    }

    if (date) {
      const selectedDate = new Date(date);

      if (Number.isNaN(selectedDate.getTime())) {
        return res.status(400).json({
          success: false,
          message: "Invalid date"
        });
      }

      const start = new Date(selectedDate);
      start.setHours(0, 0, 0, 0);

      const end = new Date(selectedDate);
      end.setHours(23, 59, 59, 999);

      filter.visitDate = {
        $gte: start,
        $lte: end
      };
    }

    const queues = await Queue.find(filter)
      .populate("patient", "patientId name age")
      .populate("doctor", "name degree")
      .populate("hub", "name address")
      .populate("visit", "visitType hubComplaint status visitDate")
      .sort({
        visitDate: 1,
        serialNumber: 1
      });

    const safeQueues = queues.map(item => {
      const data = item.toObject();

      if (data.patient) {
        delete data.patient.mobile;
      }

      return data;
    });

    return res.status(200).json({
      success: true,
      count: safeQueues.length,
      queues: safeQueues
    });

  } catch (error) {
    console.error("Get Waiting List Error:", error.message);

    return res.status(500).json({
      success: false,
      message: "Unable to load waiting list"
    });
  }
};

const updateQueueStatus = async (req, res) => {
  const session = await mongoose.startSession();

  try {
    const { status } = req.body;

    const allowedStatuses = [
      "in-progress",
      "completed",
      "cancelled"
    ];

    if (!allowedStatuses.includes(status)) {
      return res.status(400).json({
        success: false,
        message: "Invalid queue status"
      });
    }

    let updatedQueue = null;

    await session.withTransaction(async () => {
      const entry = await Queue.findById(req.params.queueId)
        .session(session);

      if (!entry) {
        throw createHttpError("Queue entry not found", 404);
      }

      const role = req.user.role;
      const userId = String(req.user.id || req.user._id);

      if (
        role === "hub" &&
        userId !== String(entry.hub)
      ) {
        throw createHttpError("Access denied", 403);
      }

      if (
        role === "doctor" &&
        userId !== String(entry.doctor)
      ) {
        throw createHttpError("Access denied", 403);
      }

      if (!["hub", "doctor", "admin"].includes(role)) {
        throw createHttpError("Access denied", 403);
      }

      if (
        entry.status === "completed" ||
        entry.status === "cancelled"
      ) {
        throw createHttpError(
          "This queue entry is already closed",
          400
        );
      }

      // Update linked Visit inside the same transaction.
      if (entry.visit) {
        const linkedVisit = await Visit.findById(entry.visit)
          .session(session);

        if (!linkedVisit) {
          throw createHttpError(
            "Linked visit record not found",
            409
          );
        }

        linkedVisit.status = status;
        await linkedVisit.save({ session });
      }

      entry.status = status;

      if (status === "cancelled") {
        entry.cancelledAt = new Date();
      }

      await entry.save({ session });

      updatedQueue = entry;
    });

    return res.status(200).json({
      success: true,
      message: "Queue and visit status updated",
      queue: updatedQueue
    });

  } catch (error) {
    console.error("Update Queue Status Error:", error.message);

    return res.status(error.statusCode || 500).json({
      success: false,
      message: error.statusCode
        ? error.message
        : "Unable to update queue status"
    });

  } finally {
    await session.endSession();
  }
};

module.exports = {
  createQueueEntry,
  getWaitingList,
  updateQueueStatus
};
