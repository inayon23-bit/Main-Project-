const express = require("express");
const assert = require("assert");

const {
  doctorRegistrationLimiter,
  doctorOtpLimiter,
  doctorLoginLimiter,
  hubLoginLimiter,
  adminOtpRequestLimiter,
  adminOtpVerifyLimiter,
  doctorForgotPasswordLimiter,
  doctorPasswordResetLimiter
} = require("../middleware/rateLimitMiddleware");

const tests = [
  ["Doctor Registration", doctorRegistrationLimiter, 5],
  ["Doctor OTP", doctorOtpLimiter, 10],
  ["Doctor Login", doctorLoginLimiter, 10],
  ["Hub Login", hubLoginLimiter, 10],
  ["Admin OTP Request", adminOtpRequestLimiter, 3],
  ["Admin OTP Verify", adminOtpVerifyLimiter, 5],
  ["Doctor Forgot Password", doctorForgotPasswordLimiter, 3],
  ["Doctor Password Reset", doctorPasswordResetLimiter, 5]
];

async function main() {
  const app = express();

  tests.forEach(([name, limiter], index) => {
    app.post(`/test-${index}`, limiter, (req, res) => {
      res.status(200).json({ success: true });
    });
  });

  const server = app.listen(0, "127.0.0.1");

  try {
    await new Promise(resolve => server.once("listening", resolve));

    const address = server.address();
    const baseUrl = `http://127.0.0.1:${address.port}`;

    console.log("LOCAL HTTP SERVER: PASS");

    for (let i = 0; i < tests.length; i++) {
      const [name, limiter, limit] = tests[i];
      const url = `${baseUrl}/test-${i}`;

      for (let request = 1; request <= limit; request++) {
        const response = await fetch(url, { method: "POST" });
        assert.strictEqual(response.status, 200);
      }

      console.log(`${name} ALLOWED REQUESTS (${limit}): PASS`);

      const blocked = await fetch(url, { method: "POST" });
      assert.strictEqual(blocked.status, 429);

      const body = await blocked.json();
      assert.strictEqual(body.success, false);
      assert.ok(typeof body.message === "string");

      console.log(`${name} RATE LIMIT HTTP 429: PASS`);
      console.log(`${name} ERROR RESPONSE: PASS`);

      const headers = [...blocked.headers.keys()].map(h => h.toLowerCase());
      assert(
        headers.some(h => h.startsWith("ratelimit")),
        `${name}: Standard RateLimit header missing`
      );
      assert(!headers.some(h => h.startsWith("x-ratelimit-")));

      console.log(`${name} STANDARD HEADERS: PASS`);
      console.log(`${name} LEGACY HEADERS DISABLED: PASS`);
    }

    console.log("FINAL RESULT: ALL 8 RATE LIMITER HTTP TESTS PASSED");
  } catch (error) {
    console.error("RATE LIMITER TEST FAILED:", error.message);
    process.exitCode = 1;
  } finally {
    await new Promise(resolve => server.close(resolve));
    console.log("HTTP SERVER CLOSED: DONE");
  }
}

main();
