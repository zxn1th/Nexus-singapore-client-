import fs from "fs";
import path from "path";
import zlib from "zlib";
import { DEFAULT_SECURITY_LIMITS, WorkspaceFileInfo } from "./types";

export class ExecutionLabWorkspaceManager {
  private baseDir: string;

  constructor() {
    this.baseDir = path.resolve(process.cwd(), "data", "execution-lab");
    if (!fs.existsSync(this.baseDir)) {
      fs.mkdirSync(this.baseDir, { recursive: true });
    }
  }

  /**
   * Sanitizes identifiers to prevent path manipulation
   */
  private sanitizeId(id: string): string {
    return id.replace(/[^a-zA-Z0-9_-]/g, "_");
  }

  /**
   * Returns the absolute path to the sandbox workspace root
   */
  getWorkspaceRoot(workspaceId: string, runId: string): string {
    const safeWs = this.sanitizeId(workspaceId);
    const safeRun = this.sanitizeId(runId);
    return path.join(this.baseDir, safeWs, safeRun);
  }

  /**
   * Ensures the isolated workspace exists on disk
   */
  ensureWorkspace(workspaceId: string, runId: string): string {
    const root = this.getWorkspaceRoot(workspaceId, runId);
    if (!fs.existsSync(root)) {
      fs.mkdirSync(root, { recursive: true });
    }
    return root;
  }

  /**
   * Resolves a relative path within the sandbox, verifying strictly that
   * it does not escape via '..' or symlinks.
   */
  resolveSafePath(workspaceId: string, runId: string, relativePath: string): string {
    const root = this.ensureWorkspace(workspaceId, runId);
    
    // Normalize and remove leading slashes
    const cleanRel = path.normalize(relativePath).replace(/^(\/|\\)+/, "");
    const resolved = path.resolve(root, cleanRel);

    // Verify it starts with the root directory path
    if (!resolved.startsWith(root)) {
      throw new Error(`Security Violation: Path traversal outside sandbox boundary is prohibited (${relativePath})`);
    }

    // If file/directory exists, check realpath to protect against symlink escapes
    if (fs.existsSync(resolved)) {
      const real = fs.realpathSync(resolved);
      const realRoot = fs.realpathSync(root);
      if (!real.startsWith(realRoot)) {
        throw new Error(`Security Violation: Symlink points outside sandbox boundary (${relativePath})`);
      }
    }

    return resolved;
  }

  /**
   * Writes a file inside the isolated sandbox
   */
  async createOrUpdateFile(
    workspaceId: string,
    runId: string,
    relativePath: string,
    content: string | Buffer
  ): Promise<WorkspaceFileInfo> {
    const buffer = Buffer.isBuffer(content) ? content : Buffer.from(content, "utf8");

    if (buffer.length > DEFAULT_SECURITY_LIMITS.maxFileSizeWriteBytes) {
      throw new Error(
        `File size exceeds sandbox limit of ${DEFAULT_SECURITY_LIMITS.maxFileSizeWriteBytes / (1024 * 1024)}MB`
      );
    }

    const targetPath = this.resolveSafePath(workspaceId, runId, relativePath);
    const parentDir = path.dirname(targetPath);
    if (!fs.existsSync(parentDir)) {
      fs.mkdirSync(parentDir, { recursive: true });
    }

    await fs.promises.writeFile(targetPath, buffer);
    const stat = await fs.promises.stat(targetPath);
    const root = this.getWorkspaceRoot(workspaceId, runId);

    return {
      path: path.relative(root, targetPath).replace(/\\/g, "/"),
      name: path.basename(targetPath),
      sizeBytes: stat.size,
      size: stat.size,
      isDirectory: false,
      extension: path.extname(targetPath).replace(/^\./, "").toLowerCase(),
      updatedAt: stat.mtime.toISOString(),
    };
  }

  async writeFile(
    workspaceId: string,
    runId: string,
    relativePath: string,
    content: string | Buffer
  ): Promise<WorkspaceFileInfo> {
    return this.createOrUpdateFile(workspaceId, runId, relativePath, content);
  }

