const PDFDocument = require("pdfkit");
const path = require("path");
const fs = require("fs");
const sharp = require("sharp");
const storageService = require("./storage/storageService");

const FONT_PATH = path.join(
  __dirname,
  "../assets/fonts/NotoSansBengali-Regular.ttf"
);

const MAX_SIGNATURE_BYTES = 2 * 1024 * 1024;

const safeText = (value) => {
  if (value === null || value === undefined) return "";
  return String(value).trim();
};

// বাংলা অংশে Bengali font, ইংরেজি ও সংখ্যায় PDFKit Helvetica।
const drawMixedText = (doc, value, x, y, options = {}) => {
  const text = safeText(value);
  if (!text) return;

  const parts = text.split(/([\u0980-\u09FF\u0964\u0965]+)/g).filter(Boolean);

  parts.forEach((part, index) => {
    doc.font(/[\u0980-\u09FF]/.test(part) ? "Bengali" : "Helvetica");

    const textOptions = {
      ...options,
      continued: index < parts.length - 1
    };

    if (index === 0) {
      doc.text(part, x, y, textOptions);
    } else {
      doc.text(part, textOptions);
    }
  });
};

const formatDate = (value) => {
  if (!value) return "";

  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";

  return new Intl.DateTimeFormat("en-GB", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    timeZone: "Indian/Mauritius"
  }).format(date);
};

const downloadSignature = async (signatureFile) => {
  if (!signatureFile || !signatureFile.provider || !signatureFile.key) {
    return null;
  }

  if (
    signatureFile.format !== "webp" ||
    signatureFile.mimeType !== "image/webp"
  ) {
    throw new Error("Invalid doctor signature format");
  }

  if (signatureFile.bytes && signatureFile.bytes > MAX_SIGNATURE_BYTES) {
    throw new Error("Doctor signature file is too large");
  }

  const access = await storageService.createTemporaryAccessUrl(
    signatureFile,
    300
  );

  if (!access || !access.url) {
    throw new Error("Unable to access doctor signature");
  }

  const response = await fetch(access.url, {
    signal: AbortSignal.timeout(15000)
  });

  if (!response.ok) {
    throw new Error("Doctor signature download failed");
  }

  const contentType = response.headers.get("content-type") || "";

  if (!contentType.toLowerCase().includes("image/webp")) {
    throw new Error("Downloaded signature is not a WebP image");
  }

  const contentLength = Number(
    response.headers.get("content-length") || 0
  );

  if (contentLength > MAX_SIGNATURE_BYTES) {
    throw new Error("Doctor signature download is too large");
  }

  const downloadedBuffer = Buffer.from(await response.arrayBuffer());

  if (
    downloadedBuffer.length === 0 ||
    downloadedBuffer.length > MAX_SIGNATURE_BYTES
  ) {
    throw new Error("Invalid doctor signature download");
  }

  const pngBuffer = await sharp(downloadedBuffer).png().toBuffer();

  if (!Buffer.isBuffer(pngBuffer) || pngBuffer.length === 0) {
    throw new Error("Doctor signature conversion failed");
  }

  return pngBuffer;
};

const drawBrandHeader = (doc, doctor, hub) => {
  const leftX = 50;
  const rightX = 305;
  const width = 240;
  let leftY = 38;
  let rightY = 38;

  const drawLine = (value, x, y, size, color) => {
    const text = safeText(value);
    if (!text) return y;

    doc.fontSize(size).fillColor(color);
    drawMixedText(doc, text, x, y, {
      width,
      lineGap: 1
    });

    return y + size + 7;
  };

  leftY = drawLine(
    doctor.displayName || doctor.name,
    leftX, leftY, 12, "#173B4A"
  );
  leftY = drawLine(doctor.qualifications, leftX, leftY, 8, "#263238");
  leftY = drawLine(
    doctor.specialist ? "Specialist: " + doctor.specialist : "",
    leftX, leftY, 8, "#263238"
  );
  leftY = drawLine(doctor.institution, leftX, leftY, 8, "#263238");
  leftY = drawLine(
    doctor.bmdcNumber ? "BMDC Reg. No.: " + doctor.bmdcNumber : "",
    leftX, leftY, 8, "#263238"
  );

  rightY = drawLine(
    "Pulse Telemedicine Center",
    rightX, rightY, 12, "#087F8C"
  );
  rightY = drawLine(
    hub.name || "Pulse Telemedicine Center Hub",
    rightX, rightY, 10, "#173B4A"
  );
  rightY = drawLine(
    hub.address ? "Address: " + hub.address : "",
    rightX, rightY, 8, "#263238"
  );
  rightY = drawLine(
    hub.contactNumber ? "Mobile: " + hub.contactNumber : "",
    rightX, rightY, 8, "#263238"
  );

  const bottomY = Math.max(leftY, rightY) + 8;

  doc.moveTo(50, bottomY)
    .lineTo(545, bottomY)
    .lineWidth(1)
    .strokeColor("#087F8C")
    .stroke();

  doc.y = bottomY + 15;
};

