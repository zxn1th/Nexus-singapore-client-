import { randomUUID } from "node:crypto";
import { z } from "zod";
import { createLocalStore, DifferentContent, MissingObject, opaque, type CaseStore } from "./local";
import { digestOf, MAX_EVIDENCE_BYTES } from "./scan";

/**
 * Dedicated sandbox only. An admin provisions a separate drive.file grant
 * and explicitly selects a private My Drive folder. Never use the workspace
 * Drive reader or expose these operations to agent tools. Back up the ID
 * journal with the case DB. It holds provider IDs and checksums, never tokens.
 */
export type DriveOptions = {
  journalDirectory: string;
  workspaceId: string;
  caseId: string;
  expectedWorkspace?: string;
  folderId?: string;
  owner?: string;
  token?: string;
  consent?: string;
};

const API = "https://www.googleapis.com/drive/v3/files";
const UPLOAD = "https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart";
const FOLDER = "application/vnd.google-apps.folder";
const FIELDS = "id,name,mimeType,parents,ownedByMe,driveId,shared,trashed,permissions(type,role,emailAddress),capabilities(canAddChildren,canDownload,canDelete),size,sha256Checksum";
const id = z.string().regex(/^[A-Za-z0-9_-]{3,200}$/);
const digest = z.string().regex(/^[a-f0-9]{64}$/);
const reservationSchema = z.object({ id, parent: id, hash: digest.nullable() });
type Reservation = z.infer<typeof reservationSchema>;
const metadataSchema = z.object({
  id, name: z.string(), mimeType: z.string(),
  ownedByMe: z.literal(true), shared: z.literal(false), trashed: z.literal(false),
  driveId: z.never().optional(), parents: z.array(id).optional(),
  permissions: z.array(z.object({
    type: z.literal("user"), role: z.literal("owner"), emailAddress: z.string(),
  })).length(1),
  capabilities: z.object({
    canAddChildren: z.boolean().optional(), canDownload: z.boolean().optional(), canDelete: z.boolean().optional(),
  }),
  size: z.string().optional(), sha256Checksum: digest.optional(),
});
const permissionError = () => new Error("Drive access changed. Check the dedicated owner, grant and private folder permissions.");
const integrityError = () => new Error("Drive could not confirm the private file and its contents. Reconcile before retrying.");
const temporaryError = () => new Error("Drive did not confirm the request. Retry with the same upload reference.");

async function readLimited(response: Response, limit: number) {
  if (!response.body || Number(response.headers.get("content-length")) > limit) throw integrityError();
  const reader = response.body.getReader();
  const parts: Uint8Array[] = [];
  let length = 0;
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      length += value.byteLength;
      if (length > limit) throw integrityError();
      parts.push(value);
    }
    return Buffer.concat(parts);
  } catch {
    throw integrityError();
  } finally { await reader.cancel().catch(() => undefined); }
}

async function json(response: Response): Promise<unknown> {
  try { return JSON.parse((await readLimited(response, 64_000)).toString("utf8")); }
  catch { throw integrityError(); }
}