  /**
   * Reads a file with bounded size limits
   */
  async readFile(
    workspaceId: string,
    runId: string,
    relativePath: string,
    maxBytes: number = 200 * 1024
  ): Promise<{ content: string; isTruncated: boolean; sizeBytes: number }> {
    const targetPath = this.resolveSafePath(workspaceId, runId, relativePath);

    if (!fs.existsSync(targetPath) || fs.statSync(targetPath).isDirectory()) {
      throw new Error(`File not found: ${relativePath}`);
    }

    const stat = await fs.promises.stat(targetPath);
    const sizeBytes = stat.size;

    if (sizeBytes > maxBytes) {
      const fd = await fs.promises.open(targetPath, "r");
      const buffer = Buffer.alloc(maxBytes);
      await fd.read(buffer, 0, maxBytes, 0);
      await fd.close();
      return {
        content: buffer.toString("utf8") + "\n\n[TRUNCATED: File exceeds preview limit]",
        isTruncated: true,
        sizeBytes,
      };
    }

    const content = await fs.promises.readFile(targetPath, "utf8");
    return {
      content,
      isTruncated: false,
      sizeBytes,
    };
  }

  /**
   * Deletes a file inside the sandbox
   */
  async deleteFile(workspaceId: string, runId: string, relativePath: string): Promise<boolean> {
    const targetPath = this.resolveSafePath(workspaceId, runId, relativePath);
    if (!fs.existsSync(targetPath)) return false;

    const stat = await fs.promises.stat(targetPath);
    if (stat.isDirectory()) {
      await fs.promises.rm(targetPath, { recursive: true, force: true });
    } else {
      await fs.promises.unlink(targetPath);
    }
    return true;
  }

  /**
   * Lists all files in the sandbox workspace recursively
   */
  async listFiles(workspaceId: string, runId: string, subDir?: string): Promise<WorkspaceFileInfo[]> {
    const root = this.ensureWorkspace(workspaceId, runId);
    const targetDir = subDir ? this.resolveSafePath(workspaceId, runId, subDir) : root;

    if (!fs.existsSync(targetDir)) return [];

    const results: WorkspaceFileInfo[] = [];

    const traverse = async (currentDir: string) => {
      const entries = await fs.promises.readdir(currentDir, { withFileTypes: true });
      for (const entry of entries) {
        // Skip .git and node_modules inside directory traversal
        if (entry.name === ".git" || entry.name === "node_modules") continue;

        const fullPath = path.join(currentDir, entry.name);
        const relPath = path.relative(root, fullPath).replace(/\\/g, "/");
        const stat = await fs.promises.stat(fullPath);

        results.push({
          path: relPath,
          name: entry.name,
          sizeBytes: stat.size,
          size: stat.size,
          isDirectory: entry.isDirectory(),
          extension: entry.isDirectory() ? "" : path.extname(entry.name).replace(/^\./, "").toLowerCase(),
          updatedAt: stat.mtime.toISOString(),
        });

        if (entry.isDirectory()) {
          await traverse(fullPath);
        }
      }
    };

    await traverse(targetDir);
    return results;
  }

