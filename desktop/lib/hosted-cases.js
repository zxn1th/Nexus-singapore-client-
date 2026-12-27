"use strict";

// This URL is for the OS browser only. Never pass local credentials, session
// cookies, applicant references or a renderer-supplied return path to it.
function hostedCasesUrl(env) {
  if (env.NEXUS_IMMIGRATION !== "on" || env.NEXUS_CASE_REMOTE !== "on") return null;
  try {
    const url = new URL(env.NEXUS_CASE_ORIGIN);
    if (url.protocol !== "https:" || url.origin !== env.NEXUS_CASE_ORIGIN) return null;
    if (!/^(?:[a-z0-9-]+\.)+[a-z]{2,}$/i.test(url.hostname) || /\.(?:localhost|local)$/i.test(url.hostname)) return null;
    return url.origin + "/app";
  } catch {
    return null;
  }
}

// Even a misconfigured remote deployment must never start a second, writable,
// local pilot or pass its cloud credentials to the loopback Next.js server.
function desktopServerEnv(env) {
  const copy = { ...env };
  const local = env.NEXUS_IMMIGRATION === "on" && (!env.NEXUS_CASE_REMOTE || env.NEXUS_CASE_REMOTE === "off");
  for (const key of Object.keys(copy)) {
    if (!key.startsWith("NEXUS_CASE_")) continue;
    if (local && ["NEXUS_CASE_SCANNER", "NEXUS_CASE_STORAGE", "NEXUS_CASE_DELIVERY"].includes(key)) continue;
    if (local && env.NEXUS_CASE_STORAGE === "drive" && key.startsWith("NEXUS_CASE_DRIVE_")) continue;
    delete copy[key];
  }
  if (!local) copy.NEXUS_IMMIGRATION = "off";
  return copy;
}

function intakeTarget(target, origin) {
  try {
    const url = new URL(target);
    return url.origin === origin && url.pathname === "/intake" && !url.username && !url.password;
  } catch {
    return false;
  }
}

function intakeRequest(target, origin) {
  try {
    const url = new URL(target);
    return url.origin === origin && !url.username && !url.password &&
      /^\/(?:intake$|api\/intake(?:\/|$)|_next\/static\/|favicon\.(?:ico|svg)$|nexus-mark\.svg$)/.test(url.pathname);
  } catch {
    return false;
  }
}

module.exports = { hostedCasesUrl, desktopServerEnv, intakeTarget, intakeRequest };
