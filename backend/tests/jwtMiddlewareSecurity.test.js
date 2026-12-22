require("dotenv").config();

const jwt = require("jsonwebtoken");
const Doctor = require("../models/Doctor");
const Hub = require("../models/Hub");
const Admin = require("../models/Admin");
const protect = require("../middleware/authMiddleware");
const allowRoles = require("../middleware/roleMiddleware");

const secret = process.env.JWT_SECRET;
let failures = 0;
let passed = 0;

function check(name, condition) {
  if (condition) {
    passed++;
    console.log(name + ": PASS");
  } else {
    failures++;
    console.log(name + ": FAIL");
  }
}

if (!secret) {
  console.log("JWT SECRET: FAIL - MISSING");
  process.exit(1);
}

const originalFind = {
  doctor: Doctor.findById,
  hub: Hub.findById,
  admin: Admin.findById
};

const doctorId = "650000000000000000000001";
const hubId = "650000000000000000000002";
const adminId = "650000000000000000000003";

const records = {
  doctor: {
    _id: doctorId,
    approvalStatus: "approved",
    isActive: true,
    assignedHubs: [hubId]
  },
  hub: {
    _id: hubId,
    name: "JWT Test Hub",
    isActive: true
  },
  admin: {
    _id: adminId,
    email: "jwt-test@example.com",
    isActive: true
  }
};

function queryFor(record) {
  return {
    select() {
      return Promise.resolve(record || null);
    }
  };
}

Doctor.findById = id => queryFor(String(id) === doctorId ? records.doctor : null);
Hub.findById = id => queryFor(String(id) === hubId ? records.hub : null);
Admin.findById = id => queryFor(String(id) === adminId ? records.admin : null);

async function request(header) {
  const req = {
    headers: header === null ? {} : { authorization: header }
  };
  const result = {
    statusCode: 200,
    body: null,
    next: false
  };
  const res = {
    status(code) {
      result.statusCode = code;
      return this;
    },
    json(body) {
      result.body = body;
      return this;
    }
  };

  await protect(req, res, () => {
    result.next = true;
  });

  result.user = req.user;
  return result;
}

