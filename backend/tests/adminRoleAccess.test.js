const allowRoles = require("../middleware/roleMiddleware");

let passed = 0;
let failed = 0;

function test(name, role, shouldPass) {
  let nextCalled = false;
  let statusCode = null;
  let responseBody = null;

  const req = role ? { user: { role } } : {};

  const res = {
    status(code) {
      statusCode = code;
      return this;
    },
    json(data) {
      responseBody = data;
      return this;
    }
  };

  allowRoles("admin")(req, res, () => {
    nextCalled = true;
  });

  const success = shouldPass
    ? nextCalled && statusCode === null
    : !nextCalled &&
      statusCode === 403 &&
      responseBody?.success === false;

  if (success) {
    console.log(`${name}: PASS`);
    passed++;
  } else {
    console.log(`${name}: FAIL`);
    failed++;
  }
}

test("ADMIN ROLE ACCESS", "admin", true);
test("DOCTOR ROLE BLOCK", "doctor", false);
test("HUB ROLE BLOCK", "hub", false);
test("MISSING USER BLOCK", null, false);
test("UNKNOWN ROLE BLOCK", "unknown", false);

console.log(`TOTAL PASSED: ${passed}`);
console.log(`TOTAL FAILED: ${failed}`);

if (failed > 0) {
  process.exitCode = 1;
} else {
  console.log("FINAL RESULT: ALL ADMIN ROLE TESTS PASSED");
}