  /**
   * Exports the sandbox workspace as a standard, compliant ZIP buffer
   * Implemented with native Node.js zlib for zero dependency breakage.
   */
  async exportZip(workspaceId: string, runId: string): Promise<Buffer> {
    const root = this.ensureWorkspace(workspaceId, runId);
    const files = await this.listFiles(workspaceId, runId);
    const nonDirFiles = files.filter(f => !f.isDirectory);

    // Standard PKZip file format generator
    const localHeaders: Buffer[] = [];
    const centralDirectoryHeaders: Buffer[] = [];
    let offset = 0;

    for (const f of nonDirFiles) {
      const absPath = path.join(root, f.path);
      const fileData = await fs.promises.readFile(absPath);
      const nameBuffer = Buffer.from(f.path, "utf8");

      // Calculate CRC32
      const crc = crc32(fileData);

      // Deflate
      const compressedData = zlib.deflateRawSync(fileData);

      // Local file header (30 bytes + name length)
      const localHeader = Buffer.alloc(30 + nameBuffer.length);
      localHeader.writeUInt32LE(0x04034b50, 0); // signature
      localHeader.writeUInt16LE(20, 4); // version needed
      localHeader.writeUInt16LE(0, 6); // flags
      localHeader.writeUInt16LE(8, 8); // compression: 8 = deflate
      localHeader.writeUInt16LE(0, 10); // mod time
      localHeader.writeUInt16LE(0, 12); // mod date
      localHeader.writeUInt32LE(crc, 14); // crc32
      localHeader.writeUInt32LE(compressedData.length, 18); // compressed size
      localHeader.writeUInt32LE(fileData.length, 22); // uncompressed size
      localHeader.writeUInt16LE(nameBuffer.length, 26); // file name length
      localHeader.writeUInt16LE(0, 28); // extra field length
      nameBuffer.copy(localHeader, 30);

      // Central directory header (46 bytes + name length)
      const cdHeader = Buffer.alloc(46 + nameBuffer.length);
      cdHeader.writeUInt32LE(0x02014b50, 0); // signature
      cdHeader.writeUInt16LE(20, 4); // version made by
      cdHeader.writeUInt16LE(20, 6); // version needed
      cdHeader.writeUInt16LE(0, 8); // flags
      cdHeader.writeUInt16LE(8, 10); // compression
      cdHeader.writeUInt16LE(0, 12); // mod time
      cdHeader.writeUInt16LE(0, 14); // mod date
      cdHeader.writeUInt32LE(crc, 16); // crc32
      cdHeader.writeUInt32LE(compressedData.length, 20); // compressed size
      cdHeader.writeUInt32LE(fileData.length, 24); // uncompressed size
      cdHeader.writeUInt16LE(nameBuffer.length, 28); // name length
      cdHeader.writeUInt16LE(0, 30); // extra field length
      cdHeader.writeUInt16LE(0, 32); // comment length
      cdHeader.writeUInt16LE(0, 34); // disk number start
      cdHeader.writeUInt16LE(0, 36); // internal file attributes
      cdHeader.writeUInt32LE(0, 38); // external file attributes
      cdHeader.writeUInt32LE(offset, 42); // relative offset of local header
      nameBuffer.copy(cdHeader, 46);

      localHeaders.push(localHeader, compressedData);
      centralDirectoryHeaders.push(cdHeader);

      offset += localHeader.length + compressedData.length;
    }

    const cdBuffer = Buffer.concat(centralDirectoryHeaders);
    const cdOffset = offset;
    const cdSize = cdBuffer.length;

    // End of central directory record (22 bytes)
    const eocd = Buffer.alloc(22);
    eocd.writeUInt32LE(0x06054b50, 0); // signature
    eocd.writeUInt16LE(0, 4); // disk number
    eocd.writeUInt16LE(0, 6); // disk where cd starts
    eocd.writeUInt16LE(nonDirFiles.length, 8); // number of cd records on this disk
    eocd.writeUInt16LE(nonDirFiles.length, 10); // total number of cd records
    eocd.writeUInt32LE(cdSize, 12); // size of central directory
    eocd.writeUInt32LE(cdOffset, 16); // offset of cd
    eocd.writeUInt16LE(0, 20); // comment length

    return Buffer.concat([...localHeaders, cdBuffer, eocd]);
  }

  /**
   * Clean up workspace
   */
  async cleanWorkspace(workspaceId: string, runId: string): Promise<void> {
    const root = this.getWorkspaceRoot(workspaceId, runId);
    if (fs.existsSync(root)) {
      await fs.promises.rm(root, { recursive: true, force: true });
    }
  }
}

// CRC32 table & helper for zip construction
const crcTable = new Uint32Array(256);
for (let n = 0; n < 256; n++) {
  let c = n;
  for (let k = 0; k < 8; k++) {
    c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  }
  crcTable[n] = c;
}

function crc32(buf: Buffer): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c = crcTable[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

export const executionLabWorkspaceManager = new ExecutionLabWorkspaceManager();
export const workspaceManager = executionLabWorkspaceManager;
