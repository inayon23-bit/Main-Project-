
const mongoose = require("mongoose");
const Notice = require("../models/Notice");

// Website-এর সবাই প্রকাশিত Notice দেখতে পারবেন
const getPublishedNotices = async (req, res) => {
  try {
    const notices = await Notice.find({
      isPublished: true,
      isActive: true,
      $and: [
        { $or: [{ startsAt: null }, { startsAt: { $lte: new Date() } }] },
        { $or: [{ expiresAt: null }, { expiresAt: { $gt: new Date() } }] }
      ]
    }).select("_id title message publishedAt startsAt expiresAt createdAt")
      .sort({ publishedAt: -1, createdAt: -1 });

    return res.status(200).json({
      success: true,
      count: notices.length,
      notices
    });
  } catch (error) {
    return res.status(500).json({
      success: false,
      message: "Unable to load published notices"
    });
  }
};

// Admin সব Notice দেখতে পারবেন
const getAllNotices = async (req, res) => {
  try {
    const notices = await Notice.find().sort({ createdAt: -1 });

    return res.status(200).json({
      success: true,
      count: notices.length,
      notices
    });
  } catch (error) {
    return res.status(500).json({
      success: false,
      message: "Unable to load notices"
    });
  }
};

// Admin নতুন Notice তৈরি করবেন
const createNotice = async (req, res) => {
  try {
    const { title, message, isPublished, isActive, startsAt, expiresAt } = req.body;

    if (
      typeof title !== "string" ||
      !title.trim() ||
      typeof message !== "string" ||
      !message.trim()
    ) {
      return res.status(400).json({
        success: false,
        message: "Notice title and message are required"
      });
    }

    if (isActive !== undefined && typeof isActive !== "boolean") {
      return res.status(400).json({ success: false, message: "isActive must be true or false" });
    }

    let startDate = null;
    if (startsAt !== undefined && startsAt !== null && startsAt !== "") {
      startDate = new Date(startsAt);
      if (Number.isNaN(startDate.getTime())) {
        return res.status(400).json({ success: false, message: "Invalid start date" });
      }
    }

    let expiryDate = null;

    if (expiresAt) {
      expiryDate = new Date(expiresAt);

      if (Number.isNaN(expiryDate.getTime())) {
        return res.status(400).json({
          success: false,
          message: "Invalid expiry date"
        });
      }
    }

    const publish = isPublished === true;

    const notice = await Notice.create({
      title: title.trim(),
      message: message.trim(),
      isPublished: publish,
      isActive: isActive !== false,
      publishedAt: publish ? new Date() : null,
      startsAt: startDate,
      expiresAt: expiryDate,
      createdBy: req.user.id || req.user._id
    });

    return res.status(201).json({
      success: true,
      message: "Notice created successfully",
      notice
    });
  } catch (error) {
    return res.status(500).json({
      success: false,
      message: "Unable to create notice"
    });
  }
};

// Admin Notice পরিবর্তন করবেন
const updateNotice = async (req, res) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) {
      return res.status(400).json({ success: false, message: "Invalid notice ID" });
    }

    const notice = await Notice.findById(req.params.id);

    if (!notice) {
      return res.status(404).json({
        success: false,
        message: "Notice not found"
      });
    }

    const { title, message, isPublished, isActive, startsAt, expiresAt } = req.body;

    if (title !== undefined) {
      if (typeof title !== "string" || !title.trim()) {
        return res.status(400).json({
          success: false,
          message: "Notice title cannot be empty"
        });
      }
      notice.title = title.trim();
    }

    if (message !== undefined) {
      if (typeof message !== "string" || !message.trim()) {
        return res.status(400).json({
          success: false,
          message: "Notice message cannot be empty"
        });
      }
      notice.message = message.trim();
    }

    if (isPublished !== undefined) {
      if (typeof isPublished !== "boolean") {
        return res.status(400).json({
          success: false,
          message: "isPublished must be true or false"
        });
      }

      if (isPublished && !notice.isPublished) {
        notice.publishedAt = new Date();
      }

      if (!isPublished) {
        notice.publishedAt = null;
      }

      notice.isPublished = isPublished;
    }

    if (isActive !== undefined) {
      if (typeof isActive !== "boolean") {
        return res.status(400).json({ success: false, message: "isActive must be true or false" });
      }
      notice.isActive = isActive;
    }

    if (startsAt !== undefined) {
      if (startsAt === null || startsAt === "") {
        notice.startsAt = null;
      } else {
        const startDate = new Date(startsAt);
        if (Number.isNaN(startDate.getTime())) {
          return res.status(400).json({ success: false, message: "Invalid start date" });
        }
        notice.startsAt = startDate;
      }
    }

    if (expiresAt !== undefined) {
      if (expiresAt === null || expiresAt === "") {
        notice.expiresAt = null;
      } else {
        const expiryDate = new Date(expiresAt);

        if (Number.isNaN(expiryDate.getTime())) {
          return res.status(400).json({
            success: false,
            message: "Invalid expiry date"
          });
        }

        notice.expiresAt = expiryDate;
      }
    }

    await notice.save();

    return res.status(200).json({
      success: true,
      message: "Notice updated successfully",
      notice
    });
  } catch (error) {
    return res.status(500).json({
      success: false,
      message: "Unable to update notice"
    });
  }
};

// Admin Notice মুছে ফেলবেন
const deleteNotice = async (req, res) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) {
      return res.status(400).json({ success: false, message: "Invalid notice ID" });
    }

    const notice = await Notice.findByIdAndDelete(req.params.id);

    if (!notice) {
      return res.status(404).json({
        success: false,
        message: "Notice not found"
      });
    }

    return res.status(200).json({
      success: true,
      message: "Notice deleted successfully"
    });
  } catch (error) {
    return res.status(500).json({
      success: false,
      message: "Unable to delete notice"
    });
  }
};

module.exports = {
  getPublishedNotices,
  getAllNotices,
  createNotice,
  updateNotice,
  deleteNotice
};
