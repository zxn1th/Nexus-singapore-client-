import { docx, xlsx, type Cell, type DocBlock, type Sheet } from "../office/ooxml";
import { flagFor } from "./registers";
import {
  CONTROL_ORDER,
  DISCLAIMER,
  LIKELIHOOD_HINTS,
  LIKELIHOOD_LEVELS,
  PERMIT_CHECKS,
  PERMIT_GENERAL_NOTE,
  PERMIT_NOTES,
  RA_REVIEW_NOTE,
  RISK_BANDS,
  RISK_BAND_NOTE,
  SEVERITY_HINTS,
  SEVERITY_LEVELS,
  SOURCES,
  TOOLBOX_NOTE,
  incidentGuidance,
  riskBand,
  riskScore,
  type RiskBand,
} from "./rules";
import {
  INCIDENT_TYPE_LABELS,
  KIND_LABELS,
  PERMIT_TYPE_LABELS,
  SAFETY_KINDS,
  sgShow,
  type CertData,
  type IncidentData,
  type PermitData,
  type RaData,
  type SafetyKind,
  type SafetyRecordView,
  type TalkData,
} from "./types";

/**
 * Word and Excel files for the Site Safety pack. Every file carries the "draft only" line:
 * NEXUS prepares the paperwork, the user's WSH officer checks it.
 */

export interface ExportFile {
  filename: string;
  contentType: string;
  body: Buffer;
}

const DOCX = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
const XLSX = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
const BAND_FILL: Record<RiskBand, string> = { LOW: "C6EFCE", MEDIUM: "FFEB9C", HIGH: "FFC7CE" };