export function createDriveStore(options: DriveOptions, request: typeof fetch = fetch): CaseStore {
  const root = id.safeParse(options.folderId);
  const owner = options.owner?.trim().toLowerCase();
  if (!root.success || !owner || !options.token?.trim() || options.consent !== "drive.file" ||
      options.expectedWorkspace !== options.workspaceId) throw permissionError();
  const rootId = root.data;
  const workspace = opaque("workspace", options.workspaceId);
  const caseFolder = opaque("case", options.workspaceId, options.caseId);
  const original = (key: string) => opaque("version", options.workspaceId, options.caseId, key);
  const journal = createLocalStore(options.journalDirectory);

  async function call(url: string, init: RequestInit = {}): Promise<Response> {
    let result: Response;
    try {
      result = await request(url, {
        ...init, cache: "no-store", redirect: "error", signal: AbortSignal.timeout(20_000),
        headers: { Authorization: `Bearer ${options.token}`, ...init.headers },
      });
    } catch { throw temporaryError(); }
    if (result.status === 401 || result.status === 403) throw permissionError();
    if (!result.ok && result.status !== 404 && result.status !== 409) throw temporaryError();
    return result;
  }

  async function existing(name: string): Promise<Reservation> {
    const bytes = await journal.get(name);
    try { return reservationSchema.parse(JSON.parse(bytes.toString("utf8"))); }
    catch { throw integrityError(); }
  }

  async function reserve(name: string, parent: string, hash: string | null, create: boolean) {
    let row: Reservation;
    try {
      row = await existing(name);
    } catch (e) {
      if (!(e instanceof MissingObject) || !create) throw e;
      const result = await call(API + "/generateIds?count=1&space=drive&type=files");
      const parsed = z.object({ ids: z.array(id).length(1) }).safeParse(await json(result));
      if (!result.ok || !parsed.success) throw integrityError();
      row = { id: parsed.data.ids[0], parent, hash };
      try {
        await journal.put(name, Buffer.from(JSON.stringify(row)));
      } catch (error) {
        if (!(error instanceof DifferentContent)) throw error;
        row = await existing(name); // A concurrent caller won. Both must use its provider ID.
      }
    }
    if (row.parent !== parent || (create && row.hash !== hash)) throw integrityError();
    return row;
  }

  async function inspect(fileId: string) {
    const result = await call(`${API}/${fileId}?fields=${encodeURIComponent(FIELDS)}`);
    if (result.status === 404) return null;
    const parsed = metadataSchema.safeParse(await json(result));
    if (!result.ok || !parsed.success || parsed.data.permissions[0].emailAddress.toLowerCase() !== owner ||
        parsed.data.id !== fileId) throw permissionError();
    return parsed.data;
  }

  async function createReserved(row: Reservation, name: string, bytes?: Buffer) {
    const parent = await inspect(row.parent);
    if (parent?.mimeType !== FOLDER || !parent.capabilities.canAddChildren) throw permissionError();
    const metadata = JSON.stringify({ id: row.id, name, parents: [row.parent], mimeType: bytes ? "application/octet-stream" : FOLDER });
    const boundary = randomUUID();
    const body = bytes ? new Uint8Array(Buffer.concat([
      Buffer.from(`--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${metadata}\r\n--${boundary}\r\nContent-Type: application/octet-stream\r\n\r\n`),
      bytes, Buffer.from(`\r\n--${boundary}--\r\n`),
    ])) : metadata;
    let response: Response;
    try {
      response = await call(bytes ? UPLOAD : API, {
        method: "POST", body,
        headers: { "Content-Type": bytes ? "multipart/related; boundary=" + boundary : "application/json" },
      });
    } catch (e) {
      // A dropped response may still represent a committed provider write.
      const found = await inspect(row.id);
      if (!found) throw e;
      return found;
    }
    if (response.status !== 409) {
      const created = z.object({ id }).safeParse(await json(response));
      if (!response.ok || !created.success || created.data.id !== row.id) throw integrityError();
    }
    return inspect(row.id);
  }

  async function resolveObject(name: string, parent: string, create: boolean, bytes?: Buffer) {
    const row = await reserve(name, parent, bytes ? digestOf(bytes) : null, create);
    let meta = await inspect(row.id);
    if (!meta && create) meta = await createReserved(row, name, bytes);
    if (!meta || meta.parents?.length !== 1 || meta.parents[0] !== row.parent || meta.name !== name) throw integrityError();
    if (row.hash === null) {
      if (meta.mimeType !== FOLDER || !meta.capabilities.canAddChildren) throw permissionError();
    } else if (meta.mimeType !== "application/octet-stream" || !meta.capabilities.canDownload ||
               meta.sha256Checksum !== row.hash || !meta.size || !/^[1-9]\d*$/.test(meta.size) ||
               Number(meta.size) > MAX_EVIDENCE_BYTES || (bytes && Number(meta.size) !== bytes.length)) {
      throw integrityError();
    }
    return meta;
  }

  async function locate(key: string, bytes?: Buffer) {
    const name = original(key);
    const rootFolder = await inspect(rootId);
    if (rootFolder?.mimeType !== FOLDER || !rootFolder.capabilities.canAddChildren) throw permissionError();
    const w = await resolveObject(workspace, rootId, !!bytes);
    const c = await resolveObject(caseFolder, w.id, !!bytes);
    const meta = await resolveObject(name, c.id, !!bytes, bytes);
    if (!meta.sha256Checksum || meta.mimeType === FOLDER) throw integrityError();
    return meta;
  }

  return {
    async put(key, bytes) {
      if (!bytes.length || bytes.length > MAX_EVIDENCE_BYTES) throw new Error("Invalid Drive upload size.");
      await locate(key, bytes);
    },
    async get(key) {
      const meta = await locate(key);
      const response = await call(`${API}/${meta.id}?alt=media`);
      if (!response.ok) throw integrityError();
      const bytes = await readLimited(response, MAX_EVIDENCE_BYTES);
      if (String(bytes.length) !== meta.size || digestOf(bytes) !== meta.sha256Checksum) throw integrityError();
      return bytes;
    },
    async providerId(key) { return (await locate(key)).id; },
    async remove(key) {
      const meta = await locate(key);
      if (!meta.capabilities.canDelete) throw permissionError();
      const response = await call(`${API}/${meta.id}`, { method: "DELETE" });
      if (response.status !== 204) throw temporaryError();
      // Keep the original reservation so a retry can never use a new ID.
    },
  };
}
