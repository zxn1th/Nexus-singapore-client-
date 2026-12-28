"use strict";

// Desktop licensing: 7-day trial per machine, then a monthly license key bought on nexusaios.space.
// Entitlement tokens are Ed25519-signed by the license server; this file only holds the public key,
// so tokens cannot be forged locally. Tokens are re-verified online at most once a day and remain
// valid offline until their expiry (paid period + 7 days grace, or trial end).

const crypto = require("node:crypto");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { execFileSync } = require("node:child_process");

const LICENSE_SERVER = (process.env.NEXUS_LICENSE_SERVER || "https://nexusaios.space").replace(/\/+$/, "");
const PUBLIC_KEY_PEM = `-----BEGIN PUBLIC KEY-----
MCowBQYDK2VwAyEAQsiCzoAUuxihLKG/a1nP3Y9i/GCVuwMBxivE/HxSIoU=
-----END PUBLIC KEY-----
`;
const TRIAL_DAYS = 7;
const REVERIFY_MS = 24 * 60 * 60 * 1000;
const REQUEST_TIMEOUT_MS = 15000;

const publicKey = crypto.createPublicKey(PUBLIC_KEY_PEM);

function b64urlToBuffer(s) {
  return Buffer.from(String(s).replace(/-/g, "+").replace(/_/g, "/"), "base64");
}

/** Returns the token payload if the signature is valid, it is not expired, and it is bound to this device. */
function readToken(token, deviceId, kind) {
  if (!token || typeof token !== "string") return null;
  const [body, sig] = token.split(".");
  if (!body || !sig) return null;
  try {
    if (!crypto.verify(null, Buffer.from(body), publicKey, b64urlToBuffer(sig))) return null;
    const payload = JSON.parse(b64urlToBuffer(body).toString("utf8"));
    if (payload.kind !== kind || payload.deviceId !== deviceId) return null;
    if (!payload.exp || payload.exp * 1000 <= Date.now()) return null;
    return payload;
  } catch {
    return null;
  }
}

function readMachineId() {
  try {
    if (process.platform === "win32") {
      const out = execFileSync("reg", ["query", "HKLM\\SOFTWARE\\Microsoft\\Cryptography", "/v", "MachineGuid"], {
        encoding: "utf8",
        windowsHide: true,
        timeout: 5000,
      });
      const m = out.match(/MachineGuid\s+REG_SZ\s+([0-9a-fA-F-]+)/);
      if (m) return m[1];
    } else if (process.platform === "darwin") {
      const out = execFileSync("ioreg", ["-rd1", "-c", "IOPlatformExpertDevice"], { encoding: "utf8", timeout: 5000 });
      const m = out.match(/"IOPlatformUUID"\s*=\s*"([^"]+)"/);
      if (m) return m[1];
    } else {
      for (const p of ["/etc/machine-id", "/var/lib/dbus/machine-id"]) {
        if (fs.existsSync(p)) return fs.readFileSync(p, "utf8").trim();
      }
    }
  } catch {}
  return null;
}

class LicenseManager {
  constructor({ userData, log, appVersion }) {
    this.file = path.join(userData, "license.json");
    this.log = log;
    this.appVersion = appVersion || "0";
    this.state = this.load();
    this.deviceId = this.resolveDeviceId();
  }

  load() {
    try {
      return JSON.parse(fs.readFileSync(this.file, "utf8"));
    } catch {
      return {};
    }
  }

  save() {
    const temp = this.file + "." + crypto.randomUUID() + ".tmp";
    try {
      fs.writeFileSync(temp, JSON.stringify(this.state, null, 2), { mode: 0o600, flag: "wx" });
      fs.renameSync(temp, this.file);
    } finally {
      fs.rmSync(temp, { force: true });
    }
  }

  resolveDeviceId() {
    const machine = readMachineId();
    if (machine) {
      return crypto.createHash("sha256").update(`nexus-ai-os:${machine}`).digest("hex").slice(0, 40);
    }
    if (!this.state.fallbackDeviceId) {
      this.state.fallbackDeviceId = crypto.randomBytes(20).toString("hex");
      this.save();
    }
    return this.state.fallbackDeviceId;
  }

