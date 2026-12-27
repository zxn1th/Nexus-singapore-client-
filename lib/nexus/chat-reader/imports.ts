import fs from "node:fs";
import { prisma } from "../../prisma";
import { LAYOUT_LABELS, type LayoutId } from "./layout";
import { parseChat, type ParsedChat } from "./parser";
import { photosToRead, prepareWeek, weekMessages } from "./prep";
import { ChatReaderError, getChatSettings, getImport, rememberGroup, cleanGroupName, type PhotoMode } from "./store";
import { isWeekStart, lastFullWeek, weekLabel, weekStartFor } from "./week";
import { ensureImportDir, removeImportDir, uploadPath } from "./workdir";
import { MAX_CHAT_TEXT_BYTES, MAX_EXPORT_BYTES, MAX_PHOTOS, ZipSafetyError, findChatEntry, listZip, readZipEntry, type ZipEntry } from "./zip";
import { attachmentKind } from "./parser";

/**
 * Choosing a file: the page sends the export in pieces (each under the app's 10 MB request
 * limit) into the private working folder, then asks for a preview. Nothing is sent anywhere.
 */

export const UPLOAD_PIECE_BYTES = 8 * 1024 * 1024;

export async function createImport(workspaceId: string, userId: string, input: { fileName: unknown; size: unknown; groupName: unknown; confirmNewGroup?: boolean }) {
  const settings = await getChatSettings(workspaceId);
  if (!settings.noticeAccepted) throw new ChatReaderError("Read and accept the notice before the first import.", 409);
  const groupName = cleanGroupName(input.groupName);
  const known = settings.groups.some((g) => g.toLowerCase() === groupName.toLowerCase());
  if (!known && !input.confirmNewGroup) throw new ChatReaderError("Confirm that this is the right group name before NEXUS reads the file.", 409);
  const name = typeof input.fileName === "string" ? input.fileName.toLowerCase() : "";
  const fileKind = name.endsWith(".zip") ? "zip" : name.endsWith(".txt") ? "txt" : null;
  if (!fileKind) throw new ChatReaderError("Choose the .zip (or .txt) file that WhatsApp's Export chat made.");
  const size = Number(input.size);
  const limit = fileKind === "zip" ? MAX_EXPORT_BYTES : MAX_CHAT_TEXT_BYTES;
  if (!Number.isInteger(size) || size <= 0) throw new ChatReaderError("That file is empty.");
  if (size > limit) throw new ChatReaderError(fileKind === "zip" ? "This file is bigger than 500 MB. Export one week at a time." : "This chat file is bigger than 50 MB. Export one week at a time.");
  if (!known) await rememberGroup(workspaceId, groupName);
  const row = await prisma.chatImport.create({
    data: { workspaceId, groupName, weekStart: lastFullWeek(new Date()), fileKind, bytesExpected: size, createdByUserId: userId },
  });
  ensureImportDir(workspaceId, row.id);
  return row;
}

/** Adds one piece of the file at its offset. Pieces must arrive in order. */
export async function appendPiece(workspaceId: string, importId: string, offset: number, piece: Buffer) {
  const row = await getImport(workspaceId, importId);
  if (row.status !== "UPLOADING") throw new ChatReaderError("This file is already uploaded.", 409);
  if (offset !== row.bytesReceived) throw new ChatReaderError("A piece of the file arrived out of order. Choose the file again.", 409);
  if (piece.length === 0 || piece.length > UPLOAD_PIECE_BYTES) throw new ChatReaderError("A piece of the file was the wrong size. Choose the file again.");
  if (row.bytesReceived + piece.length > row.bytesExpected) throw new ChatReaderError("The file is bigger than it said. Choose it again.");
  const bytesReceived = row.bytesReceived + piece.length;
  // Claim this offset first, so two requests for the same piece can never both be written.
  const claimed = await prisma.chatImport.updateMany({ where: { id: row.id, workspaceId, status: "UPLOADING", bytesReceived: offset }, data: { bytesReceived } });
  if (claimed.count !== 1) throw new ChatReaderError("A piece of the file arrived out of order. Choose the file again.", 409);
  try {
    ensureImportDir(workspaceId, importId);
    fs.appendFileSync(uploadPath(workspaceId, importId), piece, { mode: 0o600 });
  } catch (err) {
    await failImport(workspaceId, importId, err, "NEXUS could not save the file on this PC. Choose it again.");
    throw new ChatReaderError("NEXUS could not save the file on this PC. Choose it again.", 500);
  }
  const done = bytesReceived === row.bytesExpected;
  return prisma.chatImport.update({ where: { id: row.id }, data: done ? { status: "READY" } : {} });
}

export interface LoadedExport {
  chat: ParsedChat;
  /** Photo entries in the zip, by lower-case file name. Empty for a .txt file. */
  photos: Map<string, ZipEntry>;
  zipPath: string | null;
}

/** Reads the uploaded file from the working folder: checks the zip, finds the chat text, parses it. */
export function loadExport(workspaceId: string, importId: string, fileKind: string): LoadedExport {
  const file = uploadPath(workspaceId, importId);
  if (!fs.existsSync(file)) throw new ChatReaderError("The file is no longer on this PC. Choose it again.", 410);
  let text: string;
  const photos = new Map<string, ZipEntry>();
  if (fileKind === "zip") {
    const entries = listZip(file);
    for (const e of entries) {
      const base = (e.name.split("/").pop() || e.name).toLowerCase();
      if (attachmentKind(base) === "photo") photos.set(base, e);
    }
    if (photos.size > MAX_PHOTOS) throw new ZipSafetyError(`This export has more than ${MAX_PHOTOS} photos. Export one week at a time.`);
    const chatEntry = findChatEntry(entries);
    if (!chatEntry) throw new ChatReaderError("There is no chat text inside this zip. Use Export chat in WhatsApp again.");
    text = readZipEntry(file, chatEntry, MAX_CHAT_TEXT_BYTES).toString("utf8");
  } else {
    if (fs.statSync(file).size > MAX_CHAT_TEXT_BYTES) throw new ChatReaderError("This chat file is bigger than 50 MB.");
    text = fs.readFileSync(file, "utf8");
  }
  return { chat: parseChat(text), photos, zipPath: fileKind === "zip" ? file : null };
}

