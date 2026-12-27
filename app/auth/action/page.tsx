import { redirect } from "next/navigation";
import type { Metadata } from "next";
import AuthShell from "@/components/auth/AuthShell";
import AuthForm from "@/components/auth/AuthForm";
import VerifyEmail from "@/components/auth/VerifyEmail";

export const metadata: Metadata = {
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};
export const dynamic = "force-dynamic";

export default async function AuthActionPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  if (process.env.NEXUS_DESKTOP === "1" || process.env.NEXUS_CASE_DEMO === "1")
    redirect("/login");
  const { mode, oobCode } = await searchParams;
  if (
    !oobCode ||
    typeof oobCode !== "string" ||
    (mode !== "resetPassword" && mode !== "verifyEmail")
  )
    redirect("/login");
  return (
    <AuthShell>
      {mode === "resetPassword" ? (
        <AuthForm mode="forgot-password" resetCode={oobCode} />
      ) : (
        <VerifyEmail code={oobCode} />
      )}
    </AuthShell>
  );
}
