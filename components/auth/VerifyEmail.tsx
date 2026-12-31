"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { applyActionCode, checkActionCode } from "firebase/auth";
import { authMessage, clientAuth } from "@/lib/auth/client";
import s from "./auth.module.css";

export default function VerifyEmail({ code }: { code: string }) {
  const [message, setMessage] = useState("");
  useEffect(() => {
    let active = true;
    async function verify() {
      try {
        const auth = clientAuth();
        const action = await checkActionCode(auth, code);
        if (!active) return;
        if (action.operation !== "VERIFY_EMAIL" || !action.data.email) {
          setMessage("This link cannot verify an email address. Request a new verification email.");
          return;
        }
        await applyActionCode(auth, code);
        if (!active) return;
        const user = auth.currentUser;
        // The browser may have been signed in to a different account while
        // the person was checking their inbox.
        if (user && user.email === action.data.email) {
          try {
            await user.reload();
            if (!active) return;
            if (auth.currentUser?.uid !== user.uid || !user.emailVerified || user.email !== action.data.email) {
              window.location.replace("/login?verified=1&next=/app");
              return;
            }
            const idToken = await user.getIdToken(true);
            const response = await fetch("/api/auth/session", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ idToken }),
            });
            if (response.ok && active) {
              window.location.replace("/app");
              return;
            }
          } catch {
            // A verification link can be opened on a device without a valid session.
          }
        }
        if (active) window.location.replace("/login?verified=1&next=/app");
      } catch (error) {
        if (active) setMessage(authMessage(error));
      }
    }
    // Strict Mode runs setup twice. Only the mounted effect should spend a single-use code.
    const timer = window.setTimeout(verify, 0);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [code]);

  return (
    <>
      <h1>
        {message ? "Check your verification link" : "Verifying your email"}
      </h1>
      {message ? (
        <>
          <p role="alert" className={s.error}>
            {message}
          </p>
          <Link className={s.primary} href="/login">
            Return to sign in
          </Link>
        </>
      ) : (
        <p className={s.muted} role="status">
          We’ll open your workspace or ask you to sign in once the link is
          verified.
        </p>
      )}
    </>
  );
}