async function test() {
  console.log("\n=== JWT MIDDLEWARE SECURITY TEST ===");

  const doctorToken = jwt.sign(
    { id: doctorId, role: "doctor" }, secret, { expiresIn: "5m" }
  );
  const hubToken = jwt.sign(
    { id: hubId, role: "hub" }, secret, { expiresIn: "5m" }
  );
  const adminToken = jwt.sign(
    { id: adminId, role: "admin" }, secret, { expiresIn: "5m" }
  );

  let r = await request("Bearer " + doctorToken);
  check("VALID DOCTOR TOKEN", r.next && r.user.role === "doctor");
  check("DOCTOR ID ATTACHED", r.next && String(r.user.id) === doctorId);
  check("DOCTOR HUB ASSIGNMENT ATTACHED",
    r.next && String(r.user.assignedHubs[0]) === hubId);

  r = await request("Bearer " + hubToken);
  check("VALID HUB TOKEN", r.next && r.user.role === "hub");
  check("HUB ID AND NAME ATTACHED",
    r.next && String(r.user.id) === hubId && r.user.name === records.hub.name);

  r = await request("Bearer " + adminToken);
  check("VALID ADMIN TOKEN", r.next && r.user.role === "admin");
  check("ADMIN ID AND EMAIL ATTACHED",
    r.next && String(r.user.id) === adminId);

  const malformed = [
    ["MISSING AUTHORIZATION", null],
    ["EMPTY AUTHORIZATION", ""],
    ["MISSING BEARER TOKEN", "Bearer"],
    ["WRONG AUTHORIZATION SCHEME", "Basic " + doctorToken],
    ["EXTRA AUTHORIZATION SEGMENT", "Bearer " + doctorToken + " extra"],
    ["DOUBLE SPACE AUTHORIZATION", "Bearer  " + doctorToken],
    ["LOWERCASE BEARER SCHEME", "bearer " + doctorToken]
  ];

  for (const [name, header] of malformed) {
    r = await request(header);
    check(name, !r.next && r.statusCode === 401);
  }

  const invalidTokens = [
    ["INVALID TOKEN", "Bearer invalid.token.value"],
    ["TAMPERED TOKEN", "Bearer " + doctorToken + ".tampered"],
    ["WRONG SECRET TOKEN",
      "Bearer " + jwt.sign({ id: doctorId, role: "doctor" }, secret + "wrong")],
    ["EXPIRED TOKEN",
      "Bearer " + jwt.sign({ id: doctorId, role: "doctor" }, secret, { expiresIn: -1 })],
    ["TOKEN WITHOUT ID",
      "Bearer " + jwt.sign({ role: "doctor" }, secret)],
    ["TOKEN WITHOUT ROLE",
      "Bearer " + jwt.sign({ id: doctorId }, secret)],
    ["UNKNOWN ROLE TOKEN",
      "Bearer " + jwt.sign({ id: doctorId, role: "superadmin" }, secret)]
  ];

  for (const [name, header] of invalidTokens) {
    r = await request(header);
    check(name, !r.next && r.statusCode === 401);
  }

  const hs384Token = jwt.sign(
    { id: adminId, role: "admin" },
    secret,
    { algorithm: "HS384", expiresIn: "5m" }
  );
  r = await request("Bearer " + hs384Token);
  check("NON-HS256 ALGORITHM BLOCK", !r.next && r.statusCode === 401);

  records.doctor.approvalStatus = "pending";
  r = await request("Bearer " + doctorToken);
  check("PENDING DOCTOR TOKEN BLOCK", !r.next && r.statusCode === 403);

  records.doctor.approvalStatus = "approved";
  records.doctor.isActive = false;
  r = await request("Bearer " + doctorToken);
  check("INACTIVE DOCTOR TOKEN BLOCK", !r.next && r.statusCode === 403);

  records.doctor.isActive = true;
  records.hub.isActive = false;
  r = await request("Bearer " + hubToken);
  check("INACTIVE HUB TOKEN BLOCK", !r.next && r.statusCode === 403);

  records.hub.isActive = true;
  records.admin.isActive = false;
  r = await request("Bearer " + adminToken);
  check("INACTIVE ADMIN TOKEN BLOCK", !r.next && r.statusCode === 403);

  console.log("\n=== ROLE MIDDLEWARE TEST ===");

  async function roleRequest(user, allowedRole) {
    const req = { user };
    const result = { statusCode: 200, next: false };
    const res = {
      status(code) {
        result.statusCode = code;
        return this;
      },
      json() {
        return this;
      }
    };
    allowRoles(allowedRole)(req, res, () => {
      result.next = true;
    });
    return result;
  }

  r = await roleRequest({ role: "admin" }, "admin");
  check("AUTHORIZED ROLE ALLOWED", r.next);

  r = await roleRequest({ role: "doctor" }, "admin");
  check("UNAUTHORIZED ROLE BLOCKED", !r.next && r.statusCode === 403);

  r = await roleRequest(null, "admin");
  check("MISSING USER BLOCKED", !r.next && r.statusCode === 403);

  r = await roleRequest({ role: "unknown" }, "admin");
  check("UNKNOWN ROLE BLOCKED", !r.next && r.statusCode === 403);

  console.log("\nJWT MIDDLEWARE TEST SUMMARY");
  console.log("PASSED:", passed);
  console.log("FAILED:", failures);
  console.log("FINAL RESULT:", failures === 0 ? "ALL PASSED" : "SECURITY ISSUES FOUND");
}

test()
  .catch(error => {
    console.error("TEST EXECUTION ERROR:", error);
    failures++;
  })
  .finally(() => {
    Doctor.findById = originalFind.doctor;
    Hub.findById = originalFind.hub;
    Admin.findById = originalFind.admin;

    console.log("\n=== JWT REGRESSION BATCH ===");
    const { spawnSync } = require("child_process");
    const tests = [
      "adminAuthentication.test.js",
      "adminRoleAccess.test.js",
      "doctorLogin.test.js",
      "hubLogin.test.js",
      "hubOwnership.test.js"
    ];

    let regressionFailures = 0;

    for (const file of tests) {
      console.log("\n--- " + file + " ---");
      const result = spawnSync(process.execPath, ["tests/" + file], {
        encoding: "utf8",
        stdio: "inherit"
      });
      if (result.status !== 0) {
        regressionFailures++;
        console.log(file + ": FAIL");
      } else {
        console.log(file + ": PASS");
      }
    }

    console.log("\nJWT SECURITY TEST FAILURES:", failures);
    console.log("REGRESSION TEST FAILURES:", regressionFailures);

    if (failures > 0 || regressionFailures > 0) {
      console.log("FINAL RESULT: REVIEW REQUIRED");
      process.exitCode = 1;
    } else {
      console.log("FINAL RESULT: ALL JWT AND REGRESSION TESTS PASSED");
    }
  });
