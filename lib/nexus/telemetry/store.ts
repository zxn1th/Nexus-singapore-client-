import { prisma } from "../../prisma";

/** The one UsageTelemetry row for this installation. */
const ROW_ID = "device";

export interface TelemetryState {
  /** null until the user answers; only true allows sending. */
  consent: boolean | null;
  consentAt: Date | null;
  /** The random id sent as deviceHash; null until consent is first given. */
  telemetryId: string | null;
  firstStartAt: Date;
  /** Steps already reported under the current id (see eventKey). */
  sentEvents: string[];
}

export interface TelemetryStore {
  /** Reads the row, creating it on first use. */
  read(): Promise<TelemetryState>;
  setConsent(consent: boolean, at: Date): Promise<TelemetryState>;
  /** Replaces the id and forgets the steps sent under the old one (a new id is a new device to the server). */
  rotateId(telemetryId: string): Promise<TelemetryState>;
  markSent(key: string): Promise<void>;
}

function splitEvents(raw: string): string[] {
  return raw
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
}

function toState(row: { consent: boolean | null; consentAt: Date | null; telemetryId: string | null; firstStartAt: Date; sentEvents: string }): TelemetryState {
  return {
    consent: row.consent,
    consentAt: row.consentAt,
    telemetryId: row.telemetryId,
    firstStartAt: row.firstStartAt,
    sentEvents: splitEvents(row.sentEvents),
  };
}

/** The first start of an existing install is best known from its oldest account. */
async function firstStartGuess(): Promise<Date> {
  const oldest = await prisma.user.findFirst({ orderBy: { createdAt: "asc" }, select: { createdAt: true } });
  return oldest?.createdAt ?? new Date();
}

async function readOrCreate() {
  const row = await prisma.usageTelemetry.findUnique({ where: { id: ROW_ID } });
  if (row) return row;
  try {
    return await prisma.usageTelemetry.create({ data: { id: ROW_ID, firstStartAt: await firstStartGuess() } });
  } catch {
    // Created at the same moment by another request (or the desktop first-run window).
    return prisma.usageTelemetry.findUniqueOrThrow({ where: { id: ROW_ID } });
  }
}

export const prismaTelemetryStore: TelemetryStore = {
  async read() {
    return toState(await readOrCreate());
  },
  async setConsent(consent, at) {
    await readOrCreate();
    const row = await prisma.usageTelemetry.update({ where: { id: ROW_ID }, data: { consent, consentAt: at } });
    return toState(row);
  },
  async rotateId(telemetryId) {
    await readOrCreate();
    return toState(await prisma.usageTelemetry.update({ where: { id: ROW_ID }, data: { telemetryId, sentEvents: "" } }));
  },
  async markSent(key) {
    const row = await readOrCreate();
    const events = splitEvents(row.sentEvents);
    if (events.includes(key)) return;
    await prisma.usageTelemetry.update({ where: { id: ROW_ID }, data: { sentEvents: [...events, key].join(",") } });
  },
};