export interface ImportPreview {
  importId: string;
  groupName: string;
  layout: string;
  dateOrderAssumed: boolean;
  firstMessageAt: string | null;
  lastMessageAt: string | null;
  messagesRead: number;
  linesNotUnderstood: number;
  photosInFile: number;
  weeks: Array<{ weekStart: string; label: string; messages: number }>;
  weekStart: string;
  weekLabel: string;
  messagesInWeek: number;
  likelySafety: number;
  photosInWeek: number;
  photosToSend: number;
  photosMode: PhotoMode;
  textChunks: number;
  textChars: number;
  /** A few lines exactly as they will be sent (names and numbers replaced). Shown on this PC only. */
  sample: string[];
}

/** The preview shown before Go. Saves the counts (never text) on the import. */
export async function previewImport(workspaceId: string, importId: string, week?: string): Promise<ImportPreview> {
  const row = await getImport(workspaceId, importId);
  if (row.status !== "READY") throw new ChatReaderError(row.status === "UPLOADING" ? "The file is still uploading." : "This import has already been read.", 409);
  let loaded: LoadedExport;
  try {
    loaded = loadExport(workspaceId, importId, row.fileKind);
  } catch (err) {
    await failImport(workspaceId, importId, err);
    throw err;
  }
  const { chat, photos } = loaded;
  const settings = await getChatSettings(workspaceId);
  const counts = new Map<string, number>();
  for (const m of chat.messages) counts.set(weekStartFor(m.at), (counts.get(weekStartFor(m.at)) ?? 0) + 1);
  const weeks = [...counts.entries()].sort((a, b) => b[0].localeCompare(a[0])).map(([w, n]) => ({ weekStart: w, label: weekLabel(w), messages: n }));
  const chosen = week && isWeekStart(week) ? week : counts.has(row.weekStart) ? row.weekStart : weeks[0]?.weekStart ?? row.weekStart;
  const inWeek = weekMessages(chat.messages, chosen);
  const prepared = prepareWeek(inWeek);
  const photoLines = prepared.lines.filter((l) => l.message.attachment?.kind === "photo");
  const toSend = photosToRead(prepared, settings.photosMode).filter((l) => photos.has(l.message.attachment!.fileName.toLowerCase()));
  await prisma.chatImport.update({
    where: { id: row.id },
    data: {
      weekStart: chosen,
      layout: chat.layout,
      dateOrderAssumed: chat.dateOrderAssumed,
      messagesRead: chat.messages.length,
      linesNotUnderstood: chat.linesNotUnderstood,
      messagesInWeek: inWeek.length,
      photosTotal: photos.size,
      photosInWeek: photoLines.length,
      photosToRead: toSend.length,
      chunksTotal: prepared.chunks.length,
    },
  });
  const first = chat.messages[0]?.at ?? null;
  const last = chat.messages[chat.messages.length - 1]?.at ?? null;
  return {
    importId: row.id,
    groupName: row.groupName,
    layout: LAYOUT_LABELS[chat.layout as LayoutId],
    dateOrderAssumed: chat.dateOrderAssumed,
    firstMessageAt: first ? first.toISOString() : null,
    lastMessageAt: last ? last.toISOString() : null,
    messagesRead: chat.messages.length,
    linesNotUnderstood: chat.linesNotUnderstood,
    photosInFile: photos.size,
    weeks,
    weekStart: chosen,
    weekLabel: weekLabel(chosen),
    messagesInWeek: inWeek.length,
    likelySafety: prepared.likelySafety,
    photosInWeek: photoLines.length,
    photosToSend: toSend.length,
    photosMode: settings.photosMode,
    textChunks: prepared.chunks.length,
    textChars: prepared.textChars,
    sample: prepared.lines.slice(0, 6).map((l) => l.line.slice(0, 240)),
  };
}

/** Marks an import failed with a plain reason (never chat text) and deletes its working folder. */
export async function failImport(workspaceId: string, importId: string, err: unknown, fallback = "NEXUS could not read this file."): Promise<void> {
  // Only our own plain-English errors are shown; anything else gets a fixed line (it could quote file content).
  const known = err instanceof Error && typeof (err as { statusCode?: unknown }).statusCode === "number";
  const message = known ? (err as Error).message : fallback;
  removeImportDir(workspaceId, importId);
  await prisma.chatImport.updateMany({ where: { id: importId, workspaceId }, data: { status: "FAILED", error: message.slice(0, 300), finishedAt: new Date() } });
}

/** Cancels an import before or after reading: the file is deleted. */
export async function discardImport(workspaceId: string, importId: string): Promise<void> {
  const row = await getImport(workspaceId, importId);
  if (row.status === "PROCESSING") throw new ChatReaderError("Press Stop first.", 409);
  removeImportDir(workspaceId, importId);
  await prisma.chatImport.update({ where: { id: row.id }, data: { status: row.status === "READY" || row.status === "UPLOADING" ? "DISCARDED" : row.status } });
}
