require("dotenv").config();

const mongoose = require("mongoose");

const Doctor = require("../models/Doctor");
const Medicine = require("../models/Medicine");
const MasterSuggestion = require("../models/MasterSuggestion");

const {
  submitMedicineSuggestion,
  getMedicines,
  addMedicine,
  getPendingMedicineSuggestions,
  reviewMedicineSuggestion,
  editMedicine,
  deactivateMedicine,
  reactivateMedicine
} = require("../controllers/medicineController");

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
  const createdMedicineIds = [];
  const createdSuggestionIds = [];

  try {
    if (!process.env.MONGODB_URI) {
      throw new Error("MONGODB_URI is missing");
    }

    await mongoose.connect(process.env.MONGODB_URI);
    console.log("MONGODB CONNECTION: PASS");

    const documentData = {
      original: {
        public_id: `test-medicine-${suffix}`,
        resource_type: "raw",
        type: "test"
      }
    };

    doctor = await Doctor.create({
      name: "TEST Medicine Doctor",
      degree: "MBBS",
      bmdcNumber: `TEST-MED-${suffix}`,
      email: `test_medicine_${suffix}@example.com`,
      whatsapp: "000000001",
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

    // 1. Only doctors can submit suggestions
    let result = await call(submitMedicineSuggestion, {
      user: { role: "hub" },
      body: {}
    });

    if (result.statusCode !== 403) {
      throw new Error("Non-doctor suggestion access was not blocked");
    }

    console.log("NON-DOCTOR SUGGESTION BLOCK: PASS");

    // 2. Required fields
    result = await call(submitMedicineSuggestion, {
      user: doctorUser,
      body: { brandName: "TEST Medicine" }
    });

    if (result.statusCode !== 400) {
      throw new Error("Missing medicine fields were not rejected");
    }

    console.log("REQUIRED MEDICINE FIELDS: PASS");

    // 3. Submit a new medicine suggestion
    result = await call(submitMedicineSuggestion, {
      user: doctorUser,
      body: {
        brandName: `TEST Suggested ${suffix}`,
        genericName: "Test Generic",
        strength: "500 mg",
        dosageOptions: ["1+0+1"],
        mealInstructions: ["after-meal"],
        dosageForm: "tablet"
      }
    });

    if (result.statusCode !== 201 || !result.body.suggestionId) {
      throw new Error("New medicine suggestion failed");
    }

    const suggestionId = result.body.suggestionId;
    createdSuggestionIds.push(suggestionId);

    const savedSuggestion = await MasterSuggestion.findById(suggestionId);

    if (
      !savedSuggestion ||
      savedSuggestion.status !== "pending" ||
      savedSuggestion.details.dosageForm !== "tablet"
    ) {
      throw new Error("Medicine suggestion was not saved correctly");
    }

    console.log("DOCTOR MEDICINE SUGGESTION: PASS");

    // 4. Duplicate pending suggestion
    result = await call(submitMedicineSuggestion, {
      user: doctorUser,
      body: {
        brandName: `TEST Suggested ${suffix}`,
        genericName: "Test Generic",
        strength: "500 mg",
        dosageOptions: ["1+0+1"],
        mealInstructions: ["after-meal"],
        dosageForm: "tablet"
      }
    });

    if (
      result.statusCode !== 200 ||
      String(result.body.suggestionId) !== String(suggestionId)
    ) {
      throw new Error("Duplicate pending suggestion was not detected");
    }

    console.log("DUPLICATE SUGGESTION BLOCK: PASS");

    // 5. Already approved medicine
    const existingMedicine = await Medicine.create({
      brandName: `TEST Existing ${suffix}`,
      genericName: "Existing Generic",
      strength: "100 mg",
      dosageForm: "tablet",
      isApproved: true,
      isActive: true
    });

    createdMedicineIds.push(existingMedicine._id);

    result = await call(submitMedicineSuggestion, {
      user: doctorUser,
      body: {
        brandName: `test existing ${suffix}`,
        genericName: "Existing Generic",
        strength: "100 mg"
      }
    });

    if (
      result.statusCode !== 200 ||
      !result.body.message.includes("already approved")
    ) {
      throw new Error("Existing approved medicine was not detected");
    }

    console.log("EXISTING APPROVED MEDICINE: PASS");

    // 6. Create medicine records for list filtering
    const approvedActive = await Medicine.create({
      brandName: `TEST Alpha ${suffix}`,
      genericName: "Alpha Generic",
      dosageForm: "tablet",
      isApproved: true,
      isActive: true
    });

    const pendingActive = await Medicine.create({
      brandName: `TEST Beta ${suffix}`,
      genericName: "Beta Generic",
      dosageForm: "cream",
      isApproved: false,
      isActive: true
    });

    const approvedInactive = await Medicine.create({
      brandName: `TEST Gamma ${suffix}`,
      genericName: "Gamma Generic",
      dosageForm: "shampoo",
      isApproved: true,
      isActive: false
    });

    createdMedicineIds.push(
      approvedActive._id,
      pendingActive._id,
      approvedInactive._id
    );

    // 7. Unauthorized medicine list access
    result = await call(getMedicines, {
      user: { role: "hub" },
      query: {}
    });

    if (result.statusCode !== 403) {
      throw new Error("Unauthorized medicine list access was not blocked");
    }

    console.log("MEDICINE LIST ACCESS CONTROL: PASS");

    // 8. Doctor sees approved and active medicines only
    result = await call(getMedicines, {
      user: doctorUser,
      query: {}
    });

    if (
      result.statusCode !== 200 ||
      result.body.medicines.some(
        item => !item.isApproved || !item.isActive
      ) ||
      !result.body.medicines.some(
        item => String(item._id) === String(approvedActive._id)
      ) ||
      result.body.medicines.some(
        item => String(item._id) === String(pendingActive._id) ||
          String(item._id) === String(approvedInactive._id)
      )
    ) {
      throw new Error("Doctor medicine visibility rules failed");
    }

    console.log("DOCTOR APPROVED MEDICINE FILTER: PASS");

    // 9. Admin pending medicine filter
    result = await call(getMedicines, {
      user: adminUser,
      query: { status: "pending" }
    });

    if (
      result.statusCode !== 200 ||
      !result.body.medicines.some(
        item => String(item._id) === String(pendingActive._id)
      )
    ) {
      throw new Error("Admin pending medicine filter failed");
    }

    console.log("ADMIN PENDING MEDICINE FILTER: PASS");

    // 10. Admin approved medicine filter
    result = await call(getMedicines, {
      user: adminUser,
      query: { status: "approved" }
    });

    if (
      result.statusCode !== 200 ||
      !result.body.medicines.some(
        item => String(item._id) === String(approvedActive._id)
      )
    ) {
      throw new Error("Admin approved medicine filter failed");
    }

    console.log("ADMIN APPROVED MEDICINE FILTER: PASS");

    // 11. Admin inactive medicine filter
    result = await call(getMedicines, {
      user: adminUser,
      query: { active: "false" }
    });

    if (
      result.statusCode !== 200 ||
      !result.body.medicines.some(
        item => String(item._id) === String(approvedInactive._id)
      )
    ) {
      throw new Error("Admin inactive medicine filter failed");
    }

    console.log("ADMIN INACTIVE MEDICINE FILTER: PASS");

    // 12. Medicine search
    result = await call(getMedicines, {
      user: adminUser,
      query: { search: `Alpha ${suffix}` }
    });

    if (
      result.statusCode !== 200 ||
      !result.body.medicines.some(
        item => String(item._id) === String(approvedActive._id)
      )
    ) {
      throw new Error("Medicine search failed");
    }

    console.log("MEDICINE SEARCH: PASS");

    // 13. Only Admin can add medicine
    result = await call(addMedicine, {
      user: doctorUser,
      body: {
        brandName: "TEST Unauthorized",
        genericName: "Unauthorized Generic"
      }
    });

    if (result.statusCode !== 403) {
      throw new Error("Doctor was able to add medicine directly");
    }

    console.log("DOCTOR DIRECT ADD BLOCK: PASS");

    // 14. Admin adds medicine
    result = await call(addMedicine, {
      user: adminUser,
      body: {
        brandName: `TEST Admin Added ${suffix}`,
        genericName: "Admin Generic",
        strength: "250 mg",
        dosageOptions: ["0+0+1"],
        mealInstructions: ["after-meal"],
        dosageForm: "capsule"
      }
    });

    if (result.statusCode !== 201 || !result.body.medicine) {
      throw new Error("Admin medicine creation failed");
    }

    createdMedicineIds.push(result.body.medicine._id);

    const adminMedicine = await Medicine.findById(
      result.body.medicine._id
    );

    if (
      !adminMedicine ||
      !adminMedicine.isApproved ||
      !adminMedicine.isActive
    ) {
      throw new Error("Admin medicine was not approved and activated");
    }

    console.log("ADMIN MEDICINE CREATION: PASS");

    // E11000: Admin addMedicine duplicate-key handling
    const originalCreateForAdd = Medicine.create;
    let addE11000Result;

    try {
      Medicine.create = async function () {
        const error = new Error("Simulated duplicate key");
        error.code = 11000;
        throw error;
      };

      addE11000Result = await call(addMedicine, {
        user: adminUser,
        body: {
          brandName: `TEST E11000 Add ${suffix}`,
          genericName: "E11000 Add Generic",
          strength: "10 mg"
        }
      });
    } finally {
      Medicine.create = originalCreateForAdd;
    }

    if (
      addE11000Result.statusCode !== 409 ||
      addE11000Result.body.message !==
        "A duplicate medicine record already exists."
    ) {
      throw new Error("addMedicine E11000 handling failed");
    }

    console.log("MEDICINE ADD E11000 HTTP 409: PASS");

    // 15. Only Admin can view pending suggestions
    result = await call(getPendingMedicineSuggestions, {
      user: doctorUser
    });

    if (result.statusCode !== 403) {
      throw new Error("Doctor accessed admin pending suggestions");
    }

    console.log("PENDING SUGGESTION ACCESS CONTROL: PASS");

    result = await call(getPendingMedicineSuggestions, {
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

    // 16. Invalid review status
    result = await call(reviewMedicineSuggestion, {
      user: adminUser,
      params: { suggestionId },
      body: { status: "waiting" }
    });

    if (result.statusCode !== 400) {
      throw new Error("Invalid suggestion review status was accepted");
    }

    console.log("INVALID REVIEW STATUS BLOCK: PASS");

    // 17. Admin approves suggestion
    result = await call(reviewMedicineSuggestion, {
      user: adminUser,
      params: { suggestionId },
      body: {
        status: "approved",
        reviewNote: "Test approval"
      }
    });

    if (result.statusCode !== 200) {
      throw new Error("Medicine suggestion approval failed");
    }

    const approvedSuggestionMedicine = await Medicine.findOne({
      brandName: `TEST Suggested ${suffix}`,
      genericName: "Test Generic",
      strength: "500 mg"
    });

    const reviewedSuggestion = await MasterSuggestion.findById(
      suggestionId
    );

    if (
      !approvedSuggestionMedicine ||
      !approvedSuggestionMedicine.isApproved ||
      !approvedSuggestionMedicine.isActive ||
      reviewedSuggestion.status !== "approved" ||
      String(reviewedSuggestion.reviewedBy) !== String(adminUser.id) ||
      reviewedSuggestion.reviewNote !== "Test approval"
    ) {
      throw new Error("Approved suggestion was not processed correctly");
    }

    createdMedicineIds.push(approvedSuggestionMedicine._id);

    console.log("ADMIN APPROVE SUGGESTION: PASS");

    // E11000: Medicine suggestion approval duplicate-key handling
    const e11000ReviewSuggestion = await MasterSuggestion.create({
      type: "medicine",
      name: `TEST E11000 Review ${suffix}`,
      details: {
        brandName: `TEST E11000 Review ${suffix}`,
        genericName: "E11000 Review Generic",
        strength: "20 mg"
      },
      suggestedBy: doctorUser.id,
      status: "pending"
    });

    createdSuggestionIds.push(e11000ReviewSuggestion._id);

    const originalCreateForReview = Medicine.create;
    let reviewE11000Result;

    try {
      Medicine.create = async function () {
        const error = new Error("Simulated duplicate key");
        error.code = 11000;
        throw error;
      };

      reviewE11000Result = await call(reviewMedicineSuggestion, {
        user: adminUser,
        params: {
          suggestionId: String(e11000ReviewSuggestion._id)
        },
        body: { status: "approved" }
      });
    } finally {
      Medicine.create = originalCreateForReview;
    }

    const unchangedReviewSuggestion = await MasterSuggestion.findById(
      e11000ReviewSuggestion._id
    );

    if (
      reviewE11000Result.statusCode !== 409 ||
      reviewE11000Result.body.message !==
        "A duplicate medicine record already exists." ||
      !unchangedReviewSuggestion ||
      unchangedReviewSuggestion.status !== "pending"
    ) {
      throw new Error("reviewMedicineSuggestion E11000 handling failed");
    }

    console.log("MEDICINE REVIEW E11000 HTTP 409: PASS");

    // 18. Same suggestion cannot be reviewed twice
    result = await call(reviewMedicineSuggestion, {
      user: adminUser,
      params: { suggestionId },
      body: { status: "rejected" }
    });

    if (result.statusCode !== 404) {
      throw new Error("Already reviewed suggestion was accepted again");
    }

    console.log("REPEATED REVIEW BLOCK: PASS");

    // 19. Create another suggestion for rejection
    result = await call(submitMedicineSuggestion, {
      user: doctorUser,
      body: {
        brandName: `TEST Rejected ${suffix}`,
        genericName: "Rejected Generic",
        strength: "2%",
        dosageForm: "cream"
      }
    });

    if (result.statusCode !== 201) {
      throw new Error("Second medicine suggestion failed");
    }

    const rejectedSuggestionId = result.body.suggestionId;
    createdSuggestionIds.push(rejectedSuggestionId);

    // 20. Admin rejects suggestion
    result = await call(reviewMedicineSuggestion, {
      user: adminUser,
      params: { suggestionId: rejectedSuggestionId },
      body: {
        status: "rejected",
        reviewNote: "Test rejection"
      }
    });

    if (result.statusCode !== 200) {
      throw new Error("Medicine suggestion rejection failed");
    }

    const rejectedSuggestion = await MasterSuggestion.findById(
      rejectedSuggestionId
    );

    const rejectedMedicine = await Medicine.findOne({
      brandName: `TEST Rejected ${suffix}`
    });

    if (
      rejectedSuggestion.status !== "rejected" ||
      rejectedSuggestion.reviewNote !== "Test rejection" ||
      rejectedMedicine
    ) {
      throw new Error("Rejected suggestion was incorrectly processed");
    }

    console.log("ADMIN REJECT SUGGESTION: PASS");


    // 21. Medicine Admin CRUD tests
    const crudMedicine = await Medicine.create({
      brandName: `TEST CRUD Medicine ${suffix}`,
      genericName: "CRUD Generic",
      strength: "10 mg",
      isApproved: true,
      isActive: true
    });

    createdMedicineIds.push(crudMedicine._id);

    result = await call(editMedicine, {
      user: doctorUser,
      params: { medicineId: String(crudMedicine._id) },
      body: {
        brandName: "TEST Unauthorized Edit",
        genericName: "CRUD Generic"
      }
    });

    if (result.statusCode !== 403) {
      throw new Error("Doctor was allowed to edit medicine");
    }

    result = await call(editMedicine, {
      user: adminUser,
      params: { medicineId: String(crudMedicine._id) },
      body: {
        brandName: `TEST CRUD Edited ${suffix}`,
        genericName: "CRUD Generic",
        strength: "20 mg",
        dosageForm: "tablet"
      }
    });

    if (
      result.statusCode !== 200 ||
      result.body.medicine.brandName !== `TEST CRUD Edited ${suffix}`
    ) {
      throw new Error("Admin medicine edit failed");
    }

    // 22. Simulated MongoDB duplicate-key error during medicine edit
    const originalSave = Medicine.prototype.save;
    let duplicateKeyResult;

    try {
      Medicine.prototype.save = async function (...args) {
        if (String(this._id) === String(crudMedicine._id)) {
          const error = new Error("Simulated duplicate key error");
          error.code = 11000;
          throw error;
        }

        return originalSave.apply(this, args);
      };

      duplicateKeyResult = await call(editMedicine, {
        user: adminUser,
        params: { medicineId: String(crudMedicine._id) },
        body: {
          brandName: `TEST E11000 Trigger ${suffix}`,
          genericName: "E11000 Test Generic",
          strength: "999 mg"
        }
      });
    } finally {
      Medicine.prototype.save = originalSave;
    }

    if (
      duplicateKeyResult.statusCode !== 409 ||
      duplicateKeyResult.body.message !==
        "A duplicate medicine record already exists."
    ) {
      throw new Error("Medicine edit E11000 error handling failed");
    }

    console.log("MEDICINE EDIT E11000 HTTP 409: PASS");

    result = await call(editMedicine, {
      user: adminUser,
      params: { medicineId: String(crudMedicine._id) },
      body: {
        brandName: existingMedicine.brandName,
        genericName: existingMedicine.genericName,
        strength: existingMedicine.strength
      }
    });

    if (result.statusCode !== 409) {
      throw new Error("Duplicate medicine edit was not blocked");
    }

    result = await call(deactivateMedicine, {
      user: adminUser,
      params: { medicineId: String(crudMedicine._id) }
    });

    if (result.statusCode !== 200 || result.body.medicine.isActive !== false) {
      throw new Error("Medicine deactivation failed");
    }

    result = await call(reactivateMedicine, {
      user: adminUser,
      params: { medicineId: String(crudMedicine._id) }
    });

    if (result.statusCode !== 200 || result.body.medicine.isActive !== true) {
      throw new Error("Medicine reactivation failed");
    }

    console.log("ADMIN CRUD TESTS: PASS");

    console.log("FINAL RESULT: ALL TESTS PASSED");

  } catch (error) {
    console.error("TEST FAILED:", error.message);
    process.exitCode = 1;

  } finally {
    try {
      if (createdSuggestionIds.length) {
        await MasterSuggestion.deleteMany({
          _id: { $in: createdSuggestionIds }
        });
      }

      if (doctor) {
        await MasterSuggestion.deleteMany({
          suggestedBy: doctor._id,
          name: { $regex: `^TEST ` }
        });
      }

      if (createdMedicineIds.length) {
        await Medicine.deleteMany({
          _id: { $in: createdMedicineIds }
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
