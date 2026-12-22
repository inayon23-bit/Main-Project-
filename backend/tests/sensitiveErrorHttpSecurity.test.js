const express = require("express");
const { notFound, errorHandler } = require("../middleware/errorMiddleware");

const app = express();
app.use(express.json());

app.post("/test-json", (req, res) => res.json({ success: true }));
app.use(notFound);
app.use(errorHandler);

const server = app.listen(0, "127.0.0.1", async () => {
  const port = server.address().port;
  const base = `http://127.0.0.1:${port}`;

  try {
    const missing = await fetch(`${base}/private-test-path`);
    const missingBody = await missing.json();

    if (missing.status !== 404 || missingBody.message !== "Resource not found") {
      throw new Error("Safe 404 test failed");
    }
    if (JSON.stringify(missingBody).includes("private-test-path")) {
      throw new Error("404 exposed URL path");
    }
    console.log("UNKNOWN ROUTE SAFE 404: PASS");

    const malformed = await fetch(`${base}/test-json`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: "{invalid-json"
    });
    const body = await malformed.json();

    if (malformed.status !== 400 || body.message !== "Invalid request") {
      throw new Error("Safe malformed JSON test failed");
    }
    if (/SyntaxError|stack|node_modules|\/root\//i.test(JSON.stringify(body))) {
      throw new Error("Technical details exposed");
    }
    console.log("MALFORMED JSON SAFE 400: PASS");
    console.log("SENSITIVE ERROR HTTP TEST: PASS");
  } catch (error) {
    console.error("SENSITIVE ERROR HTTP TEST: FAIL");
    console.error(error.message);
    process.exitCode = 1;
  } finally {
    server.close();
  }
});
