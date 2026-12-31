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
    if (!emulator && email && key) {
      credential = cert({ projectId, clientEmail: email, privateKey: key.replace(/\\n/g, "\n") });
    } else if (!emulator && (process.env.FIREBASE_SERVICE_ACCOUNT_PATH || fs.existsSync(saPath))) {
      const account = JSON.parse(fs.readFileSync(saPath, "utf-8"));
      if ((account.project_id ?? account.projectId) !== projectId) {
        throw new Error("Firebase service account and server projects must match.");
      }
      credential = cert(account);
    }
    // Otherwise use the Admin SDK's application default credentials. Invalid
    // explicit credentials must never silently select another identity.
    app = initializeApp({ projectId, ...(credential ? { credential } : {}) }, "nexus-auth");
  }
  return getAuth(app);
}
