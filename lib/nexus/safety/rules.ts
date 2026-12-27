import type { IncidentData, PermitType } from "./types";
import { addDays, sgDate, sgDay } from "./types";

/**
 * Regulation notes for the Site Safety pack. Every note here was checked on 10 Nov 2026 against
 * the official page named beside it (MOM or the WSH Council); the check log is
 * research/nexus-next/site-safety-regulation-refs.md. Items that could not be confirmed on an
 * official page are left out on purpose. NEXUS only drafts and reminds: the user confirms with
 * their WSH officer and files with MOM themselves.
 */

export const DISCLAIMER = "Draft only. Check with your WSH officer before use.";
export const RULES_CHECKED_ON = "10 Nov 2026";

export interface Source {
  label: string;
  url: string;
}

export const SOURCES = {
  incidentReporting: { label: "MOM: What and when to report", url: "https://www.mom.gov.sg/workplace-safety-and-health/work-accident-reporting/what-and-when-to-report" },
  howToReport: { label: "MOM: Report a work-related accident", url: "https://www.mom.gov.sg/workplace-safety-and-health/work-accident-reporting/report-a-work-related-accident" },
  iReport: { label: "MOM: WSH Incident Reporting eService", url: "https://www.mom.gov.sg/eservices/services/wsh-incident-reporting" },
  notify: { label: "Notify the WSH Commissioner", url: "https://go.gov.sg/notify-wshcommissioner" },
  riskCode: {
    label: "WSH Council: Code of Practice on WSH Risk Management (3rd revision, 2021)",
    url: "https://www.tal.sg/wshc/-/media/tal/wshc/resources/publications/codes-of-practice/files/code-of-practice-risk-management-third-revision-2021.pdf",
  },
  toolbox: { label: "WSH Council: Guide to Effective Toolbox Meeting", url: "https://www.tal.sg/wshc/-/media/tal/wshc/resources/publications/guides-and-handbooks/files/toolbox_meeting_guide.ashx" },
  workAtHeight: { label: "WSH Council: Preventing falls from heights", url: "https://www.tal.sg/wshc/topics/work-at-height/preventing-falls-from-heights" },
  lifting: {
    label: "MOM Circular 2025-05: Test and examination of lifting equipment",
    url: "https://www.mom.gov.sg/-/media/mom/documents/safety-health/circulars/2025/circular-20250829-test-and-examination-requirements-for-lifting-equipment.pdf",
  },
  pressureVessels: { label: "MOM: Pressure vessels, regular inspections", url: "https://www.mom.gov.sg/workplace-safety-and-health/pressure-vessels/regular-inspections" },
  safetyCourse: { label: "MOM: How often workers renew their safety orientation course", url: "https://www.mom.gov.sg/faq/wsh-training/how-often-must-workers-renew-their-soc-certification" },
} satisfies Record<string, Source>;

// ---------------------------------------------------------------- risk matrix (5 x 5)

/** Level names from the Code of Practice on WSH Risk Management, Tables 4 and 5. */
export const SEVERITY_LEVELS = ["Negligible", "Minor", "Moderate", "Major", "Catastrophic"] as const;
export const LIKELIHOOD_LEVELS = ["Rare", "Remote", "Occasional", "Frequent", "Almost certain"] as const;
export const SEVERITY_HINTS = ["Negligible injury", "First aid only", "Needs medical treatment", "Serious injury or serious occupational disease", "Death, fatal disease or several major injuries"] as const;
export const LIKELIHOOD_HINTS = ["Not expected, but still possible", "Not likely under normal conditions", "Possible, or known to happen", "Happens commonly", "Happens again and again"] as const;

export type RiskBand = "LOW" | "MEDIUM" | "HIGH";

