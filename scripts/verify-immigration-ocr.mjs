import assert from "node:assert/strict";
import sharp from "sharp";
import { readOcrTsv, recognizeScannedPages } from "../lib/nexus/immigration/evidence/ocr.ts";
import { extractFacts } from "../lib/nexus/immigration/evidence/rules.ts";

const words = [
  "Passport", "Name: Sam Tan", "Passport number: SAMPLE123",
  "Date of birth: 1990-01-01", "Date of expiry: 2035-12-31",
];
const labelImage = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="1600" height="650">
  <rect width="100%" height="100%" fill="white"/>
  ${words.map((line, i) => `<text x="80" y="${100 + i * 100}" font-size="55" font-family="Arial" fill="black">${line}</text>`).join("")}
</svg>`);
const lowConfidence = readOcrTsv("5\t1\t1\t1\t1\t1\t0\t0\t100\t20\t20\tName: Guess", 1);
assert.equal(lowConfidence.confidence, 0.2);
assert.equal(extractFacts([lowConfidence], "Passport").facts.length, 0);
assert.match(extractFacts([lowConfidence], "Passport").issues[0], /low OCR confidence/);
assert.equal(extractFacts([{ page: 1, text: "" }], "Passport").facts.length, 0);
assert.equal(extractFacts([{ page: 1, text: "Passport number: SAMPLE123" }], "Payslip").facts.length, 0);

function imagePdf(jpeg) {
  const stream = (dict, body) => Buffer.concat([Buffer.from(`<< ${dict} /Length ${body.length} >>\nstream\n`), body, Buffer.from("\nendstream")]);
  const commands = Buffer.from("q 800 0 0 325 0 0 cm /Image Do Q");
  const objects = [
    Buffer.from("<< /Type /Catalog /Pages 2 0 R >>"),
    Buffer.from("<< /Type /Pages /Kids [3 0 R] /Count 1 >>"),
    Buffer.from("<< /Type /Page /Parent 2 0 R /MediaBox [0 0 800 325] /Contents 4 0 R /Resources << /XObject << /Image 5 0 R >> >> >>"),
    stream("", commands),
    stream("/Type /XObject /Subtype /Image /Width 1600 /Height 650 /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode", jpeg),
  ];
  const results = [Buffer.from("%PDF-1.4\n")];
  let offset = results[0].length;
  const offsets = [];
  for (const [index, object] of objects.entries()) {
    const entry = Buffer.concat([Buffer.from(`${index + 1} 0 obj\n`), object, Buffer.from("\nendobj\n")]);
    offsets.push(offset);
    offset += entry.length;
    results.push(entry);
  }
  results.push(Buffer.from(`xref\n0 6\n0000000000 65535 f \n${offsets.map(value => String(value).padStart(10, "0") + " 00000 n \n").join("")}
trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n${offset}\n%%EOF\n`));
  return Buffer.concat(results);
}

assert.ok(process.env.NEXUS_CASE_OCR_EXECUTABLE, "Set the absolute path to the approved Tesseract executable.");
assert.ok(process.env.NEXUS_CASE_PDF_RENDER_EXECUTABLE, "Set the absolute path to the approved PDF renderer.");
for (const [bytes, pdf] of [
  [await sharp(labelImage).png().toBuffer(), false],
  [imagePdf(await sharp(labelImage).flatten({ background: "#fff" }).jpeg({ quality: 95 }).toBuffer()), true],
]) {
  const [recognized] = await recognizeScannedPages(bytes, [{ page: 1, text: "" }], pdf);
  assert.equal(recognized.method, "LOCAL_OCR", pdf ? "Scanned PDF recognition" : "PNG recognition");
  const { facts, issues } = extractFacts([recognized], "Passport");
  assert.ok(facts.some(fact => fact.field === "name" && fact.value === "Sam Tan"), "Expected a cited synthetic passport name.");
  assert.ok(facts.some(fact => fact.field === "passportNumber" && fact.value === "SAMPLE123"), "Expected a cited synthetic passport number.");
  assert.ok(facts.some(fact => fact.field === "expiry" && fact.value === "2035-12-31"));
  assert.equal(issues.length, 0);
}
console.log("PASS · Local Tesseract and PDF rendering with fictional image and scanned PDF, plus unreadable and low-confidence evidence");
