require("dotenv").config();

const mongoose = require("mongoose");

const normalize = (value) =>
  String(value ?? "")
    .trim()
    .replace(/\s+/g, " ")
    .toLowerCase();

const medicineKey = (item) =>
  JSON.stringify([
    normalize(item.brandName),
    normalize(item.genericName),
    normalize(item.strength)
  ]);

const testKey = (item) => normalize(item.testName);

const findDuplicates = (documents, keyFunction) => {
  const groups = new Map();

  for (const document of documents) {
    const key = keyFunction(document);

    if (!key || key === '["","",""]') continue;

    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(document);
  }

  return [...groups.entries()]
    .filter(([, items]) => items.length > 1)
    .map(([key, items]) => ({
      key,
      count: items.length,
      ids: items.map((item) => String(item._id))
    }));
};

const main = async () => {
  if (!process.env.MONGODB_URI) {
    throw new Error("MONGODB_URI is missing from .env");
  }

  const applyChanges = process.argv.includes("--apply");

  await mongoose.connect(process.env.MONGODB_URI);

  const db = mongoose.connection.db;
  const medicines = db.collection("medicines");
  const tests = db.collection("tests");

  console.log("\nMEDICINE / TEST INDEX MIGRATION");
  console.log("MODE:", applyChanges ? "APPLY" : "DRY RUN");

  const medicineDocs = await medicines.find({}).toArray();
  const testDocs = await tests.find({}).toArray();

  console.log("\nMedicine records:", medicineDocs.length);
  console.log("Test records:", testDocs.length);

  const invalidMedicines = medicineDocs.filter(
    (item) =>
      !normalize(item.brandName) ||
      !normalize(item.genericName)
  );

  const invalidTests = testDocs.filter(
    (item) => !normalize(item.testName)
  );

  const medicineDuplicates = findDuplicates(
    medicineDocs,
    medicineKey
  );

  const testDuplicates = findDuplicates(
    testDocs,
    testKey
  );

  console.log("\nMedicine duplicate groups:", medicineDuplicates.length);
  console.log("Test duplicate groups:", testDuplicates.length);
  console.log("Invalid Medicine records:", invalidMedicines.length);
  console.log("Invalid Test records:", invalidTests.length);

  if (medicineDuplicates.length) {
    console.log("\nMEDICINE DUPLICATES:");
    console.log(JSON.stringify(medicineDuplicates, null, 2));
  }

  if (testDuplicates.length) {
    console.log("\nTEST DUPLICATES:");
    console.log(JSON.stringify(testDuplicates, null, 2));
  }

  if (invalidMedicines.length || invalidTests.length) {
    console.log("\nMIGRATION BLOCKED: Invalid records found.");
    return;
  }

  if (medicineDuplicates.length || testDuplicates.length) {
    console.log("\nMIGRATION BLOCKED: Resolve duplicates first.");
    return;
  }

  if (!applyChanges) {
    console.log("\nDRY RUN PASS");
    console.log("No database records or indexes were changed.");
    console.log("Review this report before running with --apply.");
    return;
  }

  const medicineOperations = medicineDocs.map((item) => ({
    updateOne: {
      filter: { _id: item._id },
      update: {
        $set: {
          normalizedBrandName: normalize(item.brandName),
          normalizedGenericName: normalize(item.genericName),
          normalizedStrength: normalize(item.strength)
        }
      }
    }
  }));

  const testOperations = testDocs.map((item) => ({
    updateOne: {
      filter: { _id: item._id },
      update: {
        $set: {
          normalizedTestName: testKey(item)
        }
      }
    }
  }));

  if (medicineOperations.length) {
    await medicines.bulkWrite(medicineOperations, { ordered: true });
  }

  if (testOperations.length) {
    await tests.bulkWrite(testOperations, { ordered: true });
  }

  await medicines.createIndex(
    {
      normalizedBrandName: 1,
      normalizedGenericName: 1,
      normalizedStrength: 1
    },
    {
      unique: true,
      name: "uniq_medicine_normalized_identity"
    }
  );

  await tests.createIndex(
    { normalizedTestName: 1 },
    {
      unique: true,
      name: "uniq_test_normalized_name"
    }
  );

  const testIndexes = await tests.indexes();

  for (const index of testIndexes) {
    const keys = Object.keys(index.key || {});
    if (
      index.name !== "_id_" &&
      index.name !== "uniq_test_normalized_name" &&
      index.unique === true &&
      keys.length === 1 &&
      keys[0] === "testName"
    ) {
      await tests.dropIndex(index.name);
      console.log("Removed old Test index:", index.name);
    }
  }

  console.log("\nMIGRATION APPLIED SUCCESSFULLY");
  console.log("Medicine records updated:", medicineOperations.length);
  console.log("Test records updated:", testOperations.length);
  console.log("Unique indexes created and verified by MongoDB.");
};

main()
  .catch((error) => {
    console.error("\nMIGRATION FAILED:", error.message);
    process.exitCode = 1;
  })
  .finally(async () => {
    await mongoose.disconnect();
  });