export const RISK_BANDS: Array<{ band: RiskBand; min: number; max: number; label: string; action: string }> = [
  { band: "LOW", min: 1, max: 3, label: "Low", action: "Acceptable. Keep the controls in place and keep monitoring." },
  { band: "MEDIUM", min: 4, max: 12, label: "Medium", action: "Tolerable. Bring the risk as low as is practical within a set time. Needs management attention." },
  { band: "HIGH", min: 15, max: 25, label: "High", action: "Not acceptable. Bring the risk down to at least Medium before work starts. Needs management review." },
];
/** The Code shows these bands as an example and lets each company set its own. */
export const RISK_BAND_NOTE = "Risk levels follow the example 5 x 5 matrix in the Code of Practice on WSH Risk Management. Your company may set its own levels.";
export const CONTROL_ORDER = "Pick controls in this order: remove the hazard, replace it with something safer, engineering controls, safe work procedures and training, then PPE.";

export function riskScore(severity: number, likelihood: number): number {
  return severity * likelihood;
}

export function riskBand(score: number): (typeof RISK_BANDS)[number] {
  // 5 x 5 products never land in the gaps (13, 14), so the nearest band below is the right one.
  return [...RISK_BANDS].reverse().find((b) => score >= b.min) || RISK_BANDS[0];
}

/** A risk assessment must be reviewed at least this often (counted from its last approval). */
export const RA_REVIEW_YEARS = 3;
export const RA_REVIEW_NOTE = `Review at least once every ${RA_REVIEW_YEARS} years, and sooner after any injury, a big change in the work, or new information about the risks. The manager of the area approves the risk assessment before work starts. Keep risk assessment records for at least 3 years.`;

export function defaultRaReview(assessedOn: string): string {
  return addDays(assessedOn, RA_REVIEW_YEARS * 365);
}

// ---------------------------------------------------------------- toolbox talks

export const TOOLBOX_NOTE = "WSH Council guidance (not a law): hold a short toolbox meeting every day before work starts, in a language everyone understands, and record the key points.";

// ---------------------------------------------------------------- incident reporting

export const REPORT_WITHIN_DAYS = 10;
const KEEP_NOTE = "Keep the submitted report for 3 years. If the deadline has passed, still report and give the reason for the delay.";
const WHO_NOTE = "The employer reports for its own workers. For a subcontractor's worker, the subcontractor reports.";

export interface IncidentGuidance {
  /** YES: must be reported to MOM. NO: no MOM report needed from what was entered. CHECK: depends on a detail not entered yet. */
  reportable: "YES" | "NO" | "CHECK";
  headline: string;
  lines: string[];
  /** The safe date to submit the report by, when one applies. */
  reportBy: string | null;
  /** The WSH Commissioner must be told as soon as reasonably practicable. */
  notifyFirst: boolean;
  sources: Source[];
}

