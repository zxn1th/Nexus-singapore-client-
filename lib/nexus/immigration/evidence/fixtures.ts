/**
 * All PDF objects, stream lengths and xref offsets are generated from ASCII.
 * No timestamps, machine paths, compressing library versions or real records.
 * These are illustrative test pages, with a salary on a different page
 * from the letterhead so tests catch incorrect page references.
 */
function samplePdf(pages: string[][]): Buffer {
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    `<< /Type /Pages /Count ${pages.length} /Kids [${pages.map((_, i) => `${4 + i * 2} 0 R`).join(" ")}] >>`,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
  ];
  for (const lines of pages) {
    const content = lines.length
      ? [
          "BT /F1 15 Tf 48 770 Td 32 TL",
          ...lines.map(line => `(${line.replace(/[()\\]/g, "\\$&")}) Tj T*`),
          "ET",
        ].join("\n")
      : "0.9 g 48 550 480 200 re f"; // A page with no readable text.
    objects.push(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 3 0 R >> >> /Contents ${objects.length + 2} 0 R >>`,
      `<< /Length ${content.length} >>\nstream\n${content}\nendstream`,
    );
  }
  let pdf = "%PDF-1.4\n% Synthetic test document only\n";
  const entries = ["0000000000 65535 f "];
  objects.forEach((obj, i) => {
    entries.push(`${String(pdf.length).padStart(10, "0")} 00000 n `);
    pdf += `${i + 1} 0 obj\n${obj}\nendobj\n`;
  });
  const xref = pdf.length;
  pdf += `xref\n0 ${entries.length}\n${entries.join("\n")}\ntrailer\n<< /Size ${entries.length} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(pdf, "ascii");
}

const label = "SYNTHETIC EXAMPLE   /   For testing only";
const period = "2026-04";
const basis = "Monthly basic";
const name = "Sam Tan";

function salary(amount: string, month = period, payBasis = basis, currency = "SGD"): string[] {
  return [`Pay period: ${month}`, `Pay basis: ${payBasis}`, `Amount: ${currency} ${amount}`];
}

function payslip(amount: string, month = period, payBasis = basis, currency = "SGD") {
  return samplePdf([[label, "Payslip", `Employee name: ${name}`, ...salary(amount, month, payBasis, currency)]]);
}

// Two deliberately blank 16 x 16 pixel grey images. Reviewed manually even
// though their signatures are known. Encoding is pinned for stable hashes.
const blankPng = "iVBORw0KGgoAAAANSUhEUgAAABAAAAAQCAIAAACQkWg2AAAACXBIWXMAAAPoAAAD6AG1e1JrAAAAHUlEQVQokWN4RyJgGNVABGAgRhEyGNVADKB9KAEAkxvKH1c6LQ4AAAAASUVORK5CYII=";
const blankJpeg = "/9j/2wBDAAYEBQYFBAYGBQYHBwYIChAKCgkJChQODwwQFxQYGBcUFhYaHSUfGhsjHBYWICwgIyYnKSopGR8tMC0oMCUoKSj/2wBDAQcHBwoIChMKChMoGhYaKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCj/wAARCAAQABADASIAAhEBAxEB/8QAFQABAQAAAAAAAAAAAAAAAAAAAAj/xAAUEAEAAAAAAAAAAAAAAAAAAAAA/8QAFAEBAAAAAAAAAAAAAAAAAAAAAP/EABQRAQAAAAAAAAAAAAAAAAAAAAD/2gAMAwEAAhEDEQA/AKTAB//Z";

/** Every caller receives new buffers. The allowlist never accepts arbitrary generator input. */
export function syntheticFixtures(): Record<string, Buffer> {
  return {
    "expired-passport.pdf": samplePdf([[label, "Passport", `Name: ${name}`, "Date of expiry: 2020-01-01"]]),
    "name-change.pdf": samplePdf([[label, "Name change record", `Name: ${name}`]]),
    "previous-employment.pdf": samplePdf([[label, "Previous employment record", `Name: ${name}`]]),
    "translation.pdf": samplePdf([[label, "Translated document", `Name: ${name}`]]),
    "passport.pdf": samplePdf([[label, "Passport details (illustrative)", `Name: ${name}`]]),
    "profile-letter.pdf": samplePdf([
      [label, "Employment letter", `Employee name: ${name}`, "Employer: Example Studio", "Job title: Designer"],
      [label, "Salary schedule", ...salary("6,500.00")],
    ]),
    "employment-letter.pdf": samplePdf([
      [label, "Employment letter", `Employee name: ${name}`, "Salary details follow on the second page."],
      [label, "Salary schedule", ...salary("6,500.00")],
    ]),
    "payslip.pdf": payslip("6,000.00"),
    "corrected-payslip.pdf": payslip("6,500.00"),
    "conflicting-employer-payslip.pdf": samplePdf([[
      label, "Payslip", `Employee name: ${name}`, "Employer: Other Example Studio", ...salary("6,500.00"),
    ]]),
    "unreadable.pdf": samplePdf([[label, "Incomplete scan", `Name: ${name}`], []]),
    "different-name.pdf": samplePdf([[label, "Passport details (illustrative)", "Name: Sam Lee"]]),
    "different-month.pdf": payslip("6,000.00", "2026-03"),
    "different-basis.pdf": payslip("6,000.00", period, "Monthly net"),
    "different-currency.pdf": payslip("6,000.00", period, basis, "USD"),
    "different-amount.pdf": payslip("7,123.45"),
    "unreadable.jpg": Buffer.from(blankJpeg, "base64"),
    "unreadable.png": Buffer.from(blankPng, "base64"),
  };
}
