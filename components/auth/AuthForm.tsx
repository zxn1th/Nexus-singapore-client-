"use client";
import Link from "next/link";
import { useEffect, useRef, useState, useSyncExternalStore, type FormEvent } from "react";
import {
  createUserWithEmailAndPassword,
  confirmPasswordReset,
  signInWithEmailAndPassword,
  updateProfile,
  sendPasswordResetEmail,
  sendEmailVerification,
  reload,
  validatePassword,
  GoogleAuthProvider,
  signInWithPopup,
  type User,
} from "firebase/auth";
import { ArrowRight, Eye, EyeOff, MailCheck } from "lucide-react";
import s from "./auth.module.css";
import { authMessage, clientAuth } from "@/lib/auth/client";
import { absoluteUrl } from "@/lib/config/site";
import { safeReturnPath } from "@/lib/auth/types";
const subscribeToHydration = () => () => {};

type Mode = "login" | "signup" | "forgot-password";

/**
 * `localOnly` is set by the desktop app: accounts live on this computer, so creating an online
 * account, "Continue with Google" and the emailed password reset are not offered there (the reset
 * email only changes an online password, never the one stored on this computer).
 */
export default function AuthForm({
  mode,
  localOnly = false,
  demo = false,
  expired = false,
  verified = false,
  resetComplete = false,
  requireVerifiedEmail = false,
  resetCode,
}: {
  mode: Mode;
  localOnly?: boolean;
  demo?: boolean;
  expired?: boolean;
  verified?: boolean;
  resetComplete?: boolean;
  requireVerifiedEmail?: boolean;
  resetCode?: string;
}) {
  const hydrated = useSyncExternalStore(subscribeToHydration, () => true, () => false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState(false);
  const [verificationPending, setVerificationPending] = useState(false);
  const [verificationSent, setVerificationSent] = useState(false);
  const [resendCooldown, setResendCooldown] = useState(0);
  const pendingUserRef = useRef<User | null>(null);
  const [rules, setRules] = useState(
    "At least 6 characters. Your account’s password policy also applies.",
  );

  const choosingPassword = mode === "signup" || !!resetCode;
  useEffect(() => {
    if (choosingPassword) {
      try {
        void validatePassword(clientAuth(), "")
          .then((status) => {
            const policy = status.passwordPolicy.customStrengthOptions;
            setRules(
              [
                `At least ${policy.minPasswordLength || 6} characters`,
                policy.containsLowercaseLetter && "lowercase letter",
                policy.containsUppercaseLetter && "uppercase letter",
                policy.containsNumericCharacter && "number",
                policy.containsNonAlphanumericCharacter && "symbol",
              ]
                .filter(Boolean)
                .join(" · "),
            );
          })
          .catch(() => {});
      } catch {
        /* Policy query may be optional */
      }
    }
  }, [choosingPassword]);

  // A timer runs only during the short resend cooldown.
  useEffect(() => {
    if (resendCooldown <= 0) return;
    const timer = setTimeout(
      () => setResendCooldown((c: number) => c - 1),
      1000,
    );
    return () => clearTimeout(timer);
  }, [resendCooldown]);

  /** Establish NEXUS server session from an authenticated Firebase user */
  async function establishSession(user: User, afterVerification = false) {
    const idToken = await user.getIdToken(true);
    const response = await fetch("/api/auth/session", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ idToken }),
    });
    const result = (await response.json().catch(() => ({}))) as {
      error?: string;
      user?: { isAdmin?: boolean };
    };
    // A verification email can take longer to arrive than the five-minute
    // sign-in freshness window. Reauthenticate instead of retrying the stale token.
    if (afterVerification && response.status === 401) {
      window.location.replace("/login?verified=1");
      return;
    }
    if (!response.ok)
      throw new Error(result.error || "NEXUS could not load your profile.");
    setSuccess(true);
    const nextParam = new URLSearchParams(window.location.search).get("next");
    const destination = nextParam
      ? safeReturnPath(nextParam)
      : result.user?.isAdmin
        ? "/karthik-nexusai"
        : "/app";
    window.location.replace(destination);
  }

  /** Send verification email with NEXUS action URL */
  async function sendVerification(user: User) {
    await sendEmailVerification(user, {
      url: absoluteUrl("/login?verified=1"),
      handleCodeInApp: false,
    });
    setVerificationSent(true);
    setResendCooldown(60);
  }

  async function finishVerification() {
    const user = pendingUserRef.current;
    if (busy || !user) return;
    setBusy(true);
    setError("");
    try {
      await reload(user);
      if (!user.emailVerified) {
        setError("Your email is still unverified. Open the verification link and try again.");
        return;
      }
      await establishSession(user, true);
    } catch (error) {
      setError(authMessage(error));
    } finally {
      setBusy(false);
    }
  }

  async function resendVerification() {
    if (busy || resendCooldown > 0) return;
    setBusy(true);
    setError("");
    try {
      const user = pendingUserRef.current || clientAuth().currentUser;
      if (!user)
        throw new Error("Sign in again to resend the verification email.");
      await sendVerification(user);
    } catch (e) {
      setError(authMessage(e));
    } finally {
      setBusy(false);
    }
  }

  async function continueWithGoogle() {
    if (busy) return;
    setError("");
    setBusy(true);
    try {
      const auth = clientAuth();
      const provider = new GoogleAuthProvider();
      provider.setCustomParameters({ prompt: "select_account" });
      const credential = await signInWithPopup(auth, provider);
      await establishSession(credential.user);
    } catch (e) {
      const code = (e as { code?: string }).code;
      if (
        code !== "auth/popup-closed-by-user" &&
        code !== "auth/cancelled-popup-request"
      ) {
        setError(authMessage(e));
      }
    } finally {
      setBusy(false);
    }
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    setError("");
    setBusy(true);
    const values = new FormData(event.currentTarget);
    const email = String(values.get("email") || "").trim();
    const password = String(values.get("password") || "");

    try {
      if (choosingPassword) {
        if (password !== values.get("confirm"))
          throw new Error("Your passwords do not match.");
        if (password.length < 6) throw new Error("Check your password. " + rules);
        // Firebase enforces the password policy even when this lookup is unavailable.
        const policy = await validatePassword(clientAuth(), password).catch(() => null);
        if (policy && !policy.isValid) throw new Error("Check your password. " + rules);
      }
      if (mode === "forgot-password" && resetCode) {
        await confirmPasswordReset(clientAuth(), resetCode, password);
        setSuccess(true);
        return;
      }
      if (mode === "forgot-password") {
        try {
          await sendPasswordResetEmail(clientAuth(), email, {
            url: absoluteUrl("/login?reset=1"),
            handleCodeInApp: false,
          });
        } catch (e) {
          if ((e as { code?: string }).code !== "auth/user-not-found") throw e;
        }
        setSuccess(true);
        return;
      }
      if (mode === "login") {
        const res = await fetch("/api/auth/login", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ identifier: email, password }),
        });
        const loginData = (await res.json().catch(() => ({}))) as {
          success?: boolean;
          error?: string;
          redirect?: string;
          useFirebase?: boolean;
        };
        if (res.ok && loginData.success) {
          setSuccess(true);
          const nextParam = new URLSearchParams(window.location.search).get(
            "next",
          );
          const dest = nextParam
            ? safeReturnPath(nextParam)
            : loginData.redirect || "/app";
          window.location.replace(dest);
          return;
        }
        if (localOnly || !loginData.useFirebase || !email.includes("@")) {
          throw new Error(loginData.error || "Incorrect username or password.");
        }
      }

      if (!email.includes("@")) {
        setError(
          "Please enter a valid email address or register your username.",
        );
        setBusy(false);
        return;
      }

      const auth = clientAuth();
      const credential =
        mode === "signup"
          ? await createUserWithEmailAndPassword(auth, email, password)
          : await signInWithEmailAndPassword(auth, email, password);
      if (mode === "signup") {
        pendingUserRef.current = credential.user;
        setVerificationPending(true);
        await updateProfile(credential.user, {
          displayName: String(values.get("name") || "").trim(),
        });
        await sendVerification(credential.user);
        if (requireVerifiedEmail) return;
      }
      if (requireVerifiedEmail && !credential.user.emailVerified) {
        pendingUserRef.current = credential.user;
        setVerificationSent(false);
        setVerificationPending(true);
        return;
      }
      await establishSession(credential.user);
    } catch (e) {
      setError(authMessage(e));
    } finally {
      setBusy(false);
    }
  }

  const login = mode === "login";
  const signup = mode === "signup";
  const forgot = mode === "forgot-password";
  const title = resetCode
    ? "Choose a new password"
    : forgot
      ? "Reset your password"
      : signup
        ? "Create your account"
        : "Sign in to Nexus";
  const action = resetCode
    ? "Save new password"
    : forgot
      ? "Send reset link"
      : signup
        ? "Create account"
        : "Sign in";
  const busyLabel = resetCode
    ? "Saving…"
    : forgot
      ? "Sending…"
      : signup
        ? "Creating account…"
        : "Signing in…";
  return (
    <>
      <div>
        <div className={s.eyebrow}>
          {forgot
            ? "Account recovery"
            : signup
              ? "Get started"
              : "Welcome back"}
        </div>
        <h1>{title}</h1>
        {forgot && !success && (
          <p className={s.muted}>
            {resetCode
              ? "Use a new password for your online account."
              : "Enter the email address you use to sign in. We’ll send instructions if there’s an account for that address."}
          </p>
        )}
        {localOnly && !demo && (
          <p className={s.muted}>Use the account stored on this computer.</p>
        )}
      </div>

      {demo && login && (
        <div className={s.stack}>
          <p className={s.muted}>
            Explore the immigration workspace with fictional records on this
            device.
          </p>
          <Link href="/demo" className={s.secondary} prefetch={false}>
            Open synthetic demo
            <ArrowRight size={15} />
          </Link>
        </div>
      )}
      {expired && login && (
        <p className={s.notice} role="status">
          Your session has expired. Sign in again.
        </p>
      )}
      {verified && login && (
        <p className={s.notice} role="status">
          <MailCheck size={17} />
          Email verified. Sign in to continue.
        </p>
      )}
      {resetComplete && login && (
        <p className={s.notice} role="status">
          Password changed. Sign in with your new password.
        </p>
      )}
      {verificationPending && !success && (
        <div className={s.stack}>
          <p className={s.notice} role="status">
            <MailCheck size={17} />
            {verificationSent
              ? "Verification email sent. Open the link in your inbox."
              : "Verify your email before signing in. Send yourself a new link if you need one."}
          </p>
          {error && <p className={s.error} role="alert">{error}</p>}
          <button type="button" className={s.primary} disabled={busy} onClick={finishVerification}>
            I’ve verified my email <ArrowRight size={17} />
          </button>
          <button
            type="button"
            className={s.secondary}
            disabled={busy || resendCooldown > 0}
            onClick={resendVerification}
          >
            {resendCooldown > 0
              ? "Resend email in " + resendCooldown + "s"
              : "Send verification email"}
          </button>
          <button type="button" className={s.link} disabled={busy} onClick={() => {
            pendingUserRef.current = null;
            setVerificationPending(false);
            setResendCooldown(0);
            setError("");
          }}>
            Use a different account
          </button>
          {signup && <Link className={s.link} href="/login">Back to sign in</Link>}
        </div>
      )}

      {success ? (
        <p role="status" className={s.notice}>
          {resetCode
            ? "Password changed. Sign in with your new password."
            : forgot
              ? "If there’s an account for this address, check your inbox for reset instructions."
              : "Signed in. Opening your workspace…"}
        </p>
      ) : !verificationPending && (
        <>
          {!forgot && !localOnly && (
            <>
              <button
                className={s.secondary}
                type="button"
                disabled={!hydrated || busy}
                onClick={continueWithGoogle}
              >
                <svg
                  viewBox="0 0 24 24"
                  width="18"
                  height="18"
                  aria-hidden="true"
                >
                  <path
                    fill="#EA4335"
                    d="M12 5c1.6 0 3 .6 4.1 1.7l3.1-3.1C17.3 1.8 14.8 1 12 1 7.5 1 3.7 3.6 1.9 7.3l3.7 2.9C6.5 7.4 9 5 12 5z"
                  />
                  <path
                    fill="#4285F4"
                    d="M23.5 12.3c0-.8-.1-1.7-.2-2.3H12v4.6h6.5c-.3 1.5-1.1 2.8-2.4 3.7l3.7 2.9c2.2-2 3.7-5 3.7-8.9z"
                  />
                  <path
                    fill="#FBBC05"
                    d="M5.6 14.8c-.2-.7-.4-1.5-.4-2.3 0-.9.2-1.6.4-2.3L1.9 7.3C.7 9.7 0 12.3 0 15.2s.7 5.5 1.9 7.9l3.7-2.9z"
                  />
                  <path
                    fill="#34A853"
                    d="M12 23.5c3.2 0 6-1.1 8-3l-3.7-2.9c-1.1.7-2.5 1.2-4.3 1.2-3 0-5.5-2-6.4-4.8L1.9 16.9C3.7 20.6 7.5 23.5 12 23.5z"
                  />
                </svg>
                Continue with Google
              </button>
              <div className={s.divider}>or</div>
            </>
          )}
          <form method="post" className={s.form} onSubmit={submit} aria-busy={busy}>
            <noscript>Enable JavaScript to use your account.</noscript>
            {signup && (
              <div className={s.field}>
                <label htmlFor="account-name">Full name</label>
                <input
                  name="name"
                  id="account-name"
                  autoComplete="name"
                  maxLength={80}
                  required
                />
              </div>
            )}
            {!resetCode && (
              <div className={s.field}>
                <label htmlFor="account-identifier">
                  {login ? "Username or email" : "Email address"}
                </label>
                <input
                  name="email"
                  id="account-identifier"
                  type={login ? "text" : "email"}
                  autoComplete={login ? "username" : "email"}
                  autoCapitalize="none"
                  spellCheck={false}
                  maxLength={254}
                  required
                />
              </div>
            )}
            {(!forgot || resetCode) && (
              <PasswordField
                name="password"
                label={resetCode ? "New password" : "Password"}
                create={choosingPassword}
                recover={login && !localOnly}
                rules={choosingPassword ? rules : undefined}
              />
            )}
            {choosingPassword && (
              <PasswordField name="confirm" label="Confirm password" create />
            )}
            {error && (
              <p className={s.error} role="alert">
                {error}
              </p>
            )}
            <button type="submit" className={s.primary} disabled={!hydrated || busy}>
              {busy ? busyLabel : action}
              {!busy && <ArrowRight size={17} />}
            </button>
          </form>
        </>
      )}

      {!localOnly && !verificationPending && (
        <nav aria-label="Account access" className={s.prompt}>
          {login ? (
            <>
              New to Nexus?{" "}
              <Link className={s.link} href="/signup">
                Create account
              </Link>
            </>
          ) : (
            <Link className={s.link} href="/login">
              Back to sign in
            </Link>
          )}
          {resetCode && !success && (
            <>
              {" "}
              ·{" "}
              <Link className={s.link} href="/forgot-password">
                Request a new link
              </Link>
            </>
          )}
        </nav>
      )}
    </>
  );
}