/** What the reporting rules mean for this incident, from the details entered so far. */
export function incidentGuidance(data: IncidentData): IncidentGuidance {
  const happened = sgDay(sgDate(data.occurredAt, false));
  const within = (from: string) => addDays(from, REPORT_WITHIN_DAYS);
  const file = "You file the report yourself on MOM's WSH Incident Reporting eService. NEXUS only prepares the draft.";
  const reportSources = [SOURCES.incidentReporting, SOURCES.howToReport, SOURCES.iReport];

  if (data.type === "DEATH") {
    return {
      reportable: "YES",
      headline: "Must be reported to MOM",
      lines: [
        "Tell the WSH Commissioner as soon as you reasonably can (go.gov.sg/notify-wshcommissioner).",
        `Submit the incident report within ${REPORT_WITHIN_DAYS} days of the accident.`,
        WHO_NOTE,
        file,
        KEEP_NOTE,
      ],
      reportBy: within(happened),
      notifyFirst: true,
      sources: [...reportSources, SOURCES.notify],
    };
  }
  if (data.type === "DANGEROUS_OCCURRENCE") {
    return {
      reportable: "CHECK",
      headline: "Check the official list: dangerous occurrences must be reported",
      lines: [
        "If this is a dangerous occurrence under the regulations (for example a crane toppling), it must be reported even though no one was hurt.",
        "The occupier of the site tells the WSH Commissioner as soon as reasonably practicable (go.gov.sg/notify-wshcommissioner).",
        `The occupier submits the incident report within ${REPORT_WITHIN_DAYS} days of the occurrence.`,
        "Ask your WSH officer whether this event is on the official list.",
        file,
        KEEP_NOTE,
      ],
      reportBy: within(happened),
      notifyFirst: true,
      sources: [...reportSources, SOURCES.notify],
    };
  }
  if (data.type === "OCCUPATIONAL_DISEASE") {
    return {
      reportable: "YES",
      headline: "Must be reported to MOM",
      lines: [
        `The employer submits the report within ${REPORT_WITHIN_DAYS} days of receiving the doctor's diagnosis. The doctor also reports separately.`,
        ...(data.diagnosedOn ? [] : ["Add the date you received the diagnosis and NEXUS will work out the date."]),
        file,
        KEEP_NOTE,
      ],
      reportBy: data.diagnosedOn ? within(data.diagnosedOn) : null,
      notifyFirst: false,
      sources: reportSources,
    };
  }
  if (data.type === "INJURY") {
    const anyLeave = (data.mcDays ?? 0) > 0 || (data.lightDutyDays ?? 0) > 0 || data.hospitalised24h === true;
    const unknown = data.mcDays === undefined && data.lightDutyDays === undefined && data.hospitalised24h === undefined;
    const counted = `The ${REPORT_WITHIN_DAYS} days count from when the employer first knew of the accident. NEXUS counts from the accident date to stay on the safe side.`;
    if (anyLeave) {
      return {
        reportable: "YES",
        headline: "Must be reported to MOM",
        lines: [
          "A work injury with any medical leave (MC), any light duty or a hospital stay must be reported.",
          `Submit the incident report within ${REPORT_WITHIN_DAYS} days.`,
          counted,
          "If the worker later dies, tell the WSH Commissioner immediately.",
          WHO_NOTE,
          file,
          KEEP_NOTE,
        ],
        reportBy: within(happened),
        notifyFirst: false,
        sources: reportSources,
      };
    }
    if (unknown) {
      return {
        reportable: "CHECK",
        headline: "Check: was any medical leave or light duty given?",
        lines: [
          "A work injury must be reported to MOM if the worker gets any medical leave (MC) or any light duty.",
          `If so, the report is due within ${REPORT_WITHIN_DAYS} days.`,
          counted,
          "Add the medical leave or light duty days to this draft and NEXUS will confirm.",
        ],
        reportBy: within(happened),
        notifyFirst: false,
        sources: reportSources,
      };
    }
    return {
      reportable: "NO",
      headline: "No MOM report needed from what you entered",
      lines: ["No medical leave, light duty or hospital stay was recorded. Keep this record, and update it if the doctor gives leave later."],
      reportBy: null,
      notifyFirst: false,
      sources: [SOURCES.incidentReporting],
    };
  }
  return {
    reportable: "NO",
    headline: "No MOM report needed for a near miss",
    lines: ["Keep the record, fix the cause and brief the team. Review the risk assessment for this work."],
    reportBy: null,
    notifyFirst: false,
    sources: [SOURCES.incidentReporting],
  };
}

// ---------------------------------------------------------------- permits

/** A short reminder list shown on each permit form. Good practice only, not a list of legal requirements. */
export const PERMIT_CHECKS: Record<PermitType, string[]> = {
  HOT_WORK: ["Remove or cover anything that can burn nearby.", "Fire extinguisher at hand.", "Fire watch during the work and after it stops."],
  CONFINED_SPACE: ["Gas test before entry and during the work.", "Attendant at the entrance at all times.", "Rescue plan and equipment ready."],
  WORK_AT_HEIGHT: ["Guard rails or anchor points checked.", "Harness inspected and hooked on.", "Area below kept clear."],
  LIFTING: ["Lifting plan briefed to the crew.", "Lifting gear checked and within its safe load.", "Lifting zone kept clear."],
  EXCAVATION: ["Underground services checked.", "Sides shored or sloped.", "Safe way in and out."],
  DEMOLITION: ["Services cut off and confirmed.", "Structure checked by a competent person.", "Area barricaded."],
  OTHER: ["Risk assessment briefed to the crew.", "Controls in place before work starts."],
};

