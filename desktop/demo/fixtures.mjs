// Shared by the loopback test server and the separate synthetic Mac demonstration.
import fs from "node:fs";
import path from "node:path";
import { randomBytes } from "node:crypto";

const marker = "Nexus synthetic demo v1\n";
const secret = () => randomBytes(36).toString("hex");

export function syntheticEnvironment(dir, reset = false) {
  const sentinel = path.join(dir, ".synthetic-only");
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { mode: 0o700 });
  if (!fs.lstatSync(dir).isDirectory()) throw Error("Invalid demo directory");
  if (!fs.readdirSync(dir).length)
    fs.writeFileSync(sentinel, marker, { flag: "wx", mode: 0o600 });
  if (
    !fs.lstatSync(sentinel).isFile() ||
    fs.readFileSync(sentinel, "utf8") !== marker
  )
    throw Error("Unknown demo directory");
  const names = [
    "synthetic.db",
    "synthetic.db-wal",
    "synthetic.db-shm",
    "synthetic.db-journal",
    "local.json",
    "case-files",
    "workspace-data",
  ];
  for (const name of names) {
    const file = path.join(dir, name);
    if (fs.existsSync(file) && fs.lstatSync(file).isSymbolicLink())
      throw Error("Unexpected link in demo directory");
    if (reset) fs.rmSync(file, { recursive: true, force: true });
  }
  const file = path.join(dir, "local.json");
  if (!fs.existsSync(file))
    fs.writeFileSync(
      file,
      JSON.stringify({
        session: secret(),
        encryption: secret(),
        password: secret(),
      }),
      { mode: 0o600, flag: "wx" },
    );
  const keys = JSON.parse(fs.readFileSync(file, "utf8"));
  const url = "file:" + path.join(dir, "synthetic.db");
  return {
    DATABASE_URL: url,
    NEXUS_DATA_DIR: path.join(dir, "workspace-data"),
    SESSION_SECRET: keys.session,
    NEXUS_CREDENTIAL_ENCRYPTION_KEY: keys.encryption,
    NEXUS_IMMIGRATION: "on",
    NEXUS_CASE_DEMO: "1",
    NEXUS_CASE_DEMO_PASSWORD: keys.password,
    NEXUS_CASE_REMOTE: "off",
    NEXUS_CASE_DELIVERY: "inbox",
    NEXUS_CASE_ROOT: path.join(dir, "case-files"),
    NEXUS_CASE_STORAGE: "local",
    NEXUS_CASE_SCANNER: "fixture",
    NEXT_TELEMETRY_DISABLED: "1",
    FIREBASE_PROJECT_ID: "demo-nexus-auth",
    NEXT_PUBLIC_FIREBASE_PROJECT_ID: "demo-nexus-auth",
    NEXT_PUBLIC_FIREBASE_API_KEY: "demo-only",
    NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN: "demo-nexus-auth.firebaseapp.com",
  };
}

export async function seedSynthetic(db, passwordHash) {
  if (!passwordHash) throw Error("Missing synthetic login.");
  await db.$transaction(async (tx) => {
    for (const [name, displayName] of [
      ["consultant", "Priya Lim"],
      ["member", "Jamie Lee"],
      ["other", "Alex Teo"],
    ]) {
      const id = "demo-" + name;
      await tx.user.upsert({
        where: { id },
        update: {},
        create: {
          id,
          firebaseUid: "local-" + id,
          email: name + "@example.test",
          displayName,
          username: id,
          passwordHash,
          accessStatus: "ACTIVE",
          subscriptionStatus: "ACTIVE",
          subscriptionStartedAt: new Date(),
          subscriptionExpiresAt: new Date(Date.now() + 365 * 86400000),
          settings: {
            create: {
              region: "SG",
              timezone: "Asia/Singapore",
              currency: "SGD",
            },
          },
        },
      });
    }
    for (const [id, name, ownerId] of [
      ["demo-consultancy", "Meridian Advisory", "demo-consultant"],
      ["demo-second", "Second workspace", "demo-other"],
    ]) {
      const members = [{ userId: ownerId, role: "OWNER" }];
      if (id === "demo-consultancy")
        members.push({ userId: "demo-member", role: "MEMBER" });
      await tx.workspace.upsert({
        where: { id },
        update: {},
        create: {
          id,
          name,
          ownerId,
          slug: id,
          type: "BUSINESS",
          members: { create: members },
          settings: { create: {} },
          immigration: {
            create: {
              enabled: true,
              updatedBy: ownerId,
              changes: { create: { actorId: ownerId, enabled: true } },
            },
          },
        },
      });
    }
  });
}
