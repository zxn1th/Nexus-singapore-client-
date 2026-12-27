import { prisma } from "../../prisma";
import { connectionService } from "../../ai/connection.service";
import { DATA_BLOCK_RULE, wrapExtract } from "../../ai/prompt-safety";
import type { ModelImage, ModelMessage } from "../../ai/types";
import { ITEM_TYPES, readAnswer, type AiItem } from "./items";
import { failImport, loadExport } from "./imports";
import { photoContext, photosToRead, prepareWeek, weekMessages, type PreparedLine, type PreparedWeek } from "./prep";
import { restoreNames } from "./redact";
import { ChatReaderError, getChatSettings, getImport, saveItem } from "./store";
import { removeImportDir } from "./workdir";
import { MAX_PHOTO_BYTES, readZipEntry, type ZipEntry } from "./zip";

/**
 * Reading one week of a chat with the connected AI. Text goes in chunks; each photo goes with
 * the messages around it. The AI gets no tools: it can only answer in the fixed shape, and its
 * answer is checked before anything is saved. Message text is never logged. The working folder
 * (and the export in it) is deleted when reading ends, fails or is stopped.
 */

export interface ChatProvider {
  providerType: unknown;
  adapter: { generate: (messages: ModelMessage[], options: Record<string, unknown>, config: unknown) => Promise<{ text?: string }> };
  config: unknown;
}

export interface ChatProcessDeps {
  resolveProvider: (workspaceId: string, userId: string) => Promise<ChatProvider>;
  /** Called once a run ends with items; sends the counts-only headline. Left out in some tests. */
  afterRun?: (workspaceId: string, weekStart: string) => Promise<void>;
}

export function defaultChatDeps(): ChatProcessDeps {
  return {
    resolveProvider: (workspaceId, userId) => connectionService.resolveActiveProvider(workspaceId, { userId }) as Promise<ChatProvider>,
  };
}

