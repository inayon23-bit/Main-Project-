const { spawn } = require("child_process");
const path = require("path");

const serverPath = path.join(__dirname, "..", "server.js");
const port = 5197;
const server = spawn(process.execPath, [serverPath], {
  cwd: path.join(__dirname, ".."),
  env: { ...process.env, PORT: String(port) },
  stdio: ["ignore", "pipe", "pipe"]
});

let logs = "";
server.stdout.on("data", data => { logs += data.toString(); });
server.stderr.on("data", data => { logs += data.toString(); });

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

async function waitForHealth() {
  for (let i = 0; i < 40; i++) {
    try {
      const response = await fetch(`http://127.0.0.1:${port}/api/health`);
      if (response.status === 200) return true;
    } catch (_) {}
    await sleep(500);
  }
  throw new Error("Server did not become healthy");
}

async function run() {
  try {
    await waitForHealth();

    const missing = await fetch(`http://127.0.0.1:${port}/sensitive-test-missing-route`);
    const missingBody = await missing.json();

    if (missing.status !== 404) throw new Error("Unknown route status is not 404");
    if (missingBody.message !== "Resource not found") throw new Error("404 message is not generic");
    if (JSON.stringify(missingBody).includes("sensitive-test-missing-route")) throw new Error("404 exposes URL path");

    console.log("UNKNOWN ROUTE SAFE 404: PASS");

    const malformed = await fetch(`http://127.0.0.1:${port}/api/patients`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: "{invalid-json"
    });
    const malformedBody = await malformed.json();

    if (malformed.status !== 400) throw new Error("Malformed JSON status is not 400");
    if (malformedBody.message !== "Invalid request") throw new Error("Malformed JSON message is not generic");

    const publicBody = JSON.stringify(malformedBody);
    if (/SyntaxError|stack|node_modules|\/root\//i.test(publicBody)) {
      throw new Error("Malformed JSON response exposes technical details");
    }

    console.log("MALFORMED JSON SAFE 400: PASS");
    console.log("SENSITIVE ERROR HTTP TEST: PASS");
  } finally {
    server.kill("SIGTERM");
    await sleep(500);
  }
}

run().catch(error => {
  console.error("SENSITIVE ERROR HTTP TEST: FAIL");
  console.error(error.message);
  if (logs) console.error(logs);
  process.exitCode = 1;
});
