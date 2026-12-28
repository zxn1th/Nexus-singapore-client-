"use client";

import { useState, type FormEvent, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import {
  ArrowLeft,
  Check,
  ShieldCheck,
  SlidersHorizontal,
  UserRound,
} from "lucide-react";
import { type NexusUser, userName } from "@/lib/auth/types";
import {
  REGION_CHOICE_OPTIONS,
  TIMEZONE_CHOICE_OPTIONS,
  LOCALE_CHOICE_OPTIONS,
  CURRENCY_CHOICE_OPTIONS,
  getDefaultsForRegion,
} from "@/lib/config/regions";
import { UsageConsentSetting } from "@/components/nexus/UsageConsent";
import { NexusConfirmDialog, useNexusToast } from "@/components/nexus/ui";
import { useAuth } from "./AuthProvider";
import Brand from "./Brand";
import GoogleSettings from "./GoogleSettings";
import s from "./auth.module.css";

const notifications = [
  ["emailNotifications", "Email notifications"],
  ["approvalNotifications", "Approval notifications"],
  ["taskNotifications", "Task notifications"],
  ["soundEnabled", "Sound"],
] as const;

function Choice({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: string;
  options: [string, string][];
  onChange: (value: string) => void;
}) {
  return (
    <div className={s.field}>
      <label>
        {label}
        <select value={value} onChange={(e) => onChange(e.target.value)}>
          {!options.some(([key]) => key === value) && (
            <option value={value}>{value}</option>
          )}
          {options.map(([id, text]) => (
            <option key={id} value={id}>
              {text}
            </option>
          ))}
        </select>
      </label>
    </div>
  );
}

function Preference({
  label,
  checked,
  onChange,
}: {
  label: string;
  checked: boolean;
  onChange: (value: boolean) => void;
}) {
  return (
    <label className={s.preference}>
      {label}
      <input
        type="checkbox"
        role="switch"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
      />
    </label>
  );
}

function profileFields(user: NexusUser) {
  return {
    displayName: userName(user),
    firstName: user.firstName || "",
    lastName: user.lastName || "",
  };
}

export default function AccountEditor({
  mode,
  localOnly = false,
  settingsExtra,
}: {
  mode: "profile" | "settings";
  localOnly?: boolean;
  settingsExtra?: ReactNode;
}) {
  const { user, updateUser, request, logout } = useAuth();
  const router = useRouter();
  const { addToast } = useNexusToast();
  const [profile, setProfile] = useState(() => profileFields(user));
  const [settings, setSettings] = useState({ ...user.settings });
  const [busy, setBusy] = useState(false);
  const [leave, setLeave] = useState("");
  const [googleDirty, setGoogleDirty] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [reset, setReset] = useState<"ready" | "sending" | "sent">("ready");
  const account = mode === "profile";
  const dirty =
    JSON.stringify(account ? profile : settings) !==
    JSON.stringify(account ? profileFields(user) : user.settings);
  function navigate(destination: string) {
    if (
      (account && destination === "/app/profile") ||
      (!account && destination === "/app/settings")
    )
      return;
    if (dirty || googleDirty) setLeave(destination);
    else router.push(destination);
  }
  const change = (key: keyof typeof settings, value: string | boolean) =>
    setSettings((previous) => ({ ...previous, [key]: value }));

  async function save(event: FormEvent) {
    event.preventDefault();
    if (busy || !dirty) return;
    setBusy(true);
    setError("");
    setMessage("");
    try {
      const body = await request("/api/me/" + mode, {
        method: "PATCH",
        body: JSON.stringify(account ? profile : settings),
      });
      const saved = body.user as NexusUser;
      updateUser(saved);
      setProfile(profileFields(saved));
      setSettings(saved.settings);
      setMessage(account ? "Profile saved" : "Preferences saved");
    } catch (err) {
      const description =
        err instanceof Error ? err.message : "Changes could not be saved.";
      setError(description);
      addToast({ type: "error", title: "Save failed", description });
    } finally {
      setBusy(false);
    }
  }

  async function sendReset() {
    if (reset !== "ready" || localOnly) return;
    setReset("sending");
    try {
      const [{ sendPasswordResetEmail }, { clientAuth, absoluteUrl }] =
        await Promise.all([
          import("firebase/auth"),
          import("@/lib/auth/client"),
        ]);
      await sendPasswordResetEmail(clientAuth(), user.email, {
        url: absoluteUrl("/login?reset=1"),
        handleCodeInApp: false,
      });
      setReset("sent");
    } catch {
      setReset("ready");
      addToast({
        type: "error",
        title: "Reset link unavailable",
        description: "Check your connection and try again.",
      });
    }
  }
  async function signOut() {
    setBusy(true);
    try {
      await logout();
    } catch {
      addToast({
        type: "error",
        title: "Could not sign out",
        description: "Check your connection and try again.",
      });
      setBusy(false);
    }
  }
  return (
    <main className={s.account}>
      <header className={s.accountHeader}>
        <div>
          <Brand />
          <button
            className={s.back}
            disabled={busy}
            onClick={() => navigate("/app")}
          >
            <ArrowLeft size={16} />
            Back to workspace
          </button>
        </div>
      </header>
      <div className={s.accountBody}>
        <aside>
          <h1>My account</h1>
          <nav aria-label="Account">
            <button
              aria-current={account ? "page" : undefined}
              onClick={() => navigate("/app/profile")}
              disabled={busy}
            >
              <UserRound size={17} />
              Profile
            </button>
            <button
              aria-current={account ? undefined : "page"}
              onClick={() => navigate("/app/settings")}
              disabled={busy}
            >
              <SlidersHorizontal size={17} />
              Settings
            </button>
          </nav>
        </aside>

        <NexusConfirmDialog
          isOpen={!!leave}
          onClose={() => setLeave("")}
          onConfirm={() => {
            setLeave("");
            if (leave === "logout") void signOut();
            else router.push(leave);
          }}
          title="Discard unsaved changes?"
          description="Your edits will be lost if you leave now."
          confirmText="Discard and leave"
          cancelText="Keep editing"
          variant="danger"
        />

        <div className={s.panels}>
          <form onSubmit={save} className={s.panel} aria-busy={busy}>
            {account ? (
              <>
                <div className={s.identity}>
                  <div aria-hidden="true">
                    {userName(user).slice(0, 1).toUpperCase()}
                  </div>
                  <div>
                    <h2>{userName(user)}</h2>
                    <p className={s.hint}>
                      {user.settings.timezone} · {user.settings.currency}
                    </p>
                  </div>
                </div>
                <div className={s.field}>
                  <label htmlFor="profile-display-name">Display name</label>
                  <input
                    id="profile-display-name"
                    autoComplete="nickname"
                    maxLength={80}
                    value={profile.displayName}
                    onChange={(e) =>
                      setProfile({ ...profile, displayName: e.target.value })
                    }
                    required
                    disabled={busy}
                  />
                </div>
                <div className={s.pair}>
                  <div className={s.field}>
                    <label htmlFor="profile-first-name">First name</label>
                    <input
                      id="profile-first-name"
                      autoComplete="given-name"
                      maxLength={80}
                      value={profile.firstName}
                      onChange={(e) =>
                        setProfile({ ...profile, firstName: e.target.value })
                      }
                      disabled={busy}
                    />
                  </div>
                  <div className={s.field}>
                    <label htmlFor="profile-last-name">Last name</label>
                    <input
                      id="profile-last-name"
                      autoComplete="family-name"
                      maxLength={80}
                      value={profile.lastName}
                      onChange={(e) =>
                        setProfile({ ...profile, lastName: e.target.value })
                      }
                      disabled={busy}
                    />
                  </div>
                </div>
                <div className={s.field}>
                  <label htmlFor="profile-email">Sign-in email</label>
                  <input id="profile-email" value={user.email} readOnly />
                </div>
              </>
            ) : (
              <>
                <fieldset className={s.group} disabled={busy}>
                  <legend>Region and time</legend>
                  <div className={s.pair}>
                    <Choice
                      label="Region"
                      value={settings.region}
                      options={REGION_CHOICE_OPTIONS}
                      onChange={(region) => {
                        const { timezone, currency, locale } =
                          getDefaultsForRegion(region);
                        setSettings((previous) => ({
                          ...previous,
                          region,
                          timezone,
                          currency,
                          locale,
                        }));
                      }}
                    />
                    <Choice
                      label="Time zone"
                      value={settings.timezone}
                      options={TIMEZONE_CHOICE_OPTIONS}
                      onChange={(value) => change("timezone", value)}
                    />
                    <Choice
                      label="Language and locale"
                      value={settings.locale}
                      options={LOCALE_CHOICE_OPTIONS}
                      onChange={(value) => change("locale", value)}
                    />
                    <Choice
                      label="Preferred currency"
                      value={settings.currency}
                      options={CURRENCY_CHOICE_OPTIONS}
                      onChange={(value) => change("currency", value)}
                    />
                    <Choice
                      label="Time format"
                      value={settings.timeFormat}
                      options={[
                        ["24h", "24 hour"],
                        ["12h", "12 hour"],
                      ]}
                      onChange={(value) => change("timeFormat", value)}
                    />
                    <Choice
                      label="Date format"
                      value={settings.dateFormat}
                      onChange={(value) => change("dateFormat", value)}
                      options={[
                        ["DD MMM YYYY", "5 Oct 2026"],
                        ["YYYY-MM-DD", "2026-10-05"],
                        ["MM/DD/YYYY", "10/05/2026"],
                      ]}
                    />
                  </div>
                  <p className={s.hint}>
                    Choosing a region updates the time zone, currency and
                    locale. Recorded amounts stay in their original currency.
                  </p>
                </fieldset>
                <fieldset className={s.group} disabled={busy}>
                  <legend>Accessibility</legend>
                  <Preference
                    label="Reduced motion"
                    checked={settings.reduceMotion}
                    onChange={(value) => change("reduceMotion", value)}
                  />
                  <Choice
                    label="Animation level"
                    value={settings.neuralAnimationLevel}
                    onChange={(value) => change("neuralAnimationLevel", value)}
                    options={[
                      ["FULL", "Full"],
                      ["BALANCED", "Balanced"],
                      ["MINIMAL", "Minimal"],
                    ]}
                  />
                </fieldset>
                <fieldset className={s.group} disabled={busy}>
                  <legend>Notifications</legend>
                  {notifications.map(([key, label]) => (
                    <Preference
                      key={key}
                      label={label}
                      checked={!!settings[key]}
                      onChange={(value) => change(key, value)}
                    />
                  ))}
                  <p className={s.hint}>
                    Email and sound preferences take effect when those services
                    are connected.
                  </p>
                </fieldset>
              </>
            )}
            {error && (
              <p className={s.error} role="alert">
                {error}
              </p>
            )}
            <div className={s.row}>
              <button className={s.primary} disabled={busy || !dirty}>
                {busy ? "Saving…" : "Save changes"}
              </button>
              {message && !dirty && (
                <span role="status" className={s.notice}>
                  <Check size={16} />
                  {message}
                </span>
              )}
            </div>
          </form>
          {!account && <UsageConsentSetting />}
          {!account && settingsExtra}
          {!account && user.isAdmin && (
            <GoogleSettings onDirty={setGoogleDirty} />
          )}
          <section className={s.panel}>
            <h2>
              <ShieldCheck size={21} />
              Account security
            </h2>
            <p className={s.muted}>
              {localOnly
                ? "You’re using a local account on this device."
                : user.emailVerified
                  ? "Email verified"
                  : "Email verification pending. Check your inbox."}
            </p>
            {reset === "sent" && (
              <p role="status" className={s.notice}>
                Check your sign-in email for password reset instructions.
              </p>
            )}
            <div className={s.row}>
              {!localOnly && (
                <button
                  className={s.secondary}
                  disabled={reset !== "ready"}
                  onClick={sendReset}
                >
                  {reset === "sending"
                    ? "Sending…"
                    : "Send password reset link"}
                </button>
              )}
              <button
                className={s.danger}
                disabled={busy}
                onClick={() => {
                  if (dirty || googleDirty) setLeave("logout");
                  else void signOut();
                }}
              >
                Sign out
              </button>
            </div>
          </section>
        </div>
      </div>
    </main>
  );
}
