
const Test = require("../models/Test");
const MasterSuggestion = require("../models/MasterSuggestion");

// Doctor: নতুন টেস্টের প্রস্তাব পাঠাবেন
const submitTestSuggestion = async (req, res) => {
  try {
    if (req.user.role !== "doctor") {
      return res.status(403).json({
        success: false,
        message: "Only doctors can suggest tests"
      });
    }

    const { testName, category, description, preparationInstructions } = req.body;

    if (!testName || !testName.trim()) {
      return res.status(400).json({
        success: false,
        message: "Test name is required"
      });
    }

    const cleanName = testName.trim();

    const existingTest = await Test.findOne({
      testName: { $regex: `^${cleanName}$`, $options: "i" },
      isApproved: true,
      isActive: true
    });

    if (existingTest) {
      return res.status(200).json({
        success: true,
        message: "This test is already approved",
        test: existingTest
      });
    }

    const doctorId = req.user.id || req.user._id;

    const pending = await MasterSuggestion.findOne({
      type: "test",
      status: "pending",
      suggestedBy: doctorId,
      name: cleanName
    });

    if (pending) {
      return res.status(200).json({
        success: true,
        message: "This test suggestion is already pending",
        suggestionId: pending._id
      });
    }

    const suggestion = await MasterSuggestion.create({
      type: "test",
      name: cleanName,
      details: {
        category: category || "General",
        description: description || "",
        preparationInstructions: preparationInstructions || ""
      },
      suggestedBy: doctorId
    });

    return res.status(201).json({
      success: true,
      message: "Test suggestion sent to admin",
      suggestionId: suggestion._id
    });
  } catch (error) {
    console.error("Test suggestion error:", error.message);

    return res.status(500).json({
      success: false,
      message: "Unable to save test suggestion"
    });
  }
};

// Doctor ও Admin: টেস্টের তালিকা দেখা ও সার্চ
const getTests = async (req, res) => {
  try {
    const filter = {};

    if (req.user.role === "doctor") {
      filter.isApproved = true;
      filter.isActive = true;
    } else if (req.user.role === "admin") {
      if (req.query.status === "pending") {
        filter.isApproved = false;
      }

      if (req.query.status === "approved") {
        filter.isApproved = true;
      }

      if (req.query.active === "true") {
        filter.isActive = true;
      }

      if (req.query.active === "false") {
        filter.isActive = false;
      }
    } else {
      return res.status(403).json({
        success: false,
        message: "Access denied"
      });
    }

    if (req.query.search) {
      filter.testName = {
        $regex: req.query.search.trim(),
        $options: "i"
      };
    }

    const tests = await Test.find(filter).sort({ testName: 1 });

    return res.status(200).json({
      success: true,
      count: tests.length,
      tests
    });
  } catch (error) {
    console.error("Get tests error:", error.message);

    return res.status(500).json({
      success: false,
      message: "Unable to load tests"
    });
  }
};

// Admin: সরাসরি নতুন টেস্ট যোগ করবেন
const addTest = async (req, res) => {
  try {
    if (req.user.role !== "admin") {
      return res.status(403).json({
        success: false,
        message: "Only admin can add tests"
      });
    }

    const {
      testName,
      category,
      description,
      preparationInstructions
    } = req.body;

    if (!testName || !testName.trim()) {
      return res.status(400).json({
        success: false,
        message: "Test name is required"
      });
    }

    const existing = await Test.findOne({
      testName: { $regex: `^${testName.trim()}$`, $options: "i" }
    });

    if (existing) {
      return res.status(409).json({
        success: false,
        message: "This test already exists"
      });
    }

    const test = await Test.create({
      testName: testName.trim(),
      category: category || "General",
      description: description || "",
      preparationInstructions: preparationInstructions || "",
      isApproved: true,
      isActive: true
    });

    return res.status(201).json({
      success: true,
      message: "Test added successfully",
      test
    });
  } catch (error) {
    console.error("Add test error:", error.message);

    return res.status(500).json({
      success: false,
      message: "Unable to add test"
    });
  }
};

// Admin: ডাক্তারদের pending প্রস্তাব দেখা
const getPendingTestSuggestions = async (req, res) => {
  try {
    if (req.user.role !== "admin") {
      return res.status(403).json({
        success: false,
        message: "Only admin can view pending test suggestions"
      });
    }

    const suggestions = await MasterSuggestion.find({
      type: "test",
      status: "pending"
    })
      .populate("suggestedBy", "name degree email")
      .sort({ createdAt: -1 });

    return res.status(200).json({
      success: true,
      count: suggestions.length,
      suggestions
    });
  } catch (error) {
    console.error("Pending test suggestions error:", error.message);

    return res.status(500).json({
      success: false,
      message: "Unable to load test suggestions"
    });
  }
};

// Admin: প্রস্তাব অনুমোদন বা বাতিল
const reviewTestSuggestion = async (req, res) => {
  try {
    const { status, reviewNote } = req.body;

    if (!["approved", "rejected"].includes(status)) {
      return res.status(400).json({
        success: false,
        message: "Status must be approved or rejected"
      });
    }

    const suggestion = await MasterSuggestion.findOne({
      _id: req.params.suggestionId,
      type: "test",
      status: "pending"
    });

    if (!suggestion) {
      return res.status(404).json({
        success: false,
        message: "Pending test suggestion not found"
      });
    }

    if (status === "approved") {
      const details = suggestion.details || {};

      const existing = await Test.findOne({
        testName: {
          $regex: `^${suggestion.name}$`,
          $options: "i"
        }
      });

      if (existing) {
        existing.category = details.category || existing.category;
        existing.description = details.description || existing.description;
        existing.preparationInstructions =
          details.preparationInstructions || existing.preparationInstructions;
        existing.isApproved = true;
        existing.isActive = true;
        await existing.save();
      } else {
        await Test.create({
          testName: suggestion.name,
          category: details.category || "General",
          description: details.description || "",
          preparationInstructions: details.preparationInstructions || "",
          isApproved: true,
          isActive: true,
          suggestedBy: suggestion.suggestedBy
        });
      }
    }

    suggestion.status = status;
    suggestion.reviewedBy = req.user.id || req.user._id;
    suggestion.reviewedAt = new Date();
    suggestion.reviewNote = reviewNote || "";

    await suggestion.save();

    return res.status(200).json({
      success: true,
      message: "Test suggestion " + status,
      suggestion
    });
  } catch (error) {
    console.error("Review test suggestion error:", error.message);

    return res.status(500).json({
      success: false,
      message: "Unable to review test suggestion"
    });
  }
};

module.exports = {
  submitTestSuggestion,
  getTests,
  addTest,
  getPendingTestSuggestions,
  reviewTestSuggestion
};