function PasswordField({
  name,
  label,
  create,
  recover,
  rules,
}: {
  name: "password" | "confirm";
  label: string;
  create: boolean;
  recover?: boolean;
  rules?: string;
}) {
  const [visible, setVisible] = useState(false);
  const id = "account-" + name;
  return (
    <div className={s.field}>
      <div className={s.row}>
        <label htmlFor={id}>{label}</label>
        {recover && (
          <Link className={s.link} href="/forgot-password">
            Forgot password?
          </Link>
        )}
      </div>
      <div className={s.inputWrap}>
        <input
          id={id}
          name={name}
          type={visible ? "text" : "password"}
          autoComplete={create ? "new-password" : "current-password"}
          required
          minLength={create ? 6 : 1}
          maxLength={4096}
          aria-describedby={rules ? "password-rules" : undefined}
        />
        <button
          type="button"
          className={s.toggle}
          onClick={() => setVisible(!visible)}
          aria-controls={id}
          aria-label={`Show ${label.toLowerCase()}`}
          aria-pressed={visible}
        >
          {visible ? <EyeOff size={18} /> : <Eye size={18} />}
        </button>
      </div>
      {rules && (
        <p id="password-rules" className={s.hint}>
          {rules}
        </p>
      )}
    </div>
  );
}
