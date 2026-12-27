"use client";
import { getApps, initializeApp } from "firebase/app";
import { connectAuthEmulator, getAuth, type Auth } from "firebase/auth";
let auth: Auth | undefined;
export function clientAuth() {
  if (auth) return auth;
  const emulator = process.env.NEXT_PUBLIC_FIREBASE_AUTH_EMULATOR_URL;
  if (emulator && (process.env.NODE_ENV === "production" || !/^http:\/\/(127\.0\.0\.1|localhost):\d+\/?$/.test(emulator))) {
    throw new Error("Use a loopback authentication emulator in development only.");
  }
  const projectId = process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID || (emulator ? "demo-nexus-auth" : "");
  const apiKey = process.env.NEXT_PUBLIC_FIREBASE_API_KEY || (emulator ? "demo-key" : "");
  if (!projectId || !apiKey || (emulator ? projectId !== "demo-nexus-auth" : projectId.startsWith("demo-"))) {
    throw new Error("Configure Firebase before using online sign-in.");
  }
  const config = {
    apiKey,
    projectId,
    authDomain: process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN || projectId + ".firebaseapp.com",
    storageBucket: process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET,
    messagingSenderId: process.env.NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID,
    appId: process.env.NEXT_PUBLIC_FIREBASE_APP_ID || (emulator ? "demo-app" : undefined),
  };
  const app = getApps().find(a => a.name === "nexus-client") ?? initializeApp(config, "nexus-client");
  auth = getAuth(app);
  if (emulator) connectAuthEmulator(auth, emulator, { disableWarnings: true });
  return auth;
}
import { getAppOrigin, absoluteUrl } from "@/lib/config/site";
export { getAppOrigin, absoluteUrl };
export const APP_URL = process.env.NEXT_PUBLIC_APP_URL || (process.env.NODE_ENV === "production" ? "https://nexusaios.space" : "http://localhost:3000");
export function getAppUrl(): string {
  return getAppOrigin();
}
export function authMessage(error: unknown) {
  const code = (error as { code?: string }).code;
  const messages: Record<string, string> = {
    "auth/invalid-credential": "Incorrect email or password.", "auth/wrong-password": "Incorrect email or password.", "auth/user-not-found": "Incorrect email or password.",
    "auth/email-already-in-use": "This email is already in use.", "auth/invalid-email": "Enter a valid email address.", "auth/weak-password": "Choose a password that meets the requirements.",
    "auth/too-many-requests": "Too many attempts. Please try again later.", "auth/network-request-failed": "Network connection unavailable. Try again.", "auth/user-disabled": "This account is unavailable.",
    "auth/popup-closed-by-user": "Sign in was cancelled.", "auth/cancelled-popup-request": "Sign in request was cancelled.", "auth/popup-blocked": "Pop-up was blocked by browser. Please allow pop-ups.", "auth/account-exists-with-different-credential": "An account already exists with the same email.",
    "auth/unauthorized-domain": "This development domain is not authorized for Firebase Authentication.", "auth/operation-not-allowed": "Google sign-in is not enabled for this Firebase project.",
    "auth/invalid-action-code": "This verification link is invalid or has already been used.", "auth/expired-action-code": "This verification link has expired.",
  };
  return code ? messages[code] || "Authentication service is temporarily unavailable." : error instanceof Error ? error.message : "Authentication service is temporarily unavailable.";
}