function slug(text: string): string {
  return (
    text
      .replace(/[^A-Za-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 50) || "record"
  );
}

function footer(siteName: string): string {
  return `${DISCLAIMER} Prepared with NEXUS AI OS${siteName ? ` for ${siteName}` : ""} on ${sgShow(new Date())}.`;
}

function riskCell(severity?: number, likelihood?: number): { text: string; fill: string | null } {
  if (!severity || !likelihood) return { text: "", fill: null };
  const score = riskScore(severity, likelihood);
  const band = riskBand(score);
  return { text: `${score} (${band.label})`, fill: BAND_FILL[band.band] };
}

const signOff = (roles: string[]): DocBlock => ({
  type: "table",
  header: ["Role", "Name", "Signature", "Date"],
  rows: roles.map((r) => [r, "", "", ""]),
  widths: [2, 3, 3, 2],
});

// ---------------------------------------------------------------- risk assessment

export function raDocx(record: SafetyRecordView, siteName: string): ExportFile {
  const d = record.data as RaData;
  const fills: Array<Array<string | null>> = [];
  const rows = d.rows.map((r, i) => {
    const before = riskCell(r.severity, r.likelihood);
    const after = riskCell(r.residualSeverity, r.residualLikelihood);
    fills.push([null, null, null, null, null, null, null, before.fill, null, null, null, after.fill, null]);
    return [
      String(i + 1),
      r.step,
      r.hazard,
      r.harm,
      r.controls,
      String(r.severity),
      String(r.likelihood),
      before.text,
      r.moreControls,
      r.residualSeverity ? String(r.residualSeverity) : "",
      r.residualLikelihood ? String(r.residualLikelihood) : "",
      after.text,
      [r.owner, r.dueDate ? sgShow(r.dueDate) : ""].filter(Boolean).join("\n"),
    ];
  });
  const blocks: DocBlock[] = [
    { type: "title", text: "Risk Assessment" },
    {
      type: "table",
      rows: [
        ["Work activity", d.activity, "Site / company", siteName],
        ["Location", d.location, "Assessed on", sgShow(d.assessedOn)],
        ["RA team", d.assessedBy, "Next review by", sgShow(d.reviewOn)],
        ["Status", d.approved ? `Approved${d.approvedBy ? ` by ${d.approvedBy}` : ""}` : "Draft, not yet approved", "", ""],
      ],
      widths: [2, 5, 2, 4],
    },
    { type: "heading", text: "Hazards, risks and controls" },
    {
      type: "table",
      header: ["No", "Work step", "Hazard", "Possible harm", "Controls in place", "S", "L", "Risk", "More controls", "S", "L", "Risk after", "Who / by when"],
      rows,
      fills,
      widths: [1.3, 4, 4, 4, 6, 1, 1, 2.4, 6, 1, 1, 2.4, 3.2],
    },
    { type: "text", text: "S = severity, L = likelihood, Risk = S x L.", small: true },
    { type: "heading", text: "How the risk is scored" },
    {
      type: "table",
      header: ["Score", "Severity (S)", "Likelihood (L)"],
      rows: [1, 2, 3, 4, 5].map((n) => [String(n), `${SEVERITY_LEVELS[n - 1]}: ${SEVERITY_HINTS[n - 1]}`, `${LIKELIHOOD_LEVELS[n - 1]}: ${LIKELIHOOD_HINTS[n - 1]}`]),
      widths: [1, 5, 5],
    },
    {
      type: "table",
      header: ["Risk", "Score", "What to do"],
      rows: RISK_BANDS.map((b) => [b.label, `${b.min} to ${b.max}`, b.action]),
      fills: RISK_BANDS.map((b) => [BAND_FILL[b.band], null, null]),
      widths: [1.5, 1.5, 9],
    },
    { type: "text", text: RISK_BAND_NOTE, small: true },
    { type: "text", text: CONTROL_ORDER },
    { type: "text", text: RA_REVIEW_NOTE },
    { type: "text", text: `Source: ${SOURCES.riskCode.label} (${SOURCES.riskCode.url})`, small: true },
    { type: "heading", text: "Sign-off" },
    signOff(["RA leader", "RA team member", "Approved by (manager)"]),
  ];
  return { filename: `Risk-Assessment-${slug(d.activity)}.docx`, contentType: DOCX, body: docx(blocks, { landscape: true, footer: footer(siteName) }) };
}

function raSheet(records: SafetyRecordView[]): Sheet {
  const rows: Cell[][] = [
    ["Work activity", "Location", "Assessed on", "Review by", "Status", "No.", "Work step", "Hazard", "Possible harm", "Controls in place", "Severity", "Likelihood", "Risk score", "Risk level", "More controls", "Severity after", "Likelihood after", "Risk after", "Level after", "Who", "By when"],
  ];
  for (const record of records) {
    const d = record.data as RaData;
    d.rows.forEach((r, i) => {
      const score = riskScore(r.severity, r.likelihood);
      const after = r.residualSeverity && r.residualLikelihood ? riskScore(r.residualSeverity, r.residualLikelihood) : null;
      rows.push([
        d.activity,
        d.location,
        sgShow(d.assessedOn),
        sgShow(d.reviewOn),
        d.approved ? "Approved" : "Draft",
        i + 1,
        r.step,
        r.hazard,
        r.harm,
        r.controls,
        r.severity,
        r.likelihood,
        score,
        riskBand(score).label,
        r.moreControls,
        r.residualSeverity ?? null,
        r.residualLikelihood ?? null,
        after,
        after ? riskBand(after).label : null,
        r.owner,
        r.dueDate ? sgShow(r.dueDate) : null,
      ]);
    });
  }
  return { name: "Risk assessments", rows, widths: [28, 18, 13, 13, 10, 5, 26, 30, 26, 40, 9, 10, 10, 10, 40, 13, 15, 10, 11, 16, 13] };
}

// ---------------------------------------------------------------- toolbox talk

/** A short text version of a toolbox talk, ready to paste into WhatsApp. */
export function talkWhatsApp(record: SafetyRecordView): string {
  const d = record.data as TalkData;
  return [
    `*Toolbox talk: ${d.topic}*`,
    `${sgShow(d.date)}${d.location ? `, ${d.location}` : ""}${d.conductedBy ? `. By ${d.conductedBy}` : ""}`,
    "",
    ...d.points.map((p) => `• ${p}`),
    ...(d.attendees.length ? ["", `Attended (${d.attendees.length}): ${d.attendees.join(", ")}`] : []),
    ...(d.notes ? ["", d.notes] : []),
  ].join("\n");
}

export function talkDocx(record: SafetyRecordView, siteName: string): ExportFile {
  const d = record.data as TalkData;
  // Blank lines are left for people who were not typed in, so the sheet can be signed on site.
  const names = [...d.attendees, ...Array.from({ length: Math.max(0, 12 - d.attendees.length) }, () => "")];
  const blocks: DocBlock[] = [
    { type: "title", text: "Toolbox Talk Record" },
    {
      type: "table",
      rows: [
        ["Topic", d.topic, "Date", sgShow(d.date)],
        ["Location", d.location, "Conducted by", d.conductedBy],
        ["Site / company", siteName, "", ""],
      ],
      widths: [2, 5, 2, 4],
    },
    { type: "heading", text: "Points covered" },
    { type: "bullets", items: d.points },
    ...(d.notes ? ([{ type: "heading", text: "Notes" }, { type: "text", text: d.notes }] as DocBlock[]) : []),
    { type: "heading", text: "Attendance" },
    { type: "table", header: ["No", "Name", "Signature"], rows: names.map((n, i) => [String(i + 1), n, ""]), widths: [1, 6, 5] },
    { type: "text", text: `${TOOLBOX_NOTE} Source: ${SOURCES.toolbox.label} (${SOURCES.toolbox.url})`, small: true },
  ];
  return { filename: `Toolbox-Talk-${d.date}-${slug(d.topic)}.docx`, contentType: DOCX, body: docx(blocks, { footer: footer(siteName) }) };
}

function talkSheet(records: SafetyRecordView[]): Sheet {
  return {
    name: "Toolbox talks",
    rows: [
      ["Date", "Topic", "Location", "Conducted by", "Points covered", "Number attended", "Attendees", "Notes"],
      ...records.map((r) => {
        const d = r.data as TalkData;
        return [sgShow(d.date), d.topic, d.location, d.conductedBy, d.points.join("\n"), d.attendees.length, d.attendees.join(", "), d.notes];
      }),
    ],
    widths: [13, 30, 20, 18, 60, 10, 50, 30],
  };
}

// ---------------------------------------------------------------- permit to work

export function permitDocx(record: SafetyRecordView, siteName: string): ExportFile {
  const d = record.data as PermitData;
  const blocks: DocBlock[] = [
    { type: "title", text: `Permit to Work: ${PERMIT_TYPE_LABELS[d.type]}` },
    {
      type: "table",
      rows: [
        ["Permit no.", d.permitNo, "Site / company", siteName],
        ["Location", d.location, "Contractor", d.contractor],
        ["Valid from", sgShow(d.validFrom), "Valid until", sgShow(d.validTo)],
        ["Supervisor", d.supervisor, "Approved by", d.approvedBy],
      ],
      widths: [2, 5, 2, 4],
    },
    { type: "heading", text: "Work to be done" },
    { type: "text", text: d.description },
    { type: "heading", text: "Checks before work starts" },
    { type: "table", header: ["Check", "Done (tick)", "Remarks"], rows: PERMIT_CHECKS[d.type].map((c) => [c, "", ""]), widths: [7, 2, 4] },
    { type: "text", text: "These checks are reminders only. Add the checks your own permit system and risk assessment require.", small: true },
    ...(PERMIT_NOTES[d.type] ? ([{ type: "text", text: `${PERMIT_NOTES[d.type]!.text} Source: ${PERMIT_NOTES[d.type]!.source.label} (${PERMIT_NOTES[d.type]!.source.url})`, small: true }] as DocBlock[]) : []),
    { type: "text", text: PERMIT_GENERAL_NOTE, small: true },
    { type: "heading", text: "Sign-off" },
    signOff(["Applicant (supervisor)", "Safety assessor", "Approved by (manager)", "Work completed / permit closed"]),
    ...(d.closed ? ([{ type: "text", text: `Closed${d.closedNote ? `: ${d.closedNote}` : "."}`, bold: true }] as DocBlock[]) : []),
  ];
  return { filename: `Permit-${slug(PERMIT_TYPE_LABELS[d.type])}-${slug(d.location)}.docx`, contentType: DOCX, body: docx(blocks, { footer: footer(siteName) }) };
}

function permitSheet(records: SafetyRecordView[], now: Date): Sheet {
  return {
    name: "Permits to work",
    rows: [
      ["Permit no.", "Type", "Location", "Work", "Contractor", "Supervisor", "Approved by", "Valid from", "Valid until", "Status", "Note"],
      ...records.map((r) => {
        const d = r.data as PermitData;
        return [d.permitNo, PERMIT_TYPE_LABELS[d.type], d.location, d.description, d.contractor, d.supervisor, d.approvedBy, sgShow(d.validFrom), sgShow(d.validTo), flagFor(r, now).text, d.closedNote];
      }),
    ],
    widths: [12, 20, 22, 44, 18, 18, 18, 20, 20, 30, 24],
  };
}

// ---------------------------------------------------------------- incident

export function incidentDocx(record: SafetyRecordView, siteName: string): ExportFile {
  const d = record.data as IncidentData;
  const guidance = incidentGuidance(d);
  const blocks: DocBlock[] = [
    { type: "title", text: "Incident Report (Draft)" },
    {
      type: "table",
      rows: [
        ["Type", INCIDENT_TYPE_LABELS[d.type], "Site / company", siteName],
        ["Date and time", sgShow(d.occurredAt), "Location", d.location],
      ],
      widths: [2, 5, 2, 4],
    },
    { type: "heading", text: "What happened" },
    { type: "text", text: d.what },
    ...(d.persons.length
      ? ([{ type: "heading", text: "People involved" }, { type: "table", header: ["Name", "Role", "Injury"], rows: d.persons.map((p) => [p.name, p.role, p.injury]), widths: [4, 3, 5] }] as DocBlock[])
      : []),
    {
      type: "table",
      rows: [
        ["Medical leave (days)", d.mcDays === undefined ? "Not entered" : String(d.mcDays), "Light duty (days)", d.lightDutyDays === undefined ? "Not entered" : String(d.lightDutyDays)],
        ["Warded 24 hours or more", d.hospitalised24h === undefined ? "Not entered" : d.hospitalised24h ? "Yes" : "No", "Date of diagnosis", d.diagnosedOn ? sgShow(d.diagnosedOn) : ""],
      ],
      widths: [3, 3, 3, 3],
    },
    ...(d.immediateActions ? ([{ type: "heading", text: "Action taken straight away" }, { type: "text", text: d.immediateActions }] as DocBlock[]) : []),
    ...(d.witnesses ? ([{ type: "heading", text: "Witnesses" }, { type: "text", text: d.witnesses }] as DocBlock[]) : []),
    { type: "heading", text: "Reporting to MOM" },
    { type: "text", text: guidance.headline, bold: true },
    { type: "bullets", items: [...guidance.lines, ...(guidance.reportBy && guidance.reportable !== "NO" ? [`Report by: ${sgShow(guidance.reportBy)}`] : [])] },
    { type: "text", text: d.reported ? `Reported to MOM${d.reportRef ? `, reference ${d.reportRef}` : ""}.` : "Not yet marked as reported." },
    { type: "text", text: `Sources: ${guidance.sources.map((s) => `${s.label} (${s.url})`).join("; ")}`, small: true },
    { type: "heading", text: "Sign-off" },
    signOff(["Prepared by", "Reviewed by (WSH officer / manager)"]),
  ];
  return { filename: `Incident-Draft-${sgShow(d.occurredAt).replace(/[^A-Za-z0-9]+/g, "-")}.docx`, contentType: DOCX, body: docx(blocks, { footer: footer(siteName) }) };
}

function incidentSheet(records: SafetyRecordView[], now: Date): Sheet {
  return {
    name: "Incidents",
    rows: [
      ["Date and time", "Type", "Location", "What happened", "People involved", "Medical leave (days)", "Light duty (days)", "Warded 24h+", "MOM report", "Report by", "Status", "MOM reference", "Action taken"],
      ...records.map((r) => {
        const d = r.data as IncidentData;
        const g = incidentGuidance(d);
        return [
          sgShow(d.occurredAt),
          INCIDENT_TYPE_LABELS[d.type],
          d.location,
          d.what,
          d.persons.map((p) => [p.name, p.role, p.injury].filter(Boolean).join(", ")).join("\n"),
          d.mcDays ?? null,
          d.lightDutyDays ?? null,
          d.hospitalised24h === undefined ? null : d.hospitalised24h ? "Yes" : "No",
          g.reportable === "YES" ? "Required" : g.reportable === "CHECK" ? "Check" : "Not required",
          g.reportBy && g.reportable !== "NO" ? sgShow(g.reportBy) : null,
          flagFor(r, now).text,
          d.reportRef,
          d.immediateActions,
        ];
      }),
    ],
    widths: [20, 22, 20, 50, 34, 12, 11, 11, 13, 13, 30, 16, 40],
  };
}

// ---------------------------------------------------------------- certificates and checks

function certSheet(records: SafetyRecordView[], now: Date): Sheet {
  const sorted = [...records].sort((a, b) => (a.dueAt || "").localeCompare(b.dueAt || ""));
  return {
    name: "Certs and checks",
    rows: [
      ["For", "Name / equipment", "Course or check", "Number", "Issued on", "Expires on", "Status", "Notes"],
      ...sorted.map((r) => {
        const d = r.data as CertData;
        return [d.subject === "WORKER" ? "Worker" : "Equipment", d.name, d.item, d.number, d.issuedOn ? sgShow(d.issuedOn) : null, sgShow(d.expiresOn), flagFor(r, now).text, d.notes];
      }),
    ],
    widths: [11, 26, 34, 16, 13, 13, 34, 30],
  };
}

// ---------------------------------------------------------------- entry points

function sheetFor(kind: SafetyKind, records: SafetyRecordView[], now: Date): Sheet {
  switch (kind) {
    case "RA":
      return raSheet(records);
    case "TALK":
      return talkSheet(records);
    case "PERMIT":
      return permitSheet(records, now);
    case "INCIDENT":
      return incidentSheet(records, now);
    case "CERT":
      return certSheet(records, now);
  }
}

/** One record as a Word document. Certificates have no single-record form; use the register. */
export function recordDocx(record: SafetyRecordView, siteName: string): ExportFile | null {
  switch (record.kind) {
    case "RA":
      return raDocx(record, siteName);
    case "TALK":
      return talkDocx(record, siteName);
    case "PERMIT":
      return permitDocx(record, siteName);
    case "INCIDENT":
      return incidentDocx(record, siteName);
    default:
      return null;
  }
}

/** One register as an Excel workbook. */
export function registerXlsx(kind: SafetyKind, records: SafetyRecordView[], now = new Date()): ExportFile {
  return { filename: `${slug(KIND_LABELS[kind])}-${sgShow(now).replace(/ /g, "-")}.xlsx`, contentType: XLSX, body: xlsx([sheetFor(kind, records, now)]) };
}

/** All five registers in one Excel workbook, one sheet each. */
export function allRegistersXlsx(records: SafetyRecordView[], now = new Date()): ExportFile {
  const sheets = SAFETY_KINDS.map((kind) => sheetFor(kind, records.filter((r) => r.kind === kind), now));
  return { filename: `Site-Safety-Registers-${sgShow(now).replace(/ /g, "-")}.xlsx`, contentType: XLSX, body: xlsx(sheets) };
}