/** Verified note for work-at-height permits; other permit types carry no legal note in this version. */
export const PERMIT_NOTES: Partial<Record<PermitType, { text: string; source: Source }>> = {
  WORK_AT_HEIGHT: {
    text: "WSH Council: a permit to work is needed where a person could fall more than 3 metres. The supervisor applies, the work-at-height safety assessor checks the site, and the authorised manager approves. Display the permit at the work area.",
    source: SOURCES.workAtHeight,
  },
};
export const PERMIT_GENERAL_NOTE = "NEXUS tracks the permits you issue. It does not decide which work needs a permit: follow your own permit system and your WSH officer.";

// ---------------------------------------------------------------- examination and course intervals

export interface IntervalHint {
  item: string;
  every: string;
  /** Months to add to the last examination date to suggest the next due date. */
  months: number;
  by: string;
}

/** How often lifting equipment and pressure vessels must be examined (MOM, checked 10 Nov 2026). */
export const EQUIPMENT_INTERVALS: IntervalHint[] = [
  { item: "Lift", every: "Every 6 months", months: 6, by: "Authorised Examiner" },
  { item: "Hoist (materials only)", every: "Every 12 months", months: 12, by: "Authorised Examiner" },
  { item: "Tower crane, fixed crane or other lifting machine", every: "Every 12 months", months: 12, by: "Authorised Examiner" },
  { item: "Mobile crane or piling machine", every: "Every 12 months", months: 12, by: "Authorised Examiner" },
  { item: "Mobile crane used to lift people", every: "Every 6 months", months: 6, by: "Authorised Examiner" },
  { item: "Personnel work platform", every: "Every 6 months", months: 6, by: "Authorised Examiner" },
  { item: "Lifting platform (materials only)", every: "Every 12 months", months: 12, by: "Authorised Examiner" },
  { item: "Lifting appliance", every: "Every 12 months", months: 12, by: "Authorised Examiner" },
  { item: "Lifting gear", every: "Every 12 months", months: 12, by: "Authorised Examiner or a competent person appointed by the occupier" },
  { item: "Lifting cage for people", every: "Every 6 months", months: 6, by: "Authorised Examiner or a competent person appointed by the occupier" },
  { item: "Steam boiler", every: "Every year", months: 12, by: "Authorised Examiner or MOM-authorised boiler inspector" },
  { item: "Air receiver or steam receiver", every: "Every 2 years", months: 24, by: "Authorised Examiner or MOM-authorised boiler inspector" },
];
export const EQUIPMENT_INTERVAL_NOTE = "MOM no longer sends reminder notices for pressure vessels, so owners track the due dates themselves.";

/** Worker course validity that MOM states officially. */
export const COURSE_HINTS: Array<{ item: string; every: string }> = [
  { item: "Construction Safety Orientation Course (CSOC)", every: "Renew every 2 years (6 years or less in the industry) or every 4 years (more than 6 years)" },
  { item: "WSH Coordinator refresher (construction)", every: "Valid for 2 years" },
  { item: "Forklift operator refresher", every: "Every 3 years, from 1 Jan 2027" },
];
export const COURSE_NOTE = "Other courses (work at height, lifting, rigger and signalman, scaffold, confined space, first aid) have no official expiry period. Enter an expiry date only if the training provider or your client gives one.";

// ---------------------------------------------------------------- reminders

/** Certificates and equipment checks: remind this many days before the expiry date. */
export const CERT_REMIND_DAYS = [30, 7] as const;
/** Permits: remind when this many hours are left. */
export const PERMIT_REMIND_HOURS = 2;
/** Risk assessments: remind this many days before the review date. */
export const RA_REMIND_DAYS = 30;
/** Incident reports: remind this many days before the report-by date. */
export const INCIDENT_REMIND_DAYS = 3;
