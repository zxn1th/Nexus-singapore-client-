import fs from "node:fs";
import path from "node:path";
import { cert, getApps, initializeApp } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
export function adminAuth() {
  const adminProjectId = process.env.FIREBASE_PROJECT_ID?.trim();
  const clientProjectId = process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID?.trim();
  if (process.env.NEXUS_CASE_DEMO === "1") throw new Error("Online identity is disabled in demo mode.");
  if (adminProjectId && clientProjectId && adminProjectId !== clientProjectId) {
    throw new Error("Firebase server and client projects must match.");
  }
  const emulator = process.env.FIREBASE_AUTH_EMULATOR_HOST;
  const projectId = adminProjectId || clientProjectId || (emulator ? "demo-nexus-auth" : "");
  if (!projectId || (!emulator && projectId.startsWith("demo-"))) {
    throw new Error("Configure a Firebase project for online authentication.");
  }
  if (emulator && (projectId !== "demo-nexus-auth" || !/^(127\.0\.0\.1|localhost):\d+$/.test(emulator))) {
    throw new Error("Use the isolated demo-nexus-auth emulator on loopback.");
  }
  if (process.env.NODE_ENV === "production" && process.env.FIREBASE_AUTH_EMULATOR_HOST) throw new Error("Auth emulator is forbidden in production.");
  let app = getApps().find(a => a.name === "nexus-auth");
  if (!app) {
    const email = process.env.FIREBASE_CLIENT_EMAIL?.trim(), key = process.env.FIREBASE_PRIVATE_KEY?.trim();
    const saPath = process.env.FIREBASE_SERVICE_ACCOUNT_PATH || path.resolve(process.cwd(), "service-account.json");
    let credential;
    if (process.env.FIREBASE_AUTH_EMULATOR_HOST) {
      credential = undefined;
    } else if (email && key) {
      try {
        if (key.includes("BEGIN PRIVATE KEY") || key.includes("BEGIN RSA PRIVATE KEY")) {
          credential = cert({ projectId, clientEmail: email, privateKey: key.replace(/\\n/g, "\n") });
        } else {
          console.warn("[NEXUS AUTH] FIREBASE_PRIVATE_KEY is not a PEM certificate. Initializing Firebase Admin with projectId public certificate verification.");
        }
      } catch (certErr) {
        console.warn("[NEXUS AUTH] Failed to parse Firebase credential, falling back to public cert verification:", certErr);
        credential = undefined;
      }
    } else if (fs.existsSync(saPath)) {
      try {
        const fileContent = JSON.parse(fs.readFileSync(saPath, "utf-8"));
        credential = cert(fileContent);
      } catch {
        // Service account file exists but is invalid — initialize without credential.
        // verifyIdToken still works using Google's public certificates.
        credential = undefined;
      }
    }
    // When no credential is available (no service account, no env vars, no emulator),
    // initialize with just projectId. verifyIdToken() still works because it fetches
    // Google's public RSA certificates to verify JWT signatures. createSessionCookie()
    // will fail but the server.ts fallback to signServerSession() handles that.
    app = initializeApp({ projectId, ...(credential ? { credential } : {}) }, "nexus-auth");
  }
  return getAuth(app);
}