const ensureSpace = (doc, requiredHeight = 70) => {
  if (doc.y + requiredHeight > doc.page.height - 75) {
    doc.addPage();
  }
};

const drawSectionTitle = (doc, title, x = 50, width = 495) => {
  ensureSpace(doc, 30);
  const y = doc.y + 2;

  doc.save();
  doc.roundedRect(x, y, 4, 16, 1).fill("#087F8C");
  doc.font("Helvetica-Bold")
    .fontSize(9)
    .fillColor("#173B4A")
    .text(title, x + 10, y + 3, { width: width - 12 });
  doc.restore();

  doc.y = y + 23;
};

const drawPatientLine = (doc, patient, prescription) => {
  const gender = safeText(patient.gender);
  const displayGender = gender
    ? gender.charAt(0).toUpperCase() + gender.slice(1)
    : "—";

  const age = patient.age === undefined || patient.age === null
    ? "—"
    : patient.age + " years";

  const text =
    "Patient: " + (safeText(patient.name) || "—") +
    "    Age: " + age +
    "    Gender: " + displayGender +
    "    Patient ID: " + (safeText(patient.patientId) || "—");

  const y = doc.y + 3;

  doc.moveTo(50, y)
    .lineTo(545, y)
    .lineWidth(0.6)
    .strokeColor("#087F8C")
    .stroke();

  doc.fontSize(8).fillColor("#263238");
  drawMixedText(doc, text, 53, y + 7, {
    width: 489,
    lineGap: 1
  });

  const bottomY = Math.max(doc.y + 5, y + 25);

  doc.moveTo(50, bottomY)
    .lineTo(545, bottomY)
    .lineWidth(0.6)
    .strokeColor("#087F8C")
    .stroke();

  doc.y = bottomY + 13;
};

const drawParagraph = (doc, value, options = {}) => {
  const text = safeText(value);
  if (!text) return;

  const x = options.x === undefined ? 55 : options.x;
  const width = options.width === undefined ? 480 : options.width;
  const fontSize = options.fontSize || 9;

  ensureSpace(doc, 35);
  doc.fontSize(fontSize).fillColor("#222");

  drawMixedText(doc, text, x, doc.y, {
    width,
    align: options.align || "left",
    lineGap: 3
  });

  doc.y += 8;
};

const drawMedicineCell = (doc, value, x, y, width, height, options = {}) => {
  doc.save();

  if (options.fill) {
    doc.rect(x, y, width, height).fill(options.fill);
  }

  doc.rect(x, y, width, height)
    .lineWidth(0.45)
    .strokeColor("#C8D6DA")
    .stroke();

  doc.restore();

  const previousY = doc.y;

  doc.fontSize(options.fontSize || 7)
    .fillColor(options.color || "#263238");

  doc.y = y + 4;

  drawMixedText(doc, safeText(value) || "—", x + 4, y + 4, {
    width: width - 8,
    lineGap: 1,
    align: options.align || "left"
  });

  doc.y = previousY;
};

const measureMedicineCell = (doc, value, width) => {
  doc.font("Bengali").fontSize(7);
  return doc.heightOfString(safeText(value) || "—", {
    width: width - 8,
    lineGap: 1
  }) + 10;
};

