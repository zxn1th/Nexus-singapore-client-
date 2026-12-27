import { redirect } from "next/navigation";
import AuthForm from "@/components/auth/AuthForm";

export const dynamic = "force-dynamic";

export default async function Forgot({
  searchParams,
}: {
  searchParams: Promise<{ oobCode?: string | string[] }>;
}) {
  if (process.env.NEXUS_DESKTOP === "1" || process.env.NEXUS_CASE_DEMO === "1")
    redirect("/login");
  const { oobCode } = await searchParams;
  return (
    <AuthForm
      mode="forgot-password"
      resetCode={typeof oobCode === "string" ? oobCode : undefined}
    />
  );
}
