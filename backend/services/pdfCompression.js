
const { spawn } = require("child_process");
const fs = require("fs/promises");
const os = require("os");
const path = require("path");

const MAX_INPUT_SIZE = 5 * 1024 * 1024;
const MAX_PROCESS_TIME = 60000;

// Run Ghostscript safely with a timeout
const runGhostscript = (args) => {
  return new Promise((resolve, reject) => {
    let process;

    try {
      process = spawn("gs", args, {
        stdio: ["ignore", "ignore", "pipe"]
      });
    } catch (error) {
      return reject(error);
    }

    let errorOutput = "";
    let timedOut = false;
    let settled = false;

    const timeout = setTimeout(() => {
      timedOut = true;
      process.kill("SIGKILL");
    }, MAX_PROCESS_TIME);

    const finish = (error) => {
      if (settled) return;
      settled = true;
      clearTimeout(timeout);

      if (error) {
        reject(error);
      } else {
        resolve();
      }
    };

    process.stderr.on("data", (data) => {
      errorOutput += data.toString();

      if (errorOutput.length > 8000) {
        errorOutput = errorOutput.slice(-8000);
      }
    });

    process.on("error", (error) => {
      finish(error);
    });

    process.on("close", (code) => {
      if (timedOut) {
        return finish(new Error("PDF processing timed out"));
      }

      if (code !== 0) {
        return finish(
          new Error(
            `Ghostscript failed: ${errorOutput || code}`
          )
        );
      }

      finish();
    });
  });
};

// Verify basic PDF structure and that Ghostscript can read it
const verifyPdf = async (fileBuffer, filePath) => {
  if (
    !Buffer.isBuffer(fileBuffer) ||
    fileBuffer.length < 10 ||
    fileBuffer.subarray(0, 5).toString() !== "%PDF-"
  ) {
    throw new Error("Optimized PDF signature is invalid");
  }

  const ending = fileBuffer
    .subarray(Math.max(0, fileBuffer.length - 2048))
    .toString("latin1");

  if (!ending.includes("%%EOF")) {
    throw new Error("Optimized PDF end marker is missing");
  }

  await runGhostscript([
    "-dSAFER",
    "-dBATCH",
    "-dNOPAUSE",
    "-dQUIET",
    "-sDEVICE=nullpage",
    filePath
  ]);

  return true;
};

// Optimize PDF while prioritizing document quality
const compressPdf = async (fileBuffer) => {
  if (!Buffer.isBuffer(fileBuffer) || fileBuffer.length === 0) {
    throw new Error("Invalid or empty PDF file");
  }

  if (fileBuffer.length > MAX_INPUT_SIZE) {
    throw new Error("PDF exceeds the maximum allowed size");
  }

  if (fileBuffer.subarray(0, 5).toString() !== "%PDF-") {
    throw new Error("Invalid PDF file signature");
  }

  let tempDir = null;

  try {
    tempDir = await fs.mkdtemp(
      path.join(os.tmpdir(), "pulse-pdf-")
    );

    const inputPath = path.join(tempDir, "original.pdf");
    const outputPath = path.join(tempDir, "optimized.pdf");

    await fs.writeFile(inputPath, fileBuffer);

    const args = [
      "-dSAFER",
      "-dBATCH",
      "-dNOPAUSE",
      "-dQUIET",
      "-sDEVICE=pdfwrite",
      "-dCompatibilityLevel=1.4",
      "-dPDFSETTINGS=/prepress",
      "-dDetectDuplicateImages=true",
      "-dCompressFonts=true",
      "-dSubsetFonts=true",
      "-dColorImageResolution=300",
      "-dGrayImageResolution=300",
      "-dMonoImageResolution=600",
      `-sOutputFile=${outputPath}`,
      inputPath
    ];

    await runGhostscript(args);

    const optimizedBuffer = await fs.readFile(outputPath);

    await verifyPdf(optimizedBuffer, outputPath);

    return {
      buffer: optimizedBuffer,
      originalSize: fileBuffer.length,
      size: optimizedBuffer.length,
      compressed: optimizedBuffer.length < fileBuffer.length,
      optimized: true,
      verified: true,
      targetReached: false
    };

  } finally {
    if (tempDir) {
      await fs.rm(tempDir, {
        recursive: true,
        force: true
      });
    }
  }
};

module.exports = {
  compressPdf
};