const drawMedicine = (doc, medicines, startX = 50, tableWidth = 495) => {
  if (!medicines.length) {
    drawParagraph(doc, "No medicines added", {
      x: startX + 4,
      width: tableWidth - 8
    });
    return;
  }

  const formPrefixes = {
    tablet: "Tab.",
    capsule: "Cap.",
    syrup: "Syrp.",
    injection: "Inj.",
    cream: "Cream.",
    lotion: "Lotion.",
    shampoo: "Shampoo."
  };

  const isExternal = (medicine) =>
    ["cream", "lotion", "shampoo"].includes(
      safeText(medicine.dosageForm).toLowerCase()
    );

  const oral = medicines.filter((medicine) => !isExternal(medicine));
  const external = medicines.filter(isExternal);

  const drawGroup = (items, externalGroup) => {
    if (!items.length) return;

    const widths = externalGroup
      ? [18, 82, 140, 100]
      : [18, 110, 60, 65, 87];

    const headings = externalGroup
      ? ["#", "Medicine", "Usage", "Duration"]
      : ["#", "Medicine", "Dosage", "Meal", "Duration"];

    ensureSpace(doc, 40);

    let y = doc.y;
    let x = startX;
    const headerHeight = 25;

    headings.forEach((heading, index) => {
      drawMedicineCell(doc, heading, x, y, widths[index], headerHeight, {
        fill: "#173B4A",
        color: "#FFFFFF",
        fontSize: 6.5,
        align: index === 0 ? "center" : "left"
      });
      x += widths[index];
    });

    y += headerHeight;
    doc.y = y;

    items.forEach((medicine, index) => {
      const dosageForm = safeText(medicine.dosageForm).toLowerCase();
      const prefix = formPrefixes[dosageForm] || "";

      const name = [
        prefix,
        safeText(medicine.name),
        safeText(medicine.strength)
      ].filter(Boolean).join(" ");

      const mealLabels = {
        "before-meal": "খাওয়ার আগে",
        "after-meal": "খাওয়ার পরে",
        "not-applicable": "—"
      };

      const oralForm = ["tablet", "capsule", "syrup"].includes(dosageForm);

      const values = externalGroup
        ? [
            String(index + 1),
            name,
            safeText(medicine.usageInstruction) ||
              safeText(medicine.instruction),
            safeText(medicine.duration)
          ]
        : [
            String(index + 1),
            name,
            oralForm
              ? safeText(medicine.dosage)
              : safeText(medicine.instruction),
            oralForm
              ? (mealLabels[medicine.mealTiming] || "—")
              : "—",
            safeText(medicine.duration)
          ];

      const rowHeight = Math.max(
        32,
        ...values.map((value, cellIndex) =>
          measureMedicineCell(doc, value, widths[cellIndex])
        )
      );

      ensureSpace(doc, rowHeight + 5);
      y = doc.y;
      x = startX;

      values.forEach((value, cellIndex) => {
        drawMedicineCell(doc, value, x, y, widths[cellIndex], rowHeight, {
          fill: index % 2 === 0 ? "#FFFFFF" : "#F4F8F9",
          fontSize: 7,
          align: cellIndex === 0 ? "center" : "left"
        });
        x += widths[cellIndex];
      });

      doc.y = y + rowHeight;
    });

    doc.y += 8;
  };

  if (oral.length) {
    drawGroup(oral, false);
  }

  if (external.length) {
    drawSectionTitle(doc, "External Medicines", startX, tableWidth);
    drawGroup(external, true);
  }
};

const drawDoctorSignature = (doc, signatureBuffer, doctor, visitDate) => {
  ensureSpace(doc, 115);
  doc.moveDown(0.5);

  const y = doc.y;

  doc.font("Helvetica")
    .fontSize(9)
    .fillColor("#263238")
    .text(
      "Date: " + (formatDate(visitDate || new Date()) || ""),
      50,
      y + 18,
      { width: 220 }
    );

  if (signatureBuffer) {
    doc.image(signatureBuffer, 385, y, {
      fit: [130, 45],
      align: "center"
    });
  }

  doc.y = y + 48;

  doc.moveTo(365, doc.y)
    .lineTo(545, doc.y)
    .lineWidth(0.7)
    .strokeColor("#52636B")
    .stroke();

  doc.y += 5;

  doc.font("Helvetica-Bold")
    .fontSize(9)
    .fillColor("#173B4A")
    .text(
      safeText(doctor.displayName || doctor.name) || "Doctor",
      350,
      doc.y,
      { width: 195, align: "center" }
    );

  doc.moveDown(0.15);

  doc.font("Helvetica")
    .fontSize(8)
    .fillColor("#52636B")
    .text("Doctor's Signature", 350, doc.y, {
      width: 195,
      align: "center"
    });

  doc.moveDown(0.8);
};

