require("dotenv").config();

const mongoose = require("mongoose");

const Doctor = require("../models/Doctor");
const Test = require("../models/Test");
const MasterSuggestion = require("../models/MasterSuggestion");

const {
  submitTestSuggestion,
  getTests,
  addTest,
  getPendingTestSuggestions,
  reviewTestSuggestion,
  editTest,
  deactivateTest,
  reactivateTest
} = require("../controllers/testController");

function mockResponse() {
  return {
    statusCode: 200,
    body: null,
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(data) {
      this.body = data;
      return this;
    }
  };
}

async function call(handler, req) {
  const res = mockResponse();
  await handler(req, res);
  return res;
}

async function main() {
  const suffix = Date.now().toString();

  let doctor;
  const testIds = [];
  const suggestionIds = [];

  try {
    if (!process.env.MONGODB_URI) {
      throw new Error("MONGODB_URI is missing");
    }

    await mongoose.connect(process.env.MONGODB_URI);
    console.log("MONGODB CONNECTION: PASS");

    const documentData = {
      original: {
        public_id: `test-investigation-${suffix}`,
        resource_type: "raw",
        type: "test"
      }
    };

    doctor = await Doctor.create({
      name: "TEST Investigation Doctor",
      degree: "MBBS",
      bmdcNumber: `TEST-INV-${suffix}`,
      email: `test_investigation_${suffix}@example.com`,
      whatsapp: "000000002",
      password: "TestPassword123",
      bmdcCertificate: documentData,
      nidDocument: documentData,
      approvalStatus: "approved",
      isActive: true
    });

    const doctorUser = {
      id: String(doctor._id),
      _id: doctor._id,
      role: "doctor"
    };

    const adminUser = {
      id: String(new mongoose.Types.ObjectId()),
      role: "admin"
    };

    console.log("TEST DOCTOR CREATED: PASS");

    // 1. Non-doctor cannot submit a suggestion
    let result = await call(submitTestSuggestion, {
      user: { role: "hub" },
      body: {}
    });

    if (result.statusCode !== 403) {
      throw new Error("Non-doctor suggestion access was not blocked");
    }

    console.log("NON-DOCTOR SUGGESTION BLOCK: PASS");

    // 2. Test name is required
    result = await call(submitTestSuggestion, {
      user: doctorUser,
      body: {}
    });

    if (result.statusCode !== 400) {
      throw new Error("Missing test name was not rejected");
    }

    console.log("REQUIRED TEST NAME: PASS");

    // 3. Doctor submits a new test suggestion
    const suggestedName = `TEST Suggested Investigation ${suffix}`;

    result = await call(submitTestSuggestion, {
      user: doctorUser,
      body: {
        testName: suggestedName,
        category: "Blood",
        description: "Test description",
        preparationInstructions: "Fasting required"
      }
    });

    if (result.statusCode !== 201 || !result.body.suggestionId) {
      throw new Error("Doctor test suggestion failed");
    }

    const suggestionId = result.body.suggestionId;
    suggestionIds.push(suggestionId);

    const savedSuggestion = await MasterSuggestion.findById(suggestionId);

    if (
      !savedSuggestion ||
      savedSuggestion.type !== "test" ||
      savedSuggestion.status !== "pending" ||
      savedSuggestion.details.category !== "Blood" ||
      savedSuggestion.details.preparationInstructions !== "Fasting required"
    ) {
      throw new Error("Test suggestion was not saved correctly");
    }

    console.log("DOCTOR TEST SUGGESTION: PASS");

    // 4. Duplicate pending suggestion
    result = await call(submitTestSuggestion, {
      user: doctorUser,
      body: { testName: suggestedName }
    });

    if (
      result.statusCode !== 200 ||
      String(result.body.suggestionId) !== String(suggestionId)
    ) {
      throw new Error("Duplicate pending suggestion was not detected");
    }

    console.log("DUPLICATE PENDING SUGGESTION: PASS");

    // Case and repeated-whitespace duplicate test
    const normalizedDuplicateName = "  " + suggestedName.replace(/\s+/g, "   ").toUpperCase() + "  ";

    result = await call(submitTestSuggestion, {
      user: doctorUser,
      body: { testName: normalizedDuplicateName }
    });

    if (
      result.statusCode !== 200 ||
      String(result.body.suggestionId) !== String(suggestionId)
    ) {
      throw new Error("Normalized duplicate pending suggestion was not detected");
    }

    console.log("NORMALIZED DUPLICATE PENDING SUGGESTION: PASS");

    // 5. Existing approved test
    const existingTest = await Test.create({
      testName: `TEST Existing Investigation ${suffix}`,
      category: "Blood",
      isApproved: true,
      isActive: true
    });

    testIds.push(existingTest._id);

    result = await call(submitTestSuggestion, {
      user: doctorUser,
      body: {
        testName: `test existing investigation ${suffix}`
      }
    });

    if (
      result.statusCode !== 200 ||
      !result.body.message.includes("already approved")
    ) {
      throw new Error("Existing approved test was not detected");
    }

    console.log("EXISTING APPROVED TEST: PASS");

    // 6. Create records for list filtering
    const approvedActive = await Test.create({
      testName: `TEST Alpha Investigation ${suffix}`,
      category: "Blood",
      isApproved: true,
      isActive: true
    });

    const pendingActive = await Test.create({
      testName: `TEST Beta Investigation ${suffix}`,
      category: "Urine",
      isApproved: false,
      isActive: true
    });

    const approvedInactive = await Test.create({
      testName: `TEST Gamma Investigation ${suffix}`,
      category: "Imaging",
      isApproved: true,
      isActive: false
    });

    testIds.push(
      approvedActive._id,
      pendingActive._id,
      approvedInactive._id
    );

    // 7. Unauthorized list access
    result = await call(getTests, {
      user: { role: "hub" },
      query: {}
    });

    if (result.statusCode !== 403) {
      throw new Error("Unauthorized test list access was not blocked");
    }

    console.log("TEST LIST ACCESS CONTROL: PASS");

    // 8. Doctor sees approved and active tests only
    result = await call(getTests, {
      user: doctorUser,
      query: {}
    });

    if (
      result.statusCode !== 200 ||
      result.body.tests.some(item => !item.isApproved || !item.isActive) ||
      !result.body.tests.some(
        item => String(item._id) === String(approvedActive._id)
      ) ||
      result.body.tests.some(
        item =>
          String(item._id) === String(pendingActive._id) ||
          String(item._id) === String(approvedInactive._id)
      )
    ) {
      throw new Error("Doctor test visibility rules failed");
    }

    console.log("DOCTOR APPROVED TEST FILTER: PASS");

    // 9. Admin pending filter
    result = await call(getTests, {
      user: adminUser,
      query: { status: "pending" }
    });

    if (
      result.statusCode !== 200 ||
      !result.body.tests.some(
        item => String(item._id) === String(pendingActive._id)
      )
    ) {
      throw new Error("Admin pending test filter failed");
    }

    console.log("ADMIN PENDING TEST FILTER: PASS");

    // 10. Admin approved filter
    result = await call(getTests, {
      user: adminUser,
      query: { status: "approved" }
    });

    if (
      result.statusCode !== 200 ||
      !result.body.tests.some(
        item => String(item._id) === String(approvedActive._id)
      )
    ) {
      throw new Error("Admin approved test filter failed");
    }

    console.log("ADMIN APPROVED TEST FILTER: PASS");

    // 11. Admin inactive filter
    result = await call(getTests, {
      user: adminUser,
      query: { active: "false" }
    });

    if (
      result.statusCode !== 200 ||
      !result.body.tests.some(
        item => String(item._id) === String(approvedInactive._id)
      )
    ) {
      throw new Error("Admin inactive test filter failed");
    }

    console.log("ADMIN INACTIVE TEST FILTER: PASS");

    // 12. Test search
    result = await call(getTests, {
      user: adminUser,
      query: { search: `Alpha Investigation ${suffix}` }
    });

    if (
      result.statusCode !== 200 ||
      !result.body.tests.some(
        item => String(item._id) === String(approvedActive._id)
      )
    ) {
      throw new Error("Test search failed");
    }

    console.log("TEST SEARCH: PASS");

    // 13. Doctor cannot add a test directly
    result = await call(addTest, {
      user: doctorUser,
      body: { testName: `TEST Unauthorized ${suffix}` }
    });

    if (result.statusCode !== 403) {
      throw new Error("Doctor was able to add a test directly");
    }

    console.log("DOCTOR DIRECT ADD BLOCK: PASS");

    // 14. Admin adds a test
    result = await call(addTest, {
      user: adminUser,
      body: {
        testName: `TEST Admin Added ${suffix}`,
        category: "Blood",
        description: "Admin test",
        preparationInstructions: "No special preparation"
      }
    });

    if (result.statusCode !== 201 || !result.body.test) {
      throw new Error("Admin test creation failed");
    }

    testIds.push(result.body.test._id);

    const adminTest = await Test.findById(result.body.test._id);

    if (!adminTest || !adminTest.isApproved || !adminTest.isActive) {
      throw new Error("Admin test was not approved and activated");
    }

    console.log("ADMIN TEST CREATION: PASS");

    // E11000: Admin addTest duplicate-key handling
    const originalCreate = Test.create;
    let addE11000Result;

    try {
      Test.create = async function (...args) {
        const error = new Error("Simulated duplicate key");
        error.code = 11000;
        throw error;
      };

      addE11000Result = await call(addTest, {
        user: adminUser,
        body: { testName: `TEST E11000 Add ${suffix}` }
      });
    } finally {
      Test.create = originalCreate;
    }

    if (addE11000Result.statusCode !== 409) {
      throw new Error("addTest E11000 handling failed");
    }

    console.log("TEST E11000 ADD: PASS");


    // 15. Duplicate Admin test
    result = await call(addTest, {
      user: adminUser,
      body: {
        testName: `test admin added ${suffix}`
      }
    });

    if (result.statusCode !== 409) {
      throw new Error("Duplicate Admin test was not blocked");
    }

    console.log("DUPLICATE ADMIN TEST BLOCK: PASS");

    // 16. Only Admin can view pending suggestions
    result = await call(getPendingTestSuggestions, {
      user: doctorUser
    });

    if (result.statusCode !== 403) {
      throw new Error("Doctor accessed Admin pending suggestions");
    }

    console.log("PENDING SUGGESTION ACCESS CONTROL: PASS");

    result = await call(getPendingTestSuggestions, {
      user: adminUser
    });

    if (
      result.statusCode !== 200 ||
      !result.body.suggestions.some(
        item => String(item._id) === String(suggestionId)
      )
    ) {
      throw new Error("Admin pending suggestion list failed");
    }

    console.log("ADMIN PENDING SUGGESTION LIST: PASS");

    // 17. Invalid review status
    result = await call(reviewTestSuggestion, {
      user: adminUser,
      params: { suggestionId },
      body: { status: "waiting" }
    });

    if (result.statusCode !== 400) {
      throw new Error("Invalid review status was accepted");
    }

    console.log("INVALID REVIEW STATUS BLOCK: PASS");

    // 18. Admin approves the suggestion
    result = await call(reviewTestSuggestion, {
      user: adminUser,
      params: { suggestionId },
      body: {
        status: "approved",
        reviewNote: "Test approval"
      }
    });

    if (result.statusCode !== 200) {
      throw new Error("Admin test suggestion approval failed");
    }

    const approvedSuggestionTest = await Test.findOne({
      testName: suggestedName
    });

    const reviewedSuggestion = await MasterSuggestion.findById(suggestionId);

    if (
      !approvedSuggestionTest ||
      !approvedSuggestionTest.isApproved ||
      !approvedSuggestionTest.isActive ||
      !reviewedSuggestion ||
      reviewedSuggestion.status !== "approved" ||
      String(reviewedSuggestion.reviewedBy) !== String(adminUser.id) ||
      reviewedSuggestion.reviewNote !== "Test approval"
    ) {
      throw new Error("Approved test suggestion was not processed correctly");
    }

    testIds.push(approvedSuggestionTest._id);

    console.log("ADMIN APPROVE TEST SUGGESTION: PASS");

    // 19. Repeated review must be blocked
    result = await call(reviewTestSuggestion, {
      user: adminUser,
      params: { suggestionId },
      body: { status: "rejected" }
    });

    if (result.statusCode !== 404) {
      throw new Error("Already reviewed suggestion was accepted again");
    }

    console.log("REPEATED REVIEW BLOCK: PASS");

    // 20. Create a second suggestion for rejection
    result = await call(submitTestSuggestion, {
      user: doctorUser,
      body: {
        testName: `TEST Rejected Investigation ${suffix}`,
        category: "Urine"
      }
    });

    if (result.statusCode !== 201) {
      throw new Error("Second test suggestion failed");
    }

    const rejectedSuggestionId = result.body.suggestionId;
    suggestionIds.push(rejectedSuggestionId);

    // 21. Admin rejects the suggestion
    result = await call(reviewTestSuggestion, {
      user: adminUser,
      params: { suggestionId: rejectedSuggestionId },
      body: {
        status: "rejected",
        reviewNote: "Test rejection"
      }
    });

    if (result.statusCode !== 200) {
      throw new Error("Admin test suggestion rejection failed");
    }

    const rejectedSuggestion = await MasterSuggestion.findById(
      rejectedSuggestionId
    );

    const rejectedTest = await Test.findOne({
      testName: `TEST Rejected Investigation ${suffix}`
    });

    if (
      !rejectedSuggestion ||
      rejectedSuggestion.status !== "rejected" ||
      rejectedSuggestion.reviewNote !== "Test rejection" ||
      rejectedTest
    ) {
      throw new Error("Rejected suggestion was incorrectly processed");
    }

    console.log("ADMIN REJECT TEST SUGGESTION: PASS");


    // 22. Inactive Test suggestion approval must return HTTP 409
    const inactiveTest = await Test.create({
      testName: `TEST Inactive Guard ${suffix}`,
      category: "Blood",
      isApproved: true,
      isActive: false
    });

    testIds.push(inactiveTest._id);

    const inactiveSuggestion = await MasterSuggestion.create({
      type: "test",
      name: inactiveTest.testName,
      details: {
        category: "Blood",
        description: "Inactive test approval guard"
      },
      suggestedBy: doctor._id
    });

    suggestionIds.push(inactiveSuggestion._id);

    result = await call(reviewTestSuggestion, {
      user: adminUser,
      params: { suggestionId: String(inactiveSuggestion._id) },
      body: { status: "approved" }
    });

    const unchangedInactiveTest = await Test.findById(inactiveTest._id);
    const unchangedSuggestion = await MasterSuggestion.findById(
      inactiveSuggestion._id
    );

    if (
      result.statusCode !== 409 ||
      !unchangedInactiveTest ||
      unchangedInactiveTest.isActive !== false ||
      !unchangedSuggestion ||
      unchangedSuggestion.status !== "pending"
    ) {
      throw new Error("Inactive test approval guard failed");
    }

    console.log("INACTIVE TEST APPROVAL GUARD: PASS");

    // E11000: Test suggestion approval duplicate-key handling
    const e11000Suggestion = await MasterSuggestion.create({
      type: "test",
      name: `TEST E11000 Review ${suffix}`,
      details: { category: "Blood" },
      suggestedBy: doctor._id
    });
    suggestionIds.push(e11000Suggestion._id);

    const originalCreateForReview = Test.create;
    let reviewE11000Result;

    try {
      Test.create = async function (...args) {
        const error = new Error("Simulated duplicate key");
        error.code = 11000;
        throw error;
      };

      reviewE11000Result = await call(reviewTestSuggestion, {
        user: adminUser,
        params: { suggestionId: String(e11000Suggestion._id) },
        body: { status: "approved" }
      });
    } finally {
      Test.create = originalCreateForReview;
    }

    const unchangedE11000Suggestion = await MasterSuggestion.findById(
      e11000Suggestion._id
    );

    if (
      reviewE11000Result.statusCode !== 409 ||
      !unchangedE11000Suggestion ||
      unchangedE11000Suggestion.status !== "pending"
    ) {
      throw new Error("reviewTestSuggestion E11000 handling failed");
    }

    console.log("TEST E11000 REVIEW: PASS");


    // 23. Test Admin CRUD tests
    const crudTest = await Test.create({
      testName: `TEST CRUD Investigation ${suffix}`,
      category: "Blood",
      isApproved: true,
      isActive: true
    });

    testIds.push(crudTest._id);

    result = await call(editTest, {
      user: doctorUser,
      params: { testId: String(crudTest._id) },
      body: { testName: "TEST Unauthorized Edit" }
    });

    if (result.statusCode !== 403) {
      throw new Error("Doctor was allowed to edit test");
    }

    result = await call(editTest, {
      user: adminUser,
      params: { testId: String(crudTest._id) },
      body: {
        testName: `TEST CRUD Edited Investigation ${suffix}`,
        category: "Urine",
        description: "Updated test description",
        preparationInstructions: "Updated instructions"
      }
    });

    if (
      result.statusCode !== 200 ||
      result.body.test.testName !== `TEST CRUD Edited Investigation ${suffix}`
    ) {
      throw new Error("Admin test edit failed");
    }

    result = await call(editTest, {
      user: adminUser,
      params: { testId: String(crudTest._id) },
      body: { testName: existingTest.testName }
    });

    if (result.statusCode !== 409) {
      throw new Error("Duplicate test edit was not blocked");
    }


    // E11000: Test edit duplicate-key handling
    const originalTestSave = Test.prototype.save;
    let editE11000Result;

    try {
      Test.prototype.save = async function (...args) {
        if (String(this._id) === String(crudTest._id)) {
          const error = new Error("Simulated duplicate key");
          error.code = 11000;
          throw error;
        }

        return originalTestSave.apply(this, args);
      };

      editE11000Result = await call(editTest, {
        user: adminUser,
        params: { testId: String(crudTest._id) },
        body: { testName: `TEST E11000 Edit ${suffix}` }
      });
    } finally {
      Test.prototype.save = originalTestSave;
    }

    if (editE11000Result.statusCode !== 409) {
      throw new Error("editTest E11000 handling failed");
    }

    console.log("TEST E11000 EDIT: PASS");

    result = await call(deactivateTest, {
      user: adminUser,
      params: { testId: String(crudTest._id) }
    });

    if (result.statusCode !== 200 || result.body.test.isActive !== false) {
      throw new Error("Test deactivation failed");
    }

    result = await call(reactivateTest, {
      user: adminUser,
      params: { testId: String(crudTest._id) }
    });

    if (result.statusCode !== 200 || result.body.test.isActive !== true) {
      throw new Error("Test reactivation failed");
    }

    console.log("ADMIN CRUD TESTS: PASS");

    console.log("FINAL RESULT: ALL TESTS PASSED");

  } catch (error) {
    console.error("TEST FAILED:", error.message);
    process.exitCode = 1;

  } finally {
    try {
      if (suggestionIds.length) {
        await MasterSuggestion.deleteMany({
          _id: { $in: suggestionIds }
        });
      }

      if (doctor) {
        await MasterSuggestion.deleteMany({
          type: "test",
          suggestedBy: doctor._id,
          name: { $regex: "^TEST " }
        });
      }

      if (testIds.length) {
        await Test.deleteMany({
          _id: { $in: testIds }
        });
      }

      if (doctor) {
        await Doctor.deleteOne({ _id: doctor._id });
      }

      console.log("TEMP TEST DATA CLEANUP: DONE");

    } catch (cleanupError) {
      console.error("CLEANUP ERROR:", cleanupError.message);
      process.exitCode = 1;
    }

    if (mongoose.connection.readyState !== 0) {
      await mongoose.disconnect();
    }
  }
}

main();
