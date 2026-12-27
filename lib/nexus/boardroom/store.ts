import { prisma } from "../../prisma";
import { sgToday } from "../invoices/invoices";
import { boardroomNumbers } from "./numbers";
import { CouncilError, runCouncil, type Ask } from "./council";
import {
  STALE_RUNNING_MS,
  councilLenses,
  detectTopics,
  evidenceThin,
  orderLenses,
  professionalNote,
  reviewBriefLines,
  type BoardroomBrief,
  type BoardroomNumber,
  type CouncilMode,
  type CouncilRound,
  type LensId,
  type Outcome,
  type ProfessionalTopic,
  type Verdict,
} from "./rules";

/**
 * Boardroom sessions on this PC: start one (the council runs on the user's own AI), list past
 * ones, and record what happened after the 7-day test. Advice only: nothing here sends, posts,
 * pays or changes anything outside this table.
 */

export const MAX_SESSIONS_LISTED = 50;

export interface BoardroomSessionView {
  id: string;
  decision: string;
  brief: BoardroomBrief;
  numbers: BoardroomNumber[];
  mode: CouncilMode;
  lenses: LensId[];
  topics: ProfessionalTopic[];
  professionalNote: string | null;
  status: "RUNNING" | "DONE" | "FAILED";
  rounds: CouncilRound[];
  verdict: Verdict | null;
  aiCalls: number;
  errorMessage: string | null;
  reviewOn: string | null;
  reviewDue: boolean;
  outcome: Outcome | null;
  outcomeNote: string | null;
  outcomeAt: string | null;
  createdAt: string;
  createdOn: string;
}

type Row = NonNullable<Awaited<ReturnType<typeof prisma.boardroomSession.findFirst>>>;

function parse<T>(json: string | null | undefined, fallback: T): T {
  try {
    return json ? (JSON.parse(json) as T) : fallback;
  } catch {
    return fallback;
  }
}

function view(row: Row, today: string): BoardroomSessionView {
  const topics = row.topics ? (row.topics.split(",").filter(Boolean) as ProfessionalTopic[]) : [];
  const status = row.status === "DONE" || row.status === "FAILED" ? row.status : "RUNNING";
  return {
    id: row.id,
    decision: row.decision,
    brief: parse<BoardroomBrief>(row.briefJson, { decision: row.decision, options: [], facts: {} as BoardroomBrief["facts"] }),
    numbers: parse<BoardroomNumber[]>(row.numbersJson, []),
    mode: row.mode === "FULL" ? "FULL" : "QUICK",
    lenses: orderLenses(row.lenses.split(",")),
    topics,
    professionalNote: professionalNote(topics),
    status,
    rounds: parse<CouncilRound[]>(row.roundsJson, []),
    verdict: parse<Verdict | null>(row.verdictJson, null),
    aiCalls: row.aiCalls,
    errorMessage: row.errorMessage,
    reviewOn: row.reviewOn,
    reviewDue: status === "DONE" && !row.outcome && Boolean(row.reviewOn && row.reviewOn <= today),
    outcome: (row.outcome as Outcome | null) ?? null,
    outcomeNote: row.outcomeNote,
    outcomeAt: row.outcomeAt?.toISOString() ?? null,
    createdAt: row.createdAt.toISOString(),
    createdOn: sgToday(row.createdAt),
  };
}

export class BoardroomNotFoundError extends Error {
  readonly statusCode = 404;
  constructor() {
    super("That Boardroom session was not found.");
  }
}

/** Sessions cut off mid-debate (the app was closed) show as failed instead of running forever. */
async function closeStale(workspaceId: string, now: Date): Promise<void> {
  await prisma.boardroomSession.updateMany({
    where: { workspaceId, status: "RUNNING", createdAt: { lt: new Date(now.getTime() - STALE_RUNNING_MS) } },
    data: { status: "FAILED", errorMessage: "The council was cut off before it finished. Start it again." },
  });
}

export async function listSessions(workspaceId: string, now = new Date()): Promise<BoardroomSessionView[]> {
  await closeStale(workspaceId, now);
  const rows = await prisma.boardroomSession.findMany({ where: { workspaceId }, orderBy: { createdAt: "desc" }, take: MAX_SESSIONS_LISTED });
  const today = sgToday(now);
  return rows.map((r) => view(r, today));
}