const generatePrescriptionPdf = async (prescription) => {
  if (!prescription) throw new Error("Prescription data is required");
  if (!fs.existsSync(FONT_PATH)) throw new Error("Bengali PDF font file not found");

  const patient = prescription.patientSnapshot || {};
  const doctor = prescription.doctorSnapshot || {};
  const hub = prescription.hubSnapshot || {};

  if (!safeText(patient.patientId) || !safeText(patient.name)) {
    throw new Error("Patient snapshot information is incomplete");
  }
  if (!Array.isArray(prescription.medicines)) {
    throw new Error("Prescription medicines must be an array");
  }

  const signatureBuffer = await downloadSignature(doctor.signatureFile);

  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({
      size: "A4",
      margins: { top: 35, bottom: 35, left: 50, right: 50 },
      compress: true,
      info: {
        Title: "Pulse Telemedicine Center Prescription",
        Author: "Pulse Telemedicine Center",
        Subject: "Medical Prescription"
      }
    });

    const chunks = [];
    let settled = false;

    const fail = (error) => {
      if (settled) return;
      settled = true;
      reject(error);
    };

    doc.on("data", chunk => chunks.push(chunk));
    doc.on("error", fail);
    doc.on("end", () => {
      if (settled) return;
      settled = true;
      resolve(Buffer.concat(chunks));
    });

    try {
      doc.registerFont("Bengali", FONT_PATH);

      // Keep the actual PDF MediaBox A4; prevent automatic extra pages.
      doc.page.maxY = () => 10000;

      drawBrandHeader(doc, doctor, hub);
      drawPatientLine(doc, patient, prescription);

      const baseY = doc.y + 7;
      const leftX = 50;
      const leftWidth = 145;
      const rightX = 205;
      const rightWidth = 340;

      const investigations = Array.isArray(prescription.investigations)
        ? prescription.investigations
        : [];

      const medicines = prescription.medicines;

      const visitVitals = prescription.visit?.vitals || {};
      const vitalItems = [
        ["Blood Pressure", visitVitals.bloodPressure || visitVitals.bp],
        ["Pulse Rate", visitVitals.pulseRate],
        ["Diabetes", visitVitals.diabetes]
      ].filter(item => safeText(item[1]));

      const complaint = safeText(prescription.chiefComplaint) || "None";
      const advice = safeText(prescription.doctorAdvice) || "None";
      const followText = prescription.followUpDate
        ? "Follow-up Date: " + formatDate(prescription.followUpDate)
        : "Not specified";

      const externalCheck = medicine =>
        ["cream", "lotion", "shampoo"].includes(
          safeText(medicine.dosageForm).toLowerCase()
        );

      const oral = medicines.filter(m => !externalCheck(m));
      const external = medicines.filter(externalCheck);

      const oralWidths = [18, 110, 60, 65, 87];
      const externalWidths = [18, 82, 140, 100];

      const medicineValues = (medicine, index, externalGroup) => {
        const form = safeText(medicine.dosageForm).toLowerCase();
        const prefixes = {
          tablet: "Tab.",
          capsule: "Cap.",
          syrup: "Syrp.",
          injection: "Inj.",
          cream: "Cream.",
          lotion: "Lotion.",
          shampoo: "Shampoo."
        };

        const name = [
          prefixes[form],
          safeText(medicine.name),
          safeText(medicine.strength)
        ].filter(Boolean).join(" ");

        if (externalGroup) {
          return [
            String(index + 1),
            name,
            safeText(medicine.usageInstruction) ||
              safeText(medicine.instruction) || "—",
            safeText(medicine.duration) || "—"
          ];
        }

        const oralForm = ["tablet", "capsule", "syrup"].includes(form);
        const meal = {
          "before-meal": "খাওয়ার আগে",
          "after-meal": "খাওয়ার পরে",
          "not-applicable": "—"
        };

        return [
          String(index + 1),
          name,
          oralForm
            ? safeText(medicine.dosage) || "—"
            : safeText(medicine.instruction) || "—",
          oralForm ? (meal[medicine.mealTiming] || "—") : "—",
          safeText(medicine.duration) || "—"
        ];
      };

      const measure = (value, width, size) => {
        const text = safeText(value) || "—";
        doc.font("Bengali").fontSize(size);
        return Math.max(size + 1, doc.heightOfString(text, {
          width,
          lineGap: 0
        }) + 2);
      };

      const rowHeight = (values, widths, scale) => Math.max(
        15 * scale,
        ...values.map((value, i) =>
          measure(value, widths[i] - 7, 5.8 * scale) + 4 * scale
        )
      );

      const groupHeight = (items, widths, externalGroup, scale) => {
        if (!items.length) return 0;
        let height = 19 * scale;
        items.forEach((item, index) => {
          height += rowHeight(
            medicineValues(item, index, externalGroup),
            widths,
            scale
          );
        });
        return height + 5 * scale;
      };

      const investigationText = item => {
        if (item && typeof item === "object") {
          return safeText(item.name || item.testName || item.title) || "—";
        }
        return safeText(item) || "—";
      };

      const layoutHeight = scale => {
        const titleH = 19 * scale;
        const gap = 4 * scale;

        let left = titleH;
        left += vitalItems.reduce(
          (sum, item) => sum + measure(item[0] + ": " + item[1], leftWidth - 9, 6.5 * scale) + gap,
          0
        );
        left += gap + titleH;
        left += measure(complaint, leftWidth - 9, 6.5 * scale) + gap;
        left += titleH;
        left += investigations.reduce(
          (sum, item, index) =>
            sum + measure((index + 1) + ". " + investigationText(item), leftWidth - 9, 6.1 * scale) + 2 * scale,
          0
        );

        let right = titleH;
        right += groupHeight(oral, oralWidths, false, scale);
        if (external.length) {
          right += titleH;
          right += groupHeight(external, externalWidths, true, scale);
        }

        let lower = titleH;
        lower += measure(advice, 485, 7 * scale) + 4 * scale;
        lower += titleH;
        lower += measure(followText, 485, 7 * scale) + 5 * scale;
        lower += 61 * scale;

        return Math.max(left, right) + 10 * scale + lower;
      };

      const available = doc.page.height - 35 - baseY;
      let low = 0.2;
      let high = 1;
      let scale = 1;

      if (layoutHeight(1) > available) {
        for (let i = 0; i < 24; i++) {
          const mid = (low + high) / 2;
          if (layoutHeight(mid) <= available) low = mid;
          else high = mid;
        }
        scale = low;
      }

      const drawTextAt = (value, x, y, width, size, options = {}) => {
        const previousY = doc.y;
        doc.fontSize(size).fillColor(options.color || "#263238");
        drawMixedText(doc, safeText(value) || "—", x, y, {
          width,
          lineGap: 0,
          align: options.align || "left"
        });
        doc.y = previousY;
      };

      const drawTitleAt = (title, x, y, width) => {
        const h = 19 * scale;
        const previousY = doc.y;

        doc.save();
        doc.roundedRect(x, y + 1, 3.5, 13 * scale, 1).fill("#087F8C");
        doc.font("Helvetica-Bold")
          .fontSize(8.2 * scale)
          .fillColor("#173B4A")
          .text(title, x + 9, y + 2, { width: width - 10 });
        doc.restore();

        doc.y = previousY;
        return y + h;
      };

      const drawParagraphAt = (value, x, y, width, size) => {
        const h = measure(value, width, size) + 2 * scale;
        drawTextAt(value, x, y, width, size);
        return y + h;
      };

      const drawCell = (value, x, y, width, height, options = {}) => {
        const previousY = doc.y;

        doc.save();
        if (options.fill) {
          doc.rect(x, y, width, height).fill(options.fill);
        }
        doc.rect(x, y, width, height)
          .lineWidth(0.4)
          .strokeColor("#C8D6DA")
          .stroke();
        doc.restore();

        doc.fontSize(options.fontSize).fillColor(options.color || "#263238");
        drawMixedText(doc, safeText(value) || "—", x + 3, y + 3 * scale, {
          width: width - 6,
          lineGap: 0,
          align: options.align || "left"
        });
        doc.y = previousY;
      };

      const drawGroup = (items, widths, headings, externalGroup, startY) => {
        if (!items.length) return startY;

        let y = startY;
        let x = rightX;
        const headerH = 19 * scale;

        headings.forEach((heading, index) => {
          drawCell(heading, x, y, widths[index], headerH, {
            fill: "#173B4A",
            color: "#FFFFFF",
            fontSize: 5.7 * scale
          });
          x += widths[index];
        });
        y += headerH;

        items.forEach((medicine, index) => {
          const values = medicineValues(medicine, index, externalGroup);
          const height = rowHeight(values, widths, scale);
          x = rightX;

          values.forEach((value, cellIndex) => {
            drawCell(value, x, y, widths[cellIndex], height, {
              fill: index % 2 === 0 ? "#FFFFFF" : "#F4F8F9",
              fontSize: 5.8 * scale,
              align: cellIndex === 0 ? "center" : "left"
            });
            x += widths[cellIndex];
          });

          y += height;
        });

        return y + 5 * scale;
      };

      // Left column.
      let leftY = baseY;
      leftY = drawTitleAt("Vitals", leftX, leftY, leftWidth);

      vitalItems.forEach(([label, value]) => {
        leftY = drawParagraphAt(
          label + ": " + safeText(value),
          leftX + 4,
          leftY,
          leftWidth - 9,
          6.5 * scale
        );
      });

      leftY += 2 * scale;
      leftY = drawTitleAt("Chief Complaint", leftX, leftY, leftWidth);
      leftY = drawParagraphAt(
        complaint,
        leftX + 4,
        leftY,
        leftWidth - 9,
        6.5 * scale
      );

      leftY = drawTitleAt("Investigations", leftX, leftY, leftWidth);
      investigations.forEach((item, index) => {
        leftY = drawParagraphAt(
          (index + 1) + ". " + investigationText(item),
          leftX + 4,
          leftY,
          leftWidth - 9,
          6.1 * scale
        );
      });

      // Right column: all oral and external medicines.
      let rightY = baseY;
      rightY = drawTitleAt("Rx - Medicines", rightX, rightY, rightWidth);
      rightY = drawGroup(
        oral,
        oralWidths,
        ["#", "Medicine", "Dosage", "Meal", "Duration"],
        false,
        rightY
      );

      if (external.length) {
        rightY = drawTitleAt("External Medicines", rightX, rightY, rightWidth);
        rightY = drawGroup(
          external,
          externalWidths,
          ["#", "Medicine", "Usage", "Duration"],
          true,
          rightY
        );
      }

      // Full-width sections below both columns.
      let bottomY = Math.max(leftY, rightY) + 7 * scale;
      bottomY = drawTitleAt("Doctor's Advice", 50, bottomY, 495);
      bottomY = drawParagraphAt(advice, 55, bottomY, 485, 7 * scale);

      bottomY = drawTitleAt("Follow-up", 50, bottomY, 495);
      bottomY = drawParagraphAt(followText, 55, bottomY, 485, 7 * scale);

      // Date and signature area.
      const signY = bottomY + 2 * scale;
      drawTextAt(
        "Date: " + (formatDate(prescription.visitDate || new Date()) || ""),
        50,
        signY + 12 * scale,
        220,
        7 * scale
      );

      if (signatureBuffer) {
        doc.image(signatureBuffer, 390, signY, {
          fit: [120 * scale, 38 * scale]
        });
      }

      doc.moveTo(365, signY + 43 * scale)
        .lineTo(545, signY + 43 * scale)
        .lineWidth(0.7)
        .strokeColor("#52636B")
        .stroke();

      drawTextAt(
        safeText(doctor.displayName || doctor.name) || "Doctor",
        350,
        signY + 46 * scale,
        195,
        8 * scale,
        { align: "center", color: "#173B4A" }
      );

      drawTextAt(
        "Doctor's Signature",
        350,
        signY + 57 * scale,
        195,
        7 * scale,
        { align: "center", color: "#52636B" }
      );

      doc.end();
    } catch (error) {
      fail(error);
      doc.destroy();
    }
  });
};

module.exports = {
  generatePrescriptionPdf
};