  deviceName() {
    return `${os.hostname()} (${process.platform})`.slice(0, 120);
  }

  async post(route, body) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
    try {
      const res = await fetch(`${LICENSE_SERVER}${route}`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "User-Agent": `NEXUS-AI-OS/${this.appVersion}` },
        body: JSON.stringify(body),
        signal: controller.signal,
      });
      let json = {};
      try {
        const body = await res.json();
        if (body && typeof body === "object" && !Array.isArray(body)) json = body;
      } catch {}
      return { status: res.status, body: json, online: true };
    } catch (error) {
      return { status: 0, body: {}, online: false, error: error.message };
    } finally {
      clearTimeout(timer);
    }
  }

  /** Current entitlement without network: { mode: "licensed" | "trial" | "locked", ... } */
  offlineStatus() {
    const lic = readToken(this.state.licenseToken, this.deviceId, "license");
    if (lic && this.state.licenseKey) {
      return { mode: "licensed", licenseKey: this.state.licenseKey, validUntil: new Date(lic.exp * 1000).toISOString() };
    }
    const trial = readToken(this.state.trialToken, this.deviceId, "trial");
    if (trial) {
      const endsAt = new Date(trial.exp * 1000);
      return { mode: "trial", trialEndsAt: endsAt.toISOString(), msLeft: endsAt.getTime() - Date.now() };
    }
    return { mode: "locked", reason: this.state.trialUsed ? "trial_ended" : "no_entitlement", licenseKey: this.state.licenseKey || null };
  }

  /**
   * Full evaluation: re-verifies the license online when due, starts the server-side trial on
   * first launch, and falls back to the offline status when the server cannot be reached.
   */
  async evaluate({ force = false } = {}) {
    // 1. Licensed path
    if (this.state.licenseKey) {
      const due = force || !this.state.lastVerifiedAt || Date.now() - this.state.lastVerifiedAt > REVERIFY_MS;
      const tokenOk = readToken(this.state.licenseToken, this.deviceId, "license");
      if (due || !tokenOk) {
        const res = await this.post("/api/license/verify", { key: this.state.licenseKey, deviceId: this.deviceId });
        if (res.online && res.status === 200 && readToken(res.body.token, this.deviceId, "license")) {
          this.state.licenseToken = res.body.token;
          this.state.lastVerifiedAt = Date.now();
          this.state.licenseStatus = res.body.status;
          this.state.currentPeriodEnd = res.body.currentPeriodEnd;
          this.save();
        } else if (res.online && [402, 403, 404].includes(res.status)) {
          this.log.warn(`license: server rejected key (HTTP ${res.status})`);
          this.state.licenseToken = null;
          this.state.licenseRejected = res.body.message || res.body.error || "License is no longer valid.";
          this.save();
        } else if (!res.online || res.status >= 500) {
          this.log.warn(`license: verify skipped, server unreachable (${res.error || res.status})`);
        }
      }
      const status = this.offlineStatus();
      if (status.mode === "licensed") return status;
    }

    // 2. Trial path
    let trial = readToken(this.state.trialToken, this.deviceId, "trial");
    if (!trial && !this.state.trialUsed) {
      const res = await this.post("/api/trial", { deviceId: this.deviceId });
      if (res.online && res.status === 200 && res.body.token) {
        this.state.trialToken = res.body.token;
        this.state.trialEndsAt = res.body.endsAt;
        if (!res.body.active) this.state.trialUsed = true;
        this.save();
        trial = readToken(this.state.trialToken, this.deviceId, "trial");
      } else if (!res.online || res.status >= 500) {
        // First launch offline (or the license server is down): allow a local provisional trial
        // until the server is reachable, so a server problem never locks out a new user.
        if (!this.state.provisionalTrialStart) {
          this.state.provisionalTrialStart = Date.now();
          this.save();
        }
        const endsAt = this.state.provisionalTrialStart + TRIAL_DAYS * 86400000;
        if (Date.now() < endsAt) {
          return { mode: "trial", trialEndsAt: new Date(endsAt).toISOString(), msLeft: endsAt - Date.now(), provisional: true };
        }
      }
    }
    if (trial) {
      const endsAt = new Date(trial.exp * 1000);
      return { mode: "trial", trialEndsAt: endsAt.toISOString(), msLeft: endsAt.getTime() - Date.now() };
    }
    if (this.state.trialToken || this.state.trialEndsAt) {
      this.state.trialUsed = true;
      this.save();
    }
    return {
      mode: "locked",
      reason: this.state.licenseKey ? "license_inactive" : "trial_ended",
      message: this.state.licenseRejected || null,
      licenseKey: this.state.licenseKey || null,
    };
  }

  async activate(rawKey) {
    const key = String(rawKey || "").trim().toUpperCase().replace(/\s+/g, "");
    const res = await this.post("/api/license/activate", { key, deviceId: this.deviceId, deviceName: this.deviceName() });
    if (!res.online) return { ok: false, message: "Cannot reach nexusaios.space. Check your internet connection and try again." };
    if (res.status !== 200 || !readToken(res.body.token, this.deviceId, "license")) {
      return { ok: false, message: res.body.message || "The license could not be verified. Check the key and try again." };
    }
    this.state.licenseKey = key;
    this.state.licenseToken = res.body.token;
    this.state.lastVerifiedAt = Date.now();
    this.state.licenseStatus = res.body.status;
    this.state.currentPeriodEnd = res.body.currentPeriodEnd;
    this.state.licenseRejected = null;
    this.save();
    this.log.info("license: activated on this device");
    return { ok: true, status: this.offlineStatus() };
  }

  async deactivate() {
    if (!this.state.licenseKey) return { ok: true };
    const res = await this.post("/api/license/deactivate", { key: this.state.licenseKey, deviceId: this.deviceId });
    if (!res.online) return { ok: false, message: "Cannot reach nexusaios.space to release this device." };
    if (res.status < 200 || res.status >= 300 || res.body.error || res.body.ok === false || res.body.success === false) {
      return { ok: false, message: "The seat could not be released. Your license is unchanged. Try again later." };
    }
    this.state.licenseKey = null;
    this.state.licenseToken = null;
    this.state.lastVerifiedAt = null;
    this.save();
    this.log.info("license: device deactivated");
    return { ok: true };
  }

  async portalUrl() {
    if (!this.state.licenseKey) return { ok: false, message: "No license key on this device." };
    const res = await this.post("/api/portal", { key: this.state.licenseKey });
    if (res.online && res.status === 200 && typeof res.body.url === "string") {
      try {
        const url = new URL(res.body.url);
        if (url.protocol === "https:" && !url.username && !url.password) return { ok: true, url: url.href };
      } catch {
        // Invalid responses must never reach the operating system's URL handler.
      }
    }
    return { ok: false, message: res.body.message || "Could not open the billing portal." };
  }

  checkoutUrl() {
    return `${LICENSE_SERVER}/api/checkout?src=desktop`;
  }

  summary(entitlement) {
    // An offline first launch may have a valid provisional trial without a cached token.
    const provisional = entitlement?.mode === "trial" && entitlement.provisional;
    const msLeft = provisional ? Date.parse(entitlement.trialEndsAt) - Date.now() : 0;
    return {
      ...(msLeft > 0
        ? { mode: "trial", trialEndsAt: entitlement.trialEndsAt, msLeft, provisional: true }
        : this.offlineStatus()),
      deviceName: this.deviceName(),
      licenseKey: this.state.licenseKey ? `…${this.state.licenseKey.slice(-4)}` : null,
      licenseStatus: this.state.licenseStatus || null,
      currentPeriodEnd: this.state.currentPeriodEnd || null,
    };
  }
}

module.exports = { LicenseManager, readToken, LICENSE_SERVER, TRIAL_DAYS };