const MAX_SEND_PHOTO_BYTES = 5 * 1024 * 1024; // the AI providers' usual per-image limit
const MEDIA_TYPES: Record<string, ModelImage["mediaType"]> = { jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", webp: "image/webp", gif: "image/gif" };
const VISION_PROVIDERS = new Set(["ANTHROPIC"]);

const SHAPE = `{"items":[{"type":"${ITEM_TYPES.join("|")}","what":"one plain sentence","where":"place on site or null","when":"when it happened or is due, or null","raised_by":"Person A or null","status":"open|closed|unclear","evidence":{"refs":[12]},"photo_description":"only for photos, else null","reminder_for_owner":false,"action":"what the owner should do, or null"}]}`;

export const TEXT_PROMPT =
  "You read one week of a construction work group chat for its owner and list the workplace safety items in it: hazards, near misses, defects, safety instructions, and follow-ups someone promised. " +
  "People are named Person A, Person B and so on; keep those names, never guess real names. Lines starting with * probably mention safety, but check every line. " +
  "Each line starts with [#number time]. Every item must quote, in evidence.refs, the numbers of the lines it comes from. Do not list anything you cannot point to. " +
  "status is closed only when a line says it was fixed or done, open when it is still waiting, unclear otherwise. Set reminder_for_owner to true and fill action when the owner should do or check something. " +
  "Keep what under 30 words, in plain English. Ignore greetings, jokes and anything not about safety at work. " +
  `Reply with JSON only, in exactly this shape: ${SHAPE}. If there is nothing, reply {"items":[]}. ` +
  DATA_BLOCK_RULE;

export const PHOTO_PROMPT =
  "You look at one photo from a construction work group chat, with the chat lines around it, and list workplace safety items it shows: hazards, defects, unsafe work, missing protection. " +
  "Describe the photo in photo_description in under 25 words, about the work and the conditions only. Never describe faces, never say who anyone is, never read out names, numbers plates or ID cards. " +
  "People in the chat lines are named Person A, Person B and so on. evidence.refs must contain the photo's line number. " +
  "status is closed only when the lines say it was fixed, open when it still needs action, unclear otherwise. " +
  `Reply with JSON only, in exactly this shape: ${SHAPE}. If the photo shows nothing about safety, reply {"items":[]}. ` +
  DATA_BLOCK_RULE;

/** True when the owner pressed Stop, or the import was deleted ("Delete all"). */
async function stopped(workspaceId: string, importId: string): Promise<boolean> {
  const row = await prisma.chatImport.findFirst({ where: { id: importId, workspaceId }, select: { stopRequested: true } });
  return !row || row.stopRequested;
}

/** True when the import was deleted ("Delete all") while the AI was answering: its answer must not be saved. */
async function deleted(workspaceId: string, importId: string): Promise<boolean> {
  return !(await prisma.chatImport.findFirst({ where: { id: importId, workspaceId }, select: { id: true } }));
}

async function saveAnswer(
  workspaceId: string,
  importId: string,
  groupName: string,
  weekStart: string,
  items: AiItem[],
  prepared: PreparedWeek,
  retentionDays: number,
  photo: PreparedLine | null
): Promise<number> {
  let saved = 0;
  for (const item of items) {
    const refs = item.evidence.refs;
    const first = refs.map((r) => prepared.lines[r - 1]?.message.at).filter(Boolean).sort((a, b) => a!.getTime() - b!.getTime())[0];
    if (!first) continue;
    const back = (text: string | null | undefined) => (text ? restoreNames(text, prepared.names).trim() || null : null);
    const photoLine = photo ?? refs.map((r) => prepared.lines[r - 1]).find((l) => l?.message.attachment?.kind === "photo") ?? null;
    await saveItem(
      workspaceId,
      {
        groupName,
        weekStart,
        importId,
        type: item.type,
        what: back(item.what) || item.what,
        place: back(item.where),
        whenText: back(item.when),
        raisedBy: item.raised_by ? prepared.names.toShown.get(item.raised_by.trim()) ?? null : null,
        status: item.status,
        evidenceAt: first,
        photoRef: photoLine?.message.attachment?.fileName || null,
        photoNote: photo ? back(item.photo_description) : null,
        reminder: item.reminder_for_owner && item.action ? back(item.action) : null,
      },
      retentionDays
    );
    saved += 1;
  }
  return saved;
}

async function ask(provider: ChatProvider, system: string, user: string, images?: ModelImage[]): Promise<string> {
  const res = await provider.adapter.generate(
    [
      { role: "system", content: system },
      { role: "user", content: user, ...(images ? { images } : {}) },
    ],
    { maxTokens: 2500, temperature: 0.1, timeoutMs: 120000, responseFormat: "json" },
    provider.config
  );
  return String(res?.text || "");
}

/**
 * Reads an import that is READY. Runs to the end (callers that should not wait start it without
 * awaiting). Never throws: failures are written on the import as a plain reason.
 */
export async function runImport(workspaceId: string, importId: string, userId: string, deps: ChatProcessDeps = defaultChatDeps()): Promise<void> {
  let weekStart = "";
  try {
    const claimed = await prisma.chatImport.updateMany({ where: { id: importId, workspaceId, status: "READY" }, data: { status: "PROCESSING", stopRequested: false, error: null } });
    if (claimed.count !== 1) throw new ChatReaderError("This import is not ready to read.", 409);
    const row = await getImport(workspaceId, importId);
    weekStart = row.weekStart;
    const settings = await getChatSettings(workspaceId);
    const provider = await deps.resolveProvider(workspaceId, userId);
    if (String(provider.providerType).toUpperCase() === "DETERMINISTIC") throw new ChatReaderError("Connect an AI first (Settings, AI). NEXUS needs it to read the chat.");

    const loaded = loadExport(workspaceId, importId, row.fileKind);
    const prepared = prepareWeek(weekMessages(loaded.chat.messages, row.weekStart));
    const canSeePhotos = VISION_PROVIDERS.has(String(provider.providerType).toUpperCase());
    const photos = canSeePhotos ? photosToRead(prepared, settings.photosMode).filter((l) => loaded.photos.has(l.message.attachment!.fileName.toLowerCase())) : [];
    await prisma.chatImport.update({ where: { id: importId }, data: { chunksTotal: prepared.chunks.length, photosToRead: photos.length } });

    let found = 0;
    let dropped = 0;
    let unread = 0;
    let halted = false;
    let removed = false;
    for (let i = 0; i < prepared.chunks.length; i += 1) {
      if (await stopped(workspaceId, importId)) {
        halted = true;
        break;
      }
      const chunk = prepared.chunks[i];
      const refs = new Set(chunk.lines.map((l) => l.ref));
      const reply = await ask(provider, TEXT_PROMPT, `${wrapExtract(`Work chat, part ${i + 1} of ${prepared.chunks.length}`, chunk.text, "CHAT")}\n\nList the safety items.`);
      if (await deleted(workspaceId, importId)) {
        removed = true;
        break;
      }
      const answer = readAnswer(reply, refs);
      if (!answer.understood) unread += 1;
      dropped += answer.dropped;
      found += await saveAnswer(workspaceId, importId, row.groupName, row.weekStart, answer.items, prepared, settings.retentionDays, null);
      await prisma.chatImport.updateMany({ where: { id: importId, workspaceId }, data: { chunksDone: i + 1, itemsFound: found, itemsDropped: dropped } });
    }

    let photosDone = 0;
    for (const p of halted || removed ? [] : photos) {
      if (await stopped(workspaceId, importId)) {
        halted = true;
        break;
      }
      const entry = loaded.photos.get(p.message.attachment!.fileName.toLowerCase()) as ZipEntry;
      const ext = (entry.name.split(".").pop() || "").toLowerCase();
      const mediaType = MEDIA_TYPES[ext];
      photosDone += 1;
      if (!mediaType || entry.size > MAX_SEND_PHOTO_BYTES || !loaded.zipPath) {
        await prisma.chatImport.updateMany({ where: { id: importId, workspaceId }, data: { photosDone } });
        continue; // a format the AI cannot read (HEIC) or too large: counted as done, not sent
      }
      const bytes = readZipEntry(loaded.zipPath, entry, MAX_PHOTO_BYTES);
      const reply = await ask(provider, PHOTO_PROMPT, `${wrapExtract("Chat lines around the photo", photoContext(prepared, p.ref), "CHAT")}\n\nThe photo is line #${p.ref}. List the safety items it shows.`, [
        { mediaType, data: bytes.toString("base64") },
      ]);
      if (await deleted(workspaceId, importId)) {
        removed = true;
        break;
      }
      const answer = readAnswer(reply, new Set([p.ref]));
      if (!answer.understood) unread += 1;
      dropped += answer.dropped;
      found += await saveAnswer(workspaceId, importId, row.groupName, row.weekStart, answer.items, prepared, settings.retentionDays, p);
      await prisma.chatImport.updateMany({ where: { id: importId, workspaceId }, data: { photosDone, itemsFound: found, itemsDropped: dropped } });
    }

    if (removed) {
      removeImportDir(workspaceId, importId);
      return;
    }
    const note = unread > 0 ? `${unread} part${unread === 1 ? "" : "s"} came back in a shape NEXUS could not use and were skipped.` : !canSeePhotos && prepared.lines.some((l) => l.message.attachment?.kind === "photo") ? "Your AI provider cannot read photos in NEXUS yet, so photos were skipped." : null;
    await prisma.chatImport.updateMany({
      where: { id: importId, workspaceId },
      data: { status: halted ? "STOPPED" : "DONE", finishedAt: new Date(), error: note },
    });
    removeImportDir(workspaceId, importId);
    if (deps.afterRun) await deps.afterRun(workspaceId, row.weekStart).catch(() => undefined);
  } catch (err) {
    // The reason is our own plain sentence or a fixed line; chat text never reaches it or the log.
    await failImport(workspaceId, importId, err, "Reading stopped because the AI did not answer or the file could not be read. Items found before that are kept. Choose the file again to retry.");
    console.warn(`[NEXUS Chat summary] Reading stopped with an error (week ${weekStart || "unknown"}).`);
  }
}

/** Asks a running import to stop after the part it is on. */
export async function requestStop(workspaceId: string, importId: string): Promise<void> {
  const res = await prisma.chatImport.updateMany({ where: { id: importId, workspaceId, status: "PROCESSING" }, data: { stopRequested: true } });
  if (res.count !== 1) throw new ChatReaderError("This import is not running.", 409);
}
