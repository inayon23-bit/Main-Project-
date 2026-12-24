const mongoose = require("mongoose");
const Test = require("../models/Test");
const MasterSuggestion = require("../models/MasterSuggestion");

const normalizeTestName = (value) =>
  String(value ?? "").trim().replace(/\s+/g, " ").toLowerCase();

const cleanTestName = (value) =>
  String(value ?? "").trim().replace(/\s+/g, " ");

const escapeRegex = (value) =>
  String(value).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const isAdmin = (req) => req.user?.role === "admin";
const isDoctor = (req) => req.user?.role === "doctor";
const validId = (id) => mongoose.Types.ObjectId.isValid(id);

const findMatchingTest = async (name, excludeId = null) => {
  const filter = {
    normalizedTestName: normalizeTestName(name)
  };

  if (excludeId) filter._id = { $ne: excludeId };

  return Test.findOne(filter);
};

const submitTestSuggestion = async (req, res) => {
  try {
    if (!isDoctor(req)) {
      return res.status(403).json({
        success: false,
        message: "Only doctors can suggest tests"
      });
    }

    const { testName, category, description, preparationInstructions } = req.body;

    if (!testName || !cleanTestName(testName)) {
      return res.status(400).json({
        success: false,
        message: "Test name is required"
      });
    }

    const cleanName = cleanTestName(testName);
    const existingTest = await findMatchingTest(cleanName);

    if (existingTest && existingTest.isApproved && existingTest.isActive) {
      return res.status(200).json({
        success: true,
        message: "This test is already approved",
        test: existingTest
      });
    }

    const doctorId = req.user.id || req.user._id;

    const pendingSuggestions = await MasterSuggestion.find({
      type: "test",
      status: "pending",
      suggestedBy: doctorId
    });

    const pending = pendingSuggestions.find(
      item => normalizeTestName(item.name) === normalizeTestName(cleanName)
    ) || null;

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

const getTests = async (req, res) => {
  try {
    const filter = {};

    if (isDoctor(req)) {
      filter.isApproved = true;
      filter.isActive = true;
    } else if (isAdmin(req)) {
      if (req.query.status === "pending") filter.isApproved = false;
      if (req.query.status === "approved") filter.isApproved = true;
      if (req.query.active === "true") filter.isActive = true;
      if (req.query.active === "false") filter.isActive = false;
    } else {
      return res.status(403).json({
        success: false,
        message: "Access denied"
      });
    }

    if (req.query.search !== undefined && req.query.search !== "") {
      if (typeof req.query.search !== "string") {
        return res.status(400).json({
          success: false,
          message: "Invalid search query"
        });
      }

      const search = req.query.search.trim();

      if (search.length > 100) {
        return res.status(400).json({
          success: false,
          message: "Search query is too long"
        });
      }

      if (search) {
        filter.testName = {
          $regex: escapeRegex(search),
          $options: "i"
        };
      }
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

const addTest = async (req, res) => {
  try {
    if (!isAdmin(req)) {
      return res.status(403).json({
        success: false,
        message: "Only admin can add tests"
      });
    }

    const { testName, category, description, preparationInstructions } = req.body;

    if (!testName || !cleanTestName(testName)) {
      return res.status(400).json({
        success: false,
        message: "Test name is required"
      });
    }

    const cleanName = cleanTestName(testName);
    const existing = await findMatchingTest(cleanName);

    if (existing) {
      return res.status(409).json({
        success: false,
        message: "This test already exists"
      });
    }

    const test = await Test.create({
      testName: cleanName,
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

    if (error.code === 11000) {
      return res.status(409).json({
        success: false,
        message: "This test already exists"
      });
    }

    return res.status(500).json({
      success: false,
      message: "Unable to add test"
    });
  }
};

const getPendingTestSuggestions = async (req, res) => {
  try {
    if (!isAdmin(req)) {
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

const reviewTestSuggestion = async (req, res) => {
  try {
    if (!isAdmin(req)) {
      return res.status(403).json({
        success: false,
        message: "Only admin can review test suggestions"
      });
    }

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
      const existing = await findMatchingTest(suggestion.name);

      if (existing && !existing.isActive) {
        return res.status(409).json({
          success: false,
          message: "A matching inactive test exists. Reactivate it separately before approving this suggestion.",
          inactiveTest: true
        });
      }

      if (existing && !existing.isApproved) {
        return res.status(409).json({
          success: false,
          message: "A matching unapproved test record already exists. Please review that record first."
        });
      }

      if (!existing) {
        await Test.create({
          testName: cleanTestName(suggestion.name),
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

    if (error.code === 11000) {
      return res.status(409).json({
        success: false,
        message: "This test already exists"
      });
    }

    return res.status(500).json({
      success: false,
      message: "Unable to review test suggestion"
    });
  }
};

const editTest = async (req, res) => {
  try {
    if (!isAdmin(req)) {
      return res.status(403).json({
        success: false,
        message: "Admin access required"
      });
    }

    const { testId } = req.params;

    if (!validId(testId)) {
      return res.status(400).json({
        success: false,
        message: "Invalid test ID"
      });
    }

    const test = await Test.findById(testId);

    if (!test) {
      return res.status(404).json({
        success: false,
        message: "Test not found"
      });
    }

    const { testName, category, description, preparationInstructions } = req.body;

    if (!testName || !cleanTestName(testName)) {
      return res.status(400).json({
        success: false,
        message: "Test name is required"
      });
    }

    const cleanName = cleanTestName(testName);
    const duplicate = await findMatchingTest(cleanName, testId);

    if (duplicate) {
      return res.status(409).json({
        success: false,
        message: "Another test with the same name already exists"
      });
    }

    test.testName = cleanName;
    test.category = category || "General";
    test.description = description || "";
    test.preparationInstructions = preparationInstructions || "";

    await test.save();

    return res.status(200).json({
      success: true,
      message: "Test updated successfully",
      test
    });
  } catch (error) {
    console.error("Edit test error:", error.message);

    if (error.code === 11000) {
      return res.status(409).json({
        success: false,
        message: "This test already exists"
      });
    }

    return res.status(500).json({
      success: false,
      message: "Unable to update test"
    });
  }
};

const deactivateTest = async (req, res) => {
  try {
    if (!isAdmin(req)) {
      return res.status(403).json({
        success: false,
        message: "Admin access required"
      });
    }

    const { testId } = req.params;

    if (!validId(testId)) {
      return res.status(400).json({
        success: false,
        message: "Invalid test ID"
      });
    }

    const test = await Test.findById(testId);

    if (!test) {
      return res.status(404).json({
        success: false,
        message: "Test not found"
      });
    }

    test.isActive = false;
    await test.save();

    return res.status(200).json({
      success: true,
      message: "Test deactivated successfully",
      test
    });
  } catch (error) {
    console.error("Deactivate test error:", error.message);
    return res.status(500).json({
      success: false,
      message: "Unable to deactivate test"
    });
  }
};

const reactivateTest = async (req, res) => {
  try {
    if (!isAdmin(req)) {
      return res.status(403).json({
        success: false,
        message: "Admin access required"
      });
    }

    const { testId } = req.params;

    if (!validId(testId)) {
      return res.status(400).json({
        success: false,
        message: "Invalid test ID"
      });
    }

    const test = await Test.findById(testId);

    if (!test) {
      return res.status(404).json({
        success: false,
        message: "Test not found"
      });
    }

    if (!test.isApproved) {
      return res.status(409).json({
        success: false,
        message: "An unapproved test cannot be reactivated"
      });
    }

    const duplicate = await findMatchingTest(test.testName, testId);

    if (duplicate) {
      return res.status(409).json({
        success: false,
        message: "Another matching test record exists. Resolve the duplicate first."
      });
    }

    test.isActive = true;
    await test.save();

    return res.status(200).json({
      success: true,
      message: "Test reactivated successfully",
      test
    });
  } catch (error) {
    console.error("Reactivate test error:", error.message);
    return res.status(500).json({
      success: false,
      message: "Unable to reactivate test"
    });
  }
};

module.exports = {
  submitTestSuggestion,
  getTests,
  addTest,
  getPendingTestSuggestions,
  reviewTestSuggestion,
  editTest,
  deactivateTest,
  reactivateTest
};