export async function getSession(workspaceId: string, id: string, now = new Date()): Promise<BoardroomSessionView> {
  const row = await prisma.boardroomSession.findFirst({ where: { id, workspaceId } });
  if (!row) throw new BoardroomNotFoundError();
  return view(row, sgToday(now));
}

export interface StartInput {
  brief: BoardroomBrief;
  mode: CouncilMode;
  lenses?: string[];
}

/**
 * Saves the session first (with the numbers NEXUS used), then runs the council and saves the
 * rounds and verdict. A failed AI call saves what was done and a plain reason.
 */
export async function startSession(workspaceId: string, userId: string, input: StartInput, ask: Ask, now = new Date()): Promise<BoardroomSessionView> {
  const today = sgToday(now);
  const { brief, mode } = input;
  const lenses = councilLenses(brief, mode, input.lenses);
  const topics = detectTopics([brief.decision, ...brief.options, ...Object.values(brief.facts).map((f) => f.value)].join(" "));
  const thin = evidenceThin(brief);
  const numbers = await boardroomNumbers(workspaceId, now);

  const row = await prisma.boardroomSession.create({
    data: {
      workspaceId,
      createdByUserId: userId,
      decision: brief.decision,
      briefJson: JSON.stringify(brief),
      numbersJson: JSON.stringify(numbers),
      mode,
      lenses: lenses.join(","),
      topics: topics.join(","),
      status: "RUNNING",
      createdAt: now,
    },
  });

  try {
    const result = await runCouncil({ brief, numbers, lenses, topics, thin }, mode, today, ask);
    const done = await prisma.boardroomSession.update({
      where: { id: row.id },
      data: {
        status: "DONE",
        roundsJson: JSON.stringify(result.rounds),
        verdictJson: JSON.stringify(result.verdict),
        aiCalls: result.aiCalls,
        reviewOn: result.verdict.test.reviewOn,
      },
    });
    return view(done, today);
  } catch (err) {
    const message = err instanceof CouncilError ? err.message : "The council could not finish. Try again.";
    const failed = await prisma.boardroomSession.update({
      where: { id: row.id },
      data: {
        status: "FAILED",
        errorMessage: message.slice(0, 300),
        aiCalls: err instanceof CouncilError ? err.aiCalls : 0,
        roundsJson: JSON.stringify(err instanceof CouncilError ? err.rounds : []),
      },
    });
    return view(failed, today);
  }
}

/** Keep, change or stop, and what really happened. Only for a finished session with a test. */
export async function recordOutcome(workspaceId: string, id: string, outcome: Outcome, note: string, now = new Date()): Promise<BoardroomSessionView> {
  const row = await prisma.boardroomSession.findFirst({ where: { id, workspaceId } });
  if (!row) throw new BoardroomNotFoundError();
  if (row.status !== "DONE" || !row.reviewOn) {
    throw Object.assign(new Error("Only a finished session with a 7-day test can be reviewed."), { statusCode: 409 });
  }
  const saved = await prisma.boardroomSession.update({
    where: { id },
    data: { outcome, outcomeNote: note.trim() || null, outcomeAt: now },
  });
  return view(saved, sgToday(now));
}

export async function deleteSession(workspaceId: string, id: string): Promise<void> {
  const { count } = await prisma.boardroomSession.deleteMany({ where: { id, workspaceId } });
  if (count === 0) throw new BoardroomNotFoundError();
}

/** Finished tests due today or earlier with no outcome yet. */
export async function dueTests(workspaceId: string, now = new Date()): Promise<Array<{ id: string; createdOn: string; reviewOn: string }>> {
  const today = sgToday(now);
  const rows = await prisma.boardroomSession.findMany({
    where: { workspaceId, status: "DONE", outcome: null, reviewOn: { not: null, lte: today } },
    orderBy: { reviewOn: "asc" },
    select: { id: true, createdAt: true, reviewOn: true },
    take: 20,
  });
  return rows.map((r) => ({ id: r.id, createdOn: sgToday(r.createdAt), reviewOn: r.reviewOn as string }));
}

/** The Today brief's Boardroom lines, or null when nothing is due. Counts and dates only. */
export async function boardroomBriefLines(workspaceId: string, now = new Date()) {
  return reviewBriefLines(await dueTests(workspaceId, now));
}
