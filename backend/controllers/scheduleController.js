const Schedule = require("../models/Schedule");
const Doctor = require("../models/Doctor");
const Hub = require("../models/Hub");

const createSchedule = async (req, res) => {
  try {
    if (req.user.role !== "admin") {
      return res.status(403).json({
        success: false,
        message: "Only admin can create schedules"
      });
    }

    const {
      doctor,
      hub,
      date,
      startTime,
      endTime,
      maxPatients
    } = req.body;

    if (!doctor || !hub || !date || !startTime || !endTime) {
      return res.status(400).json({
        success: false,
        message: "Doctor, hub, date and time are required"
      });
    }

    const doctorRecord = await Doctor.findById(doctor);

    if (
      !doctorRecord ||
      doctorRecord.approvalStatus !== "approved" ||
      !doctorRecord.isActive
    ) {
      return res.status(400).json({
        success: false,
        message: "Doctor is not approved or active"
      });
    }

    const hubRecord = await Hub.findById(hub);

    if (!hubRecord || !hubRecord.isActive) {
      return res.status(400).json({
        success: false,
        message: "Hub not found or inactive"
      });
    }

    const patientLimit = maxPatients === undefined ? 20 : Number(maxPatients);

    if (!Number.isInteger(patientLimit) || patientLimit < 1) {
      return res.status(400).json({
        success: false,
        message: "Maximum patients must be a positive whole number"
      });
    }

    const dateValue = new Date(date);

    if (Number.isNaN(dateValue.getTime())) {
      return res.status(400).json({
        success: false,
        message: "Invalid schedule date"
      });
    }

    const timePattern = /^([01]\d|2[0-3]):[0-5]\d$/;

    if (
      !timePattern.test(startTime) ||
      !timePattern.test(endTime) ||
      startTime >= endTime
    ) {
      return res.status(400).json({
        success: false,
        message: "Invalid start or end time"
      });
    }

    const duplicate = await Schedule.findOne({
      doctor,
      hub,
      date: dateValue,
      startTime,
      endTime
    });

    if (duplicate) {
      return res.status(409).json({
        success: false,
        message: "This schedule already exists"
      });
    }

    const overlappingSchedule = await Schedule.findOne({
      doctor,
      date: dateValue,
      startTime: { $lt: endTime },
      endTime: { $gt: startTime }
    });

    if (overlappingSchedule) {
      return res.status(409).json({
        success: false,
        message: "Doctor already has an overlapping schedule on this date"
      });
    }

    const schedule = await Schedule.create({
      doctor,
      hub,
      date: dateValue,
      startTime,
      endTime,
      maxPatients: patientLimit
    });

    if (
      !doctorRecord.assignedHubs.some(
        id => String(id) === String(hub)
      )
    ) {
      doctorRecord.assignedHubs.push(hub);
      await doctorRecord.save();
    }

    return res.status(201).json({
      success: true,
      message: "Schedule created successfully",
      schedule
    });
  } catch (error) {
    return res.status(500).json({
      success: false,
      message: "Unable to create schedule"
    });
  }
};

const getDoctorSchedules = async (req, res) => {
  try {
    const doctorId = req.params.doctorId;

    if (
      req.user.role === "doctor" &&
      String(req.user.id || req.user._id) !== String(doctorId)
    ) {
      return res.status(403).json({
        success: false,
        message: "You can only view your own schedules"
      });
    }

    if (!["doctor", "admin", "hub"].includes(req.user.role)) {
      return res.status(403).json({
        success: false,
        message: "Access denied"
      });
    }

    const filter = { doctor: doctorId };

    if (req.user.role === "hub") {
      filter.hub = req.user.id || req.user._id;
    }

    const schedules = await Schedule.find(filter)
      .populate("doctor", "name degree")
      .populate("hub", "name address contactNumber")
      .sort({ date: 1, startTime: 1 });

    return res.status(200).json({
      success: true,
      count: schedules.length,
      schedules
    });
  } catch (error) {
    return res.status(500).json({
      success: false,
      message: "Unable to load doctor schedules"
    });
  }
};

const getHubSchedules = async (req, res) => {
  try {
    const hubId = req.params.hubId;

    if (
      req.user.role === "hub" &&
      String(req.user.id || req.user._id) !== String(hubId)
    ) {
      return res.status(403).json({
        success: false,
        message: "You can only view your own hub schedules"
      });
    }

    if (!["hub", "admin", "doctor"].includes(req.user.role)) {
      return res.status(403).json({
        success: false,
        message: "Access denied"
      });
    }

    const filter = { hub: hubId };

    if (req.user.role === "doctor") {
      filter.doctor = req.user.id || req.user._id;
    }

    const schedules = await Schedule.find(filter)
      .populate("doctor", "name degree")
      .populate("hub", "name address contactNumber")
      .sort({ date: 1, startTime: 1 });

    return res.status(200).json({
      success: true,
      count: schedules.length,
      schedules
    });
  } catch (error) {
    return res.status(500).json({
      success: false,
      message: "Unable to load hub schedules"
    });
  }
};

module.exports = {
  createSchedule,
  getDoctorSchedules,
  getHubSchedules
};
