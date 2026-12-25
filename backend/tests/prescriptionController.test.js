require("dotenv").config();

const mongoose = require("mongoose");

const Hub = require("../models/Hub");
const Doctor = require("../models/Doctor");
const Patient = require("../models/Patient");
const Queue = require("../models/Queue");
const Visit = require("../models/Visit");
const Prescription = require("../models/Prescription");
const MasterSuggestion = require("../models/MasterSuggestion");
const Test = require("../models/Test");

const {
  createPrescription,
  getPatientPrescriptions
} = require("../controllers/prescriptionController");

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

async function createRequest(body, user) {
  const req = {
    body,
    user
  };

  const res = mockResponse();
  await createPrescription(req, res);
  return res;
}

async function main() {
  const suffix = Date.now().toString();

  let hub;
  let otherHub;
  let doctor;
  let patient;
  let queue;
  let visit;
  let prescription;
  let failurePatient;
  let failureQueue;
  let failureVisit;
  let failurePrescription;
  let approvedTest;
  let testFailurePatient;
  let testFailureQueue;
  let testFailureVisit;
  let testFailurePrescription;

  try {
    if (!process.env.MONGODB_URI) {
      throw new Error("MONGODB_URI is missing");
    }

    await mongoose.connect(process.env.MONGODB_URI);
    console.log("MONGODB CONNECTION: PASS");

    hub = await Hub.create({
      name: "TEST Prescription Hub",
      address: "Test Prescription Address",
      contactNumber: "000000001",
      username: `test_rx_${suffix}`,
      password: "TestPassword123"
    });

    otherHub = await Hub.create({
      name: "TEST Other Prescription Hub",
      address: "Other Test Address",
      contactNumber: "000000002",
      username: `test_rx_other_${suffix}`,
      password: "TestPassword123"
    });

    const documentData = {
      original: {
        public_id: `test-rx-${suffix}`,
        resource_type: "raw",
        type: "test"
      }
    };

    doctor = await Doctor.create({
      name: "TEST Prescription Doctor",
      degree: "MBBS",
      bmdcNumber: `TEST-RX-${suffix}`,
      email: `test_rx_${suffix}@example.com`,
      whatsapp: "000000001",
      password: "TestPassword123",
      bmdcCertificate: documentData,
      nidDocument: documentData,
      approvalStatus: "approved",
      isActive: true,
      assignedHubs: [hub._id],
      signature: "test-signature.png",
      signatureFile: { provider: "cloudinary", key: `doctor-signatures/test-${suffix}.webp`, providerAssetId: "test-signature-asset", resourceType: "image", accessType: "private", format: "webp", bytes: 1234, mimeType: "image/webp", checksumSha256: "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa" },
      prescriptionNameplate: {
        displayName: "Dr. Test Nameplate",
        qualifications: "MBBS, FCPS",
        specialist: "Medicine Specialist",
        institution: "Test Medical Center"
      }
    });

    patient = await Patient.create({
      patientId: `TEST-RX-${suffix}`,
      name: "TEST Prescription Patient",
      age: 35,
      mobile: "123456789",
      hub: hub._id,
      createdBy: hub._id
    });

    const now = new Date();

    const serialDate = [
      now.getFullYear(),
      String(now.getMonth() + 1).padStart(2, "0"),
      String(now.getDate()).padStart(2, "0")
    ].join("-");

    queue = await Queue.create({
      patient: patient._id,
      doctor: doctor._id,
      hub: hub._id,
      serialNumber: 920000 + Math.floor(Math.random() * 7000),
      serialDate,
      visitType: "new",
      status: "waiting",
      visitDate: now
    });

    visit = await Visit.create({
      patient: patient._id,
      doctor: doctor._id,
      hub: hub._id,
      queue: queue._id,
      visitType: "new",
      status: "waiting",
      visitDate: now,
      createdBy: hub._id,
      hubComplaint: "জ্বর ও পেট ব্যথা",
      chiefComplaint: "",
      vitals: {
        bloodPressure: "120/80",
        bp: "120/80",
        pulseRate: "78",
        diabetes: "No"
      }
    });

    queue.visit = visit._id;
    await queue.save();

    console.log("TEST DATA CREATED: PASS");

    const doctorUser = {
      id: String(doctor._id),
      _id: doctor._id,
      role: "doctor"
    };

    approvedTest = await Test.create({
      testName: "Approved Existing Test " + suffix,
      category: "General",
      isApproved: true,
      isActive: true
    });

    // Test 1: unauthorized role
    let result = await createRequest(
      {},
      { id: String(doctor._id), role: "hub" }
    );

    if (result.statusCode !== 403) {
      throw new Error("Non-doctor prescription access was not blocked");
    }

    console.log("NON-DOCTOR ACCESS BLOCK: PASS");

    // Test 2: invalid Patient ID
    result = await createRequest(
      {
        patientId: "invalid",
        visitId: String(visit._id),
        visitType: "new",
        medicines: []
      },
      doctorUser
    );

    if (result.statusCode !== 400) {
      throw new Error("Invalid Patient ID was not rejected");
    }

    console.log("INVALID PATIENT ID BLOCK: PASS");

    // Test 3: medicines must be an array
    result = await createRequest(
      {
        patientId: String(patient._id),
        visitId: String(visit._id),
        visitType: "new",
        medicines: "wrong"
      },
      doctorUser
    );

    if (result.statusCode !== 400) {
      throw new Error("Invalid medicines list was not rejected");
    }

    console.log("INVALID MEDICINE LIST BLOCK: PASS");

    // Prescription input size and suggestion validation tests
    const baseInput = {
      patientId: String(patient._id),
      visitId: String(visit._id),
      visitType: "new",
      medicines: []
    };

    const invalidInputs = [
      ["MEDICINE COUNT LIMIT", { medicines: Array(51).fill({ name: "Test" }) }],
      ["INVESTIGATION COUNT LIMIT", { investigations: Array(31).fill("CBC") }],
      ["INVESTIGATION TEXT LIMIT", { investigations: ["A".repeat(161)] }],
      ["MEDICINE NAME LIMIT", { medicines: [{ name: "A".repeat(121) }] }],
      ["GENERIC NAME LIMIT", { medicines: [{ name: "Test", genericName: "A".repeat(161) }] }],
      ["STRENGTH LIMIT", { medicines: [{ name: "Test", strength: "A".repeat(81) }] }],
      ["DOSAGE LIMIT", { medicines: [{ name: "Test", dosage: "A".repeat(81) }] }],
      ["DURATION LIMIT", { medicines: [{ name: "Test", duration: "A".repeat(81) }] }],
      ["INSTRUCTION LIMIT", { medicines: [{ name: "Test", instruction: "A".repeat(501) }] }],
      ["USAGE INSTRUCTION LIMIT", { medicines: [{ name: "Test", usageInstruction: "A".repeat(501) }] }],
      ["DOSAGE OPTIONS TYPE", { medicines: [{ name: "Test", isNew: true, dosageOptions: "wrong" }] }],
      ["DOSAGE OPTIONS COUNT", { medicines: [{ name: "Test", isNew: true, dosageOptions: Array(31).fill("1+0+1") }] }],
      ["DOSAGE OPTIONS ITEM", { medicines: [{ name: "Test", isNew: true, dosageOptions: ["A".repeat(81)] }] }],
      ["MEAL INSTRUCTIONS TYPE", { medicines: [{ name: "Test", isNew: true, mealInstructions: "wrong" }] }],
      ["MEAL INSTRUCTIONS COUNT", { medicines: [{ name: "Test", isNew: true, mealInstructions: Array(31).fill("after-meal") }] }],
      ["MEAL INSTRUCTIONS ITEM", { medicines: [{ name: "Test", isNew: true, mealInstructions: ["A".repeat(81)] }] }]
    ];

    for (const [label, fields] of invalidInputs) {
      result = await createRequest(
        { ...baseInput, ...fields },
        doctorUser
      );

      if (result.statusCode !== 400) {
        throw new Error(`${label} was not rejected: HTTP ${result.statusCode}`);
      }

      console.log(`${label}: PASS`);
    }

    // Follow-up validation tests
    for (const invalidDays of [0, -1, 366, 1.5]) {
      result = await createRequest(
        {
          patientId: String(patient._id),
          visitId: String(visit._id),
          visitType: "new",
          medicines: [],
          followUpDays: invalidDays
        },
        doctorUser
      );

      if (result.statusCode !== 400) {
        throw new Error(
          `Invalid follow-up days ${invalidDays} were not rejected`
        );
      }
    }

    console.log("FOLLOW-UP INVALID DAYS VALIDATION: PASS");


    // Test 4: valid prescription
    result = await createRequest(
      {
        patientId: String(patient._id),
        visitId: String(visit._id),
        visitType: "new",
        chiefComplaint: "Acute febrile illness",
        investigations: ["CBC", "Random Blood Sugar", approvedTest.testName],
        medicines: [
          {
            name: "Test Oral Medicine",
            genericName: "Test Generic",
            strength: "500 mg",
            dosageForm: "tablet",
            dosage: "1+0+1",
            mealTiming: "after-meal",
            duration: "7 days",
            isNew: true,
            dosageOptions: ["1+0+1"],
            mealInstructions: ["after-meal"]
          },
          {
            name: "Test Shampoo",
            genericName: "Test External Generic",
            strength: "1%",
            dosageForm: "shampoo",
            dosage: "This must not be saved",
            mealTiming: "before-meal",
            usageInstruction: "সপ্তাহে দুই দিন ব্যবহার করবেন",
            duration: "2 months"
          }
        ],
        doctorAdvice: "Drink enough water and take rest.",
        followUpDays: 7
      },
      doctorUser
    );

    if (result.statusCode !== 201 || !result.body?.prescription) {
      throw new Error(
        `Prescription creation failed: ${result.statusCode} ${result.body?.message || ""}`
      );
    }

    prescription = await Prescription.findById(
      result.body.prescription._id
    );

    if (!prescription) {
      throw new Error("Prescription was not saved in MongoDB");
    }

    console.log("PRESCRIPTION DATABASE SAVE: PASS");

    // Test 5: Patient snapshot
    if (
      prescription.patientSnapshot.patientId !== patient.patientId ||
      prescription.patientSnapshot.name !== patient.name ||
      prescription.patientSnapshot.age !== patient.age ||
      prescription.patientSnapshot.vitals.bloodPressure !== "120/80" ||
      prescription.patientSnapshot.vitals.pulseRate !== "78"
    ) {
      throw new Error("Patient snapshot data mismatch");
    }

    console.log("PATIENT SNAPSHOT: PASS");

    // Test 6: Doctor nameplate and verified BMDC snapshot
    if (
      prescription.doctorSnapshot.displayName !== "Dr. Test Nameplate" ||
      prescription.doctorSnapshot.qualifications !== "MBBS, FCPS" ||
      prescription.doctorSnapshot.specialist !== "Medicine Specialist" ||
      prescription.doctorSnapshot.institution !== "Test Medical Center" ||
      prescription.doctorSnapshot.bmdcNumber !== doctor.bmdcNumber ||
      prescription.doctorSnapshot.signature !== "test-signature.png"
      || prescription.doctorSnapshot.signatureFile?.provider !== "cloudinary"
      || prescription.doctorSnapshot.signatureFile?.key !== `doctor-signatures/test-${suffix}.webp`
      || prescription.doctorSnapshot.signatureFile?.checksumSha256 !== "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"
    ) {
      throw new Error("Doctor nameplate snapshot mismatch");
    }

    console.log("DOCTOR NAMEPLATE SNAPSHOT: PASS");

    // Test 7: Hub snapshot
    if (
      prescription.hubSnapshot.name !== hub.name ||
      prescription.hubSnapshot.address !== hub.address ||
      prescription.hubSnapshot.contactNumber !== hub.contactNumber
    ) {
      throw new Error("Hub snapshot mismatch");
    }

    console.log("HUB SNAPSHOT: PASS");

    // Test 8: Hub complaint must not enter prescription
    if (
      prescription.chiefComplaint !== "Acute febrile illness" ||
      prescription.chiefComplaint.includes("জ্বর ও পেট ব্যথা")
    ) {
      throw new Error("Hub complaint leaked into prescription");
    }

    const savedVisit = await Visit.findById(visit._id);

    if (
      savedVisit.hubComplaint !== "জ্বর ও পেট ব্যথা" ||
      savedVisit.chiefComplaint !== "Acute febrile illness"
    ) {
      throw new Error("Hub and Doctor complaints were not kept separate");
    }

    console.log("HUB AND DOCTOR COMPLAINT SEPARATION: PASS");

    // Test 9: oral medicine rules
    const oralMedicine = prescription.medicines.find(
      item => item.name === "Test Oral Medicine"
    );

    if (
      !oralMedicine ||
      oralMedicine.dosage !== "1+0+1" ||
      oralMedicine.mealTiming !== "after-meal"
    ) {
      throw new Error("Oral medicine details mismatch");
    }

    console.log("ORAL MEDICINE RULES: PASS");

    // Test 10: external medicine rules
    const externalMedicine = prescription.medicines.find(
      item => item.name === "Test Shampoo"
    );

    if (
      !externalMedicine ||
      externalMedicine.dosage !== "" ||
      externalMedicine.mealTiming !== "not-applicable" ||
      externalMedicine.usageInstruction !== "সপ্তাহে দুই দিন ব্যবহার করবেন" ||
      externalMedicine.duration !== "2 months"
    ) {
      throw new Error("External medicine details mismatch");
    }

    console.log("EXTERNAL MEDICINE RULES: PASS");

    // Test 11: Follow-up date
    const expectedFollowUp = new Date(
      new Date(visit.visitDate).getTime() + 7 * 24 * 60 * 60 * 1000
    );

    if (
      prescription.followUpDays !== 7 ||
      prescription.followUpDate.getTime() !== expectedFollowUp.getTime()
    ) {
      throw new Error("Follow-up date calculation mismatch");
    }

    console.log("FOLLOW-UP DATE CALCULATION: PASS");

    // Test 12: Visit and Queue synchronization
    const savedQueue = await Queue.findById(queue._id);

    if (
      savedVisit.status !== "completed" ||
      savedQueue.status !== "completed" ||
      String(savedVisit.prescription) !== String(prescription._id) ||
      String(savedQueue.prescription) !== String(prescription._id)
    ) {
      throw new Error("Queue and Visit prescription synchronization failed");
    }

    console.log("QUEUE-VISIT PRESCRIPTION SYNC: PASS");

    // Test 13: Patient consultation timestamp
    const savedPatient = await Patient.findById(patient._id);

    if (!savedPatient.lastConsultationAt) {
      throw new Error("Patient consultation timestamp was not updated");
    }

    console.log("PATIENT CONSULTATION TIMESTAMP: PASS");

    // Test 14: New medicine pending suggestion
    const suggestion = await MasterSuggestion.findOne({
      type: "medicine",
      name: "Test Oral Medicine",
      suggestedBy: doctor._id
    });

    if (
      !suggestion ||
      suggestion.status !== "pending" ||
      suggestion.details.genericName !== "Test Generic"
    ) {
      throw new Error("New medicine pending suggestion was not saved");
    }

    console.log("NEW MEDICINE PENDING SUGGESTION: PASS");

    // Test: New investigations become pending suggestions
    const cbcSuggestion = await MasterSuggestion.findOne({
      type: "test",
      name: "CBC",
      suggestedBy: doctor._id,
      status: "pending"
    });

    const sugarSuggestion = await MasterSuggestion.findOne({
      type: "test",
      name: "Random Blood Sugar",
      suggestedBy: doctor._id,
      status: "pending"
    });

    if (!cbcSuggestion || !sugarSuggestion) {
      throw new Error("New investigation suggestions were not saved");
    }

    console.log("NEW INVESTIGATION PENDING SUGGESTIONS: PASS");

    // Test: Approved tests must not create pending suggestions
    const approvedSuggestion = await MasterSuggestion.findOne({
      type: "test",
      name: approvedTest.testName,
      suggestedBy: doctor._id,
      status: "pending"
    });

    if (approvedSuggestion) {
      throw new Error("Approved test incorrectly created a pending suggestion");
    }

    console.log("APPROVED TEST SKIPS PENDING SUGGESTION: PASS");

    // Test: pending suggestion failure must not block prescription
    failurePatient = await Patient.create({
      patientId: `TEST-RX-FAIL-${suffix}`,
      name: "TEST Suggestion Failure Patient",
      age: 30,
      hub: hub._id,
      createdBy: hub._id
    });

    failureQueue = await Queue.create({
      patient: failurePatient._id,
      doctor: doctor._id,
      hub: hub._id,
      serialNumber: 930000 + Math.floor(Math.random() * 6000),
      serialDate,
      visitType: "new",
      status: "waiting",
      visitDate: new Date()
    });

    failureVisit = await Visit.create({
      patient: failurePatient._id,
      doctor: doctor._id,
      hub: hub._id,
      queue: failureQueue._id,
      visitType: "new",
      status: "waiting",
      visitDate: new Date(),
      createdBy: hub._id
    });

    failureQueue.visit = failureVisit._id;
    await failureQueue.save();

    const originalSuggestionCreate = MasterSuggestion.create;

    try {
      MasterSuggestion.create = async () => {
        throw new Error("Simulated pending suggestion database failure");
      };

      result = await createRequest(
        {
          patientId: String(failurePatient._id),
          visitId: String(failureVisit._id),
          visitType: "new",
          chiefComplaint: "Test complaint",
          medicines: [{
            name: "Suggestion Failure Medicine",
            genericName: "Test Failure Generic",
            dosageForm: "tablet",
            isNew: true
          }]
        },
        doctorUser
      );
    } finally {
      MasterSuggestion.create = originalSuggestionCreate;
    }

    if (
      result.statusCode !== 201 ||
      !result.body?.prescription ||
      result.body?.medicineSuggestions?.errors !== 1
    ) {
      throw new Error("Pending suggestion failure blocked prescription");
    }

    failurePrescription = await Prescription.findById(
      result.body.prescription._id
    );

    const failureVisitSaved = await Visit.findById(failureVisit._id);
    const failureQueueSaved = await Queue.findById(failureQueue._id);

    if (
      !failurePrescription ||
      failureVisitSaved.status !== "completed" ||
      failureQueueSaved.status !== "completed"
    ) {
      throw new Error("Prescription, Visit or Queue was not saved");
    }

    console.log("PENDING SUGGESTION FAILURE DOES NOT BLOCK PRESCRIPTION: PASS");

    // Test: Investigation suggestion failure must not block prescription
    testFailurePatient = await Patient.create({
      patientId: "TEST-RX-TEST-FAIL-" + suffix,
      name: "TEST Investigation Failure Patient",
      age: 31,
      hub: hub._id,
      createdBy: hub._id
    });

    testFailureQueue = await Queue.create({
      patient: testFailurePatient._id,
      doctor: doctor._id,
      hub: hub._id,
      serialNumber: 940000 + Math.floor(Math.random() * 5000),
      serialDate,
      visitType: "new",
      status: "waiting",
      visitDate: new Date()
    });

    testFailureVisit = await Visit.create({
      patient: testFailurePatient._id,
      doctor: doctor._id,
      hub: hub._id,
      queue: testFailureQueue._id,
      visitType: "new",
      status: "waiting",
      visitDate: new Date(),
      createdBy: hub._id
    });

    testFailureQueue.visit = testFailureVisit._id;
    await testFailureQueue.save();

    const originalTestSuggestionCreate = MasterSuggestion.create;

    try {
      MasterSuggestion.create = async function(data) {
        if (data && data.type === "test") {
          throw new Error("Simulated test suggestion database failure");
        }
        return originalTestSuggestionCreate.apply(this, arguments);
      };

      result = await createRequest(
        {
          patientId: String(testFailurePatient._id),
          visitId: String(testFailureVisit._id),
          visitType: "new",
          chiefComplaint: "Investigation failure test",
          investigations: ["Failure Investigation " + suffix],
          medicines: []
        },
        doctorUser
      );
    } finally {
      MasterSuggestion.create = originalTestSuggestionCreate;
    }

    if (
      result.statusCode !== 201 ||
      !result.body?.prescription ||
      result.body?.testSuggestions?.errors !== 1
    ) {
      throw new Error("Investigation suggestion failure blocked prescription");
    }

    testFailurePrescription = await Prescription.findById(
      result.body.prescription._id
    );

    const testFailureVisitSaved = await Visit.findById(testFailureVisit._id);
    const testFailureQueueSaved = await Queue.findById(testFailureQueue._id);

    if (
      !testFailurePrescription ||
      testFailureVisitSaved.status !== "completed" ||
      testFailureQueueSaved.status !== "completed"
    ) {
      throw new Error("Investigation failure did not preserve completed records");
    }

    console.log("INVESTIGATION SUGGESTION FAILURE DOES NOT BLOCK PRESCRIPTION: PASS");

    // Test 15: same Visit cannot receive another prescription
    result = await createRequest(
      {
        patientId: String(patient._id),
        visitId: String(visit._id),
        visitType: "new",
        medicines: []
      },
      doctorUser
    );

    if (result.statusCode !== 404) {
      throw new Error("Already completed Visit accepted another prescription");
    }

    console.log("DUPLICATE VISIT PRESCRIPTION BLOCK: PASS");

    // Test 16: Doctor prescription history
    const historyReq = {
      params: { patientId: String(patient._id) },
      user: {
        id: String(doctor._id),
        role: "doctor",
        assignedHubs: [hub._id]
      }
    };

    const historyRes = mockResponse();
    await getPatientPrescriptions(historyReq, historyRes);

    if (
      historyRes.statusCode !== 200 ||
      historyRes.body.count !== 1 ||
      String(historyRes.body.prescriptions[0]._id) !== String(prescription._id)
    ) {
      throw new Error("Doctor prescription history failed");
    }

    console.log("DOCTOR PRESCRIPTION HISTORY: PASS");

    // Test 17: Doctor cannot access an unassigned Hub patient
    const otherPatient = await Patient.create({
      patientId: `TEST-RX-OTHER-${suffix}`,
      name: "TEST Other Hub Patient",
      age: 25,
      hub: otherHub._id,
      createdBy: otherHub._id
    });

    const deniedReq = {
      params: { patientId: String(otherPatient._id) },
      user: {
        id: String(doctor._id),
        role: "doctor",
        assignedHubs: [hub._id]
      }
    };

    const deniedRes = mockResponse();
    await getPatientPrescriptions(deniedReq, deniedRes);

    await Patient.deleteOne({ _id: otherPatient._id });

    if (deniedRes.statusCode !== 403) {
      throw new Error("Unassigned Hub prescription history was not blocked");
    }

    console.log("UNASSIGNED HUB HISTORY ACCESS BLOCK: PASS");

    // Test 18: Hub can access own patient prescription history
    const hubReq = {
      params: { patientId: String(patient._id) },
      user: {
        id: String(hub._id),
        role: "hub"
      }
    };

    const hubRes = mockResponse();
    await getPatientPrescriptions(hubReq, hubRes);

    if (
      hubRes.statusCode !== 200 ||
      hubRes.body.count !== 1
    ) {
      throw new Error("Hub prescription history access failed");
    }

    console.log("HUB OWN PATIENT HISTORY ACCESS: PASS");

    // Test 19: Other Hub cannot access this patient's history
    const otherHubReq = {
      params: { patientId: String(patient._id) },
      user: {
        id: String(otherHub._id),
        role: "hub"
      }
    };

    const otherHubRes = mockResponse();
    await getPatientPrescriptions(otherHubReq, otherHubRes);

    if (otherHubRes.statusCode !== 403) {
      throw new Error("Other Hub prescription history was not blocked");
    }

    console.log("OTHER HUB HISTORY ACCESS BLOCK: PASS");

    console.log("FINAL RESULT: ALL TESTS PASSED");

  } catch (error) {
    console.error("TEST FAILED:", error.message);
    process.exitCode = 1;

  } finally {
    try {
      if (prescription) {
        await Prescription.deleteOne({ _id: prescription._id });
      }

      if (failurePrescription) {
        await Prescription.deleteOne({ _id: failurePrescription._id });
      }

      if (testFailurePrescription) {
        await Prescription.deleteOne({ _id: testFailurePrescription._id });
      }

      if (doctor) {
        await MasterSuggestion.deleteMany({
          suggestedBy: doctor._id
        });
      }

      if (approvedTest) {
        await Test.deleteOne({ _id: approvedTest._id });
      }

      if (queue) {
        await Queue.deleteOne({ _id: queue._id });
      }

      if (failureQueue) {
        await Queue.deleteOne({ _id: failureQueue._id });
      }

      if (testFailureQueue) {
        await Queue.deleteOne({ _id: testFailureQueue._id });
      }

      if (visit) {
        await Visit.deleteOne({ _id: visit._id });
      }

      if (failureVisit) {
        await Visit.deleteOne({ _id: failureVisit._id });
      }

      if (testFailureVisit) {
        await Visit.deleteOne({ _id: testFailureVisit._id });
      }

      if (patient) {
        await Patient.deleteOne({ _id: patient._id });
      }

      if (failurePatient) {
        await Patient.deleteOne({ _id: failurePatient._id });
      }

      if (testFailurePatient) {
        await Patient.deleteOne({ _id: testFailurePatient._id });
      }

      if (doctor) {
        await Doctor.deleteOne({ _id: doctor._id });
      }

      if (hub) {
        await Hub.deleteOne({ _id: hub._id });
      }

      if (otherHub) {
        await Hub.deleteOne({ _id: otherHub._id });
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
