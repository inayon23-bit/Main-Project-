const { spawn } = require("child_process");

const PORT = 5197;
const BASE = `http://127.0.0.1:${PORT}`;
const child = spawn(process.execPath, ["server.js"], {
  cwd: process.cwd(),
  env: { ...process.env, PORT: String(PORT) },
  stdio: ["ignore", "pipe", "pipe"]
});

let logs = "";
let passed = 0;
let failed = 0;
let finished = false;

child.stdout.on("data", d => logs += d.toString());
child.stderr.on("data", d => logs += d.toString());

function check(name, condition) {
  console.log(name + ": " + (condition ? "PASS" : "FAIL"));
  if (condition) passed++;
  else failed++;
}

async function stop() {
  if (finished) return;
  finished = true;
  child.kill("SIGTERM");
  await new Promise(resolve => setTimeout(resolve, 300));
  if (child.exitCode === null) child.kill("SIGKILL");
}

(async () => {
  try {
    let ready = false;
    for (let i = 0; i < 60; i++) {
      try {
        const response = await fetch(BASE + "/api/health");
        if (response.ok) { ready = true; break; }
      } catch {}
      await new Promise(resolve => setTimeout(resolve, 500));
    }

    if (!ready) throw new Error("Test server did not become ready. " + logs);

    const health = await fetch(BASE + "/api/health");
    const headers = health.headers;

    check("BACKEND HEALTH HTTP", health.status === 200);
    const body = await health.json();
    check("HEALTH RESPONSE BODY", body.success === true && body.status === "Healthy");

    check("HELMET X-CONTENT-TYPE-OPTIONS", headers.get("x-content-type-options") === "nosniff");
    check("HELMET X-FRAME-OPTIONS", headers.has("x-frame-options"));
    check("HELMET REFERRER-POLICY", headers.has("referrer-policy"));
    check("HELMET CONTENT-SECURITY-POLICY", headers.has("content-security-policy"));
    check("HELMET CROSS-ORIGIN-OPENER-POLICY", headers.has("cross-origin-opener-policy"));
    check("HELMET X-POWERED-BY HIDDEN", headers.get("x-powered-by") === null);

    const allowed = await fetch(BASE + "/api/health", {
      headers: { Origin: "http://localhost:3000" }
    });
    check("CORS ALLOWS LOCAL FRONTEND ORIGIN", allowed.headers.get("access-control-allow-origin") === "http://localhost:3000");

    const denied = await fetch(BASE + "/api/health", {
      headers: { Origin: "https://untrusted-origin.example" }
    });
    check("CORS DENIES UNTRUSTED ORIGIN", denied.headers.get("access-control-allow-origin") === null);

    const preflightAllowed = await fetch(BASE + "/api/health", {
      method: "OPTIONS",
      headers: {
        Origin: "http://localhost:3000",
        "Access-Control-Request-Method": "GET",
        "Access-Control-Request-Headers": "authorization"
      }
    });
    check("CORS ALLOWED PREFLIGHT HTTP", preflightAllowed.status === 204);
    check("CORS PREFLIGHT ALLOWS ORIGIN", preflightAllowed.headers.get("access-control-allow-origin") === "http://localhost:3000");
    check("CORS PREFLIGHT ALLOWS AUTHORIZATION", /authorization/i.test(preflightAllowed.headers.get("access-control-allow-headers") || ""));

    const preflightDenied = await fetch(BASE + "/api/health", {
      method: "OPTIONS",
      headers: {
        Origin: "https://untrusted-origin.example",
        "Access-Control-Request-Method": "GET"
      }
    });
    check("CORS BLOCKS UNTRUSTED PREFLIGHT ACCESS", preflightDenied.headers.get("access-control-allow-origin") === null);

    const noOrigin = await fetch(BASE + "/api/health");
    check("REQUEST WITHOUT ORIGIN STILL WORKS", noOrigin.status === 200);

  } catch (error) {
    console.log("TEST ERROR:", error.message);
    failed++;
  } finally {
    await stop();
    console.log("\nPASSED:", passed);
    console.log("FAILED:", failed);
    console.log("SERVER PROCESS: STOPPED");
    console.log(failed === 0 ? "FINAL RESULT: ALL TESTS PASSED" : "FINAL RESULT: ISSUES FOUND");
    process.exitCode = failed === 0 ? 0 : 1;
  }
})();
